"""Explicit matching requests processed by the normal persistent scan queue."""
from pathlib import Path

from sqlalchemy import select, update

from oneirodex.models import Game, Library, ScanJob, UnmatchedFolder
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.library_acl import allowed_library_uuids, apply_game_access_filters
from oneirodex.utils.security import get_allowed_base_directories, is_safe_path


def _available(app, source, root, allowed):
    if not source or not root or not Path(root).is_dir():
        return False
    path = Path(source)
    try:
        return (
            (path.is_file() or path.is_dir()) and not path.is_symlink()
            and path.resolve().is_relative_to(Path(root).resolve())
            and is_safe_path(source, allowed, logger=app.logger)[0]
        )
    except (OSError, RuntimeError, ValueError):
        return False


def _contains(base, source):
    try:
        return Path(source).resolve().is_relative_to(Path(base).resolve())
    except (OSError, RuntimeError, ValueError):
        return False


def _job_root(library, source, allowed):
    """The folder a match job runs under.

    ``last_scan_folder`` moves whenever someone scans only a subfolder, so an
    entry outside it falls back to the deepest configured location holding it.
    """
    last = (library.last_scan_folder or '').strip() if library else ''
    if last and _contains(last, source):
        return last
    bases = [base for base in allowed if base and _contains(base, source)]
    return max(bases, key=lambda base: len(str(Path(base).resolve()))) if bases else None


def queue_match_jobs(app, row_ids, game_ids, *, user, database_scope=None):
    from oneirodex.utils.scan_queue import create_scan_job_row, drain_scan_queue

    allowed = get_allowed_base_directories(app)
    allowed_libraries = allowed_library_uuids(user)
    grouped = {}
    reasons = {'not_found': 0, 'not_eligible': 0, 'unavailable': 0}
    for model, kind, ids, key in (
        (UnmatchedFolder, 'folders', row_ids, UnmatchedFolder.id),
        (Game, 'games', game_ids, Game.uuid),
    ):
        ids = set(ids)
        if not ids:
            continue
        statement = select(model).where(key.in_(ids))
        if allowed_libraries is not None:
            statement = statement.where(model.library_uuid.in_(allowed_libraries))
        if model is Game:
            statement = apply_game_access_filters(statement, user)
        found = db.session.execute(statement).scalars().all()
        reasons['not_found'] += len(ids) - len(found)
        for entry in found:
            library = db.session.get(Library, entry.library_uuid) if entry.library_uuid else None
            source = entry.folder_path if kind == 'folders' else entry.full_disk_path
            if kind == 'folders' and entry.status not in ('Unmatched', 'Pending', 'Duplicate'):
                reasons['not_eligible'] += 1
                continue
            root = _job_root(library, source, allowed) if library and source else None
            if not _available(app, source, root, allowed):
                reasons['unavailable'] += 1
                continue
            targets = grouped.setdefault((library.uuid, root), {'folders': [], 'games': []})
            targets[kind].append(entry.id if kind == 'folders' else entry.uuid)
    jobs = [
        create_scan_job_row(folder_path=root, library_uuid=uuid, match_targets=targets).id
        for (uuid, root), targets in grouped.items()
    ]
    if jobs:
        drain_scan_queue(app, database_scope=database_scope)
    count = sum(len(value) for targets in grouped.values() for value in targets.values())
    return {
        'queued': count, 'skipped': sum(reasons.values()),
        'skipped_reasons': {key: value for key, value in reasons.items() if value},
        'job_ids': jobs,
    }


def run_match_job(job, targets, app, *, database_scope=None):
    from oneirodex.runtime_native.scan_unmatched_mutations import ScanUnmatchedMutationData
    from oneirodex.utils.event_bus import publish_scan_event
    from oneirodex.utils.match_audit import recheck_game_match
    from oneirodex.utils.scan_queue import drain_scan_queue

    work = [(kind, item) for kind in ('folders', 'games') for item in targets.get(kind, ())]
    job.total_folders = len(work)
    job.folders_success = job.folders_failed = 0
    db.session.commit()
    try:
        allowed = get_allowed_base_directories(app)
        library = db.session.get(Library, job.library_uuid)
        if not library or not Path(job.scan_folder).is_dir() or not is_safe_path(
            job.scan_folder, allowed, logger=app.logger,
        )[0]:
            raise ValueError('Scan location is no longer allowed')
        for index, (kind, item) in enumerate(work, 1):
            db.session.refresh(job, attribute_names=['status', 'is_enabled'])
            if job.status != 'Running' or not job.is_enabled:
                break
            job.current_processing = f'Rechecking match ({index}/{len(work)})'
            db.session.commit()
            changed = False
            try:
                if kind == 'folders':
                    row = db.session.get(UnmatchedFolder, item)
                    if row and row.library_uuid == library.uuid and _available(
                        app, row.folder_path, job.scan_folder, allowed,
                    ):
                        changed = ScanUnmatchedMutationData().retry_match(
                            app, item, job=job, database_scope=database_scope,
                        )['matched']
                else:
                    game = db.session.get(Game, item)
                    if game and game.library_uuid == library.uuid and _available(
                        app, game.full_disk_path, job.scan_folder, allowed,
                    ):
                        changed = bool(recheck_game_match(
                            game, library, allowed_bases=allowed, requested=True,
                        ))
            except Exception as exc:
                db.session.rollback()
                app.logger.warning('Queued match check failed: %s', type(exc).__name__)
            if changed:
                job.folders_success += 1
            else:
                job.folders_failed += 1
            db.session.commit()
        db.session.refresh(job, attribute_names=['status', 'is_enabled'])
        job.status = 'Completed' if job.status == 'Running' and job.is_enabled else 'Cancelled'
        if job.folders_failed:
            job.error_message = f'{job.folders_failed} entries had no confident change or were unavailable.'
    except Exception:
        db.session.rollback()
        job.status = 'Failed'
        job.error_message = 'Could not complete the selected match checks.'
    finally:
        job_id = job.id
        final_status = job.status if job.status != 'Running' else 'Failed'
        try:
            job.current_processing = None
            job.is_enabled = False
            db.session.commit()
        except Exception:
            # Never leave the row Running under a live owner: that blocks the
            # scan queue until the long stale-job timeout.
            db.session.rollback()
            final_status = 'Failed'
            try:
                db.session.execute(
                    update(ScanJob).where(
                        ScanJob.id == job_id, ScanJob.status.in_(('Running', 'Stopping')),
                    ).values(
                        status='Failed', is_enabled=False, current_processing=None,
                        error_message='Could not save the result of the match checks.',
                    ).execution_options(synchronize_session=False)
                )
                db.session.commit()
            except Exception:
                db.session.rollback()
                app.logger.error('Could not mark match job %s finished', job_id)
        try:
            publish_scan_event(job_id, final_status)
        finally:
            drain_scan_queue(app, database_scope=database_scope)
