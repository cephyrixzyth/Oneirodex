"""Approved Organize updates moves, undo and crash recovery.

Phase 2 of ``docs/dev/update-organization.md``. A move is one ``os.rename``
inside the library scan root, recorded as an ``UpdateMove`` row in state
``moving`` and committed *before* the rename, so a crash leaves a record that
startup reconciliation can settle. Nothing is copied, overwritten or deleted.
"""

from __future__ import annotations

import errno
import logging
import os
import threading
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import delete, select

from oneirodex.utils import update_organize as plan

logger = logging.getLogger(__name__)

RUN_CAP = 200
# A ``moving`` row younger than this may belong to a run still in progress.
RECONCILE_AFTER = timedelta(minutes=10)
# Errors that will repeat for every item, so the whole run stops.
_STOP_ERRNOS = {errno.EACCES, errno.EPERM, errno.EROFS, errno.ENOSPC, errno.EXDEV}
_library_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


class UpdateMoveBlocked(Exception):
    """The run cannot start; ``message`` is safe to show."""

    def __init__(self, message, *, code='conflict'):
        super().__init__(message)
        self.message = message
        self.code = code


def _now():
    return datetime.now(timezone.utc)


def _lock_for(library_uuid: str) -> threading.Lock:
    with _locks_guard:
        return _library_locks.setdefault(library_uuid, threading.Lock())


def _scan_running(session) -> bool:
    from oneirodex.models import ScanJob

    return bool(session.scalar(
        select(ScanJob.id).where(ScanJob.status.in_(('Running', 'Stopping'))).limit(1)
    ))


def _library_inputs(session, library, folder_ids=None):
    from oneirodex.models import Game, UnmatchedFolder

    query = (
        select(UnmatchedFolder)
        .where(UnmatchedFolder.library_uuid == library.uuid)
        .where(UnmatchedFolder.status == 'Unmatched')
    )
    if folder_ids is not None:
        query = query.where(UnmatchedFolder.id.in_(list(folder_ids)))
    folders = {row.id: row for row in session.execute(query).scalars()}
    games = {
        game.uuid: game for game in session.execute(
            select(Game).where(Game.library_uuid == library.uuid)
        ).scalars()
    }
    return folders, games


def execute_moves(session, *, library, requested, update_folder_name, allowed_bases, actor_id=None):
    """Move the requested plan items. ``requested`` is ``[{id, destination_relative}]``.

    Each item is re-planned first; an item whose class, safety check or
    destination changed since the person saw it is skipped, not moved.
    """
    from oneirodex.models import UpdateMove
    from oneirodex.utils.helpers.platforms import is_pc_family_library

    root_value = (library.last_scan_folder or '').strip()
    if not root_value:
        raise UpdateMoveBlocked('The library has not been scanned yet')
    if len(requested) > RUN_CAP:
        raise UpdateMoveBlocked(f'Move at most {RUN_CAP} updates at a time', code='bad_request')
    lock = _lock_for(library.uuid)
    if not lock.acquire(blocking=False):
        raise UpdateMoveBlocked('Updates in this library are already being moved')
    try:
        if _scan_running(session):
            raise UpdateMoveBlocked('A scan is running; move updates after it finishes')
        root = Path(root_value)
        wanted = {str(item.get('id')): item.get('destination_relative') for item in requested}
        folders, games = _library_inputs(session, library, wanted)
        result = plan.build_library_plan(
            library_root=root, scan_depth=library.scan_depth, update_folder_name=update_folder_name,
            folders=[plan.FolderRow(row.id, row.folder_path or '') for row in folders.values()],
            games=[plan.GameRow(g.uuid, g.name or '', g.full_disk_path) for g in games.values()],
            allowed_bases=allowed_bases, pc_library=is_pc_family_library(library.platform),
        )
        if not result['available']:
            raise UpdateMoveBlocked('The library scan root is not available')
        if result['read_only']:
            raise UpdateMoveBlocked('This library is mounted read-only')
        planned = {item['id']: item for item in result['items']}
        run_id = str(uuid.uuid4())
        summary = {'run_id': run_id, 'moved': [], 'failed': [], 'skipped': [], 'stopped': None}
        for folder_id, expected in wanted.items():
            item = planned.get(folder_id)
            if (
                item is None or item['class'] == plan.AMBIGUOUS or item['blocked']
                or item['destination_relative'] != expected
            ):
                summary['skipped'].append({
                    'id': folder_id,
                    'reason': (item or {}).get('blocked') or 'The plan changed; reload the page',
                })
                continue
            if summary['stopped']:
                summary['skipped'].append({'id': folder_id, 'reason': 'The run stopped early'})
                continue
            if _scan_running(session):
                summary['stopped'] = 'A scan started; the remaining updates were not moved'
                summary['skipped'].append({'id': folder_id, 'reason': 'The run stopped early'})
                continue
            outcome = _move_one(
                session, root=root, library=library, item=item, folder=folders[folder_id],
                game=games.get(item['game_uuid']) if item['game_uuid'] else None,
                run_id=run_id, actor_id=actor_id, model=UpdateMove,
            )
            if outcome.get('error'):
                summary['failed'].append({'id': folder_id, 'reason': outcome['error']})
                if outcome.get('stop'):
                    summary['stopped'] = outcome['error']
            else:
                summary['moved'].append({'id': folder_id, 'move_id': outcome['move_id']})
        _log_run(library, summary, actor_id)
        return summary
    finally:
        lock.release()


def _move_one(session, *, root, library, item, folder, game, run_id, actor_id, model):
    source = Path(folder.folder_path)
    destination = root / item['destination_relative']
    updates_root = destination.parent
    game_root = updates_root.parent
    record = model(
        id=str(uuid.uuid4()), run_id=run_id, library_uuid=library.uuid,
        game_uuid=game.uuid if game else None, game_name=game.name if game else item['title'],
        folder_name=source.name, source_relative=item['source_relative'],
        destination_relative=item['destination_relative'],
        new_game_relative=item.get('new_game_relative'), state='moving',
        created_by=actor_id, created_at=_now(),
    )
    session.add(record)
    session.commit()  # write-ahead: the record exists before anything on disk changes
    made = []
    moved = False
    try:
        for directory in (game_root, updates_root):
            if not directory.exists():
                directory.mkdir()
                made.append(directory)
        if destination.exists():
            raise FileExistsError(errno.EEXIST, 'destination exists')
        os.rename(source, destination)
        moved = True
        record.state = 'moved'
        record.moved_at = _now()
        session.delete(folder)
        if game is not None and game.full_disk_path:
            from oneirodex.utils.scanning import process_game_updates

            process_game_updates(
                game.name, game.full_disk_path, str(updates_root), library.uuid, updates_root.name,
            )
        session.commit()
        return {'move_id': record.id}
    except Exception as exc:
        session.rollback()
        if moved and destination.exists() and not source.exists():
            try:
                os.rename(destination, source)
                moved = False
            except OSError:
                logger.exception('Could not reverse an update move after a failed commit')
        if not moved:
            for directory in reversed(made):
                try:
                    directory.rmdir()
                except OSError:
                    pass
        message, stop = _describe(exc)
        _settle(session, model, record.id, 'moved' if moved else 'failed', None if moved else message)
        return {'error': message, 'stop': stop}


def _describe(exc):
    if isinstance(exc, OSError):
        code = exc.errno
        if code in (errno.EACCES, errno.EPERM):
            return 'No write access in this library', True
        if code == errno.EROFS:
            return 'This library is mounted read-only', True
        if code == errno.ENOSPC:
            return 'The disk is full', True
        if code == errno.EXDEV:
            return 'The update and the game are on different disks', True
        if code == errno.EEXIST:
            return 'An update with this folder name is already there', False
        if code == errno.ENOENT:
            return 'The update folder is no longer there', False
        return 'The folder could not be moved', False
    return 'The move could not be recorded', False


def _settle(session, model, move_id, state, error):
    try:
        row = session.get(model, move_id)
        if row is not None:
            row.state = state
            row.error = error
            session.commit()
    except Exception:
        session.rollback()
        logger.exception('Could not record the outcome of update move %s', move_id)


def _log_run(library, summary, actor_id):
    try:
        from oneirodex.utils.event_logging import log_system_event

        text = (
            f'Organize updates in {library.name}: {len(summary["moved"])} moved, '
            f'{len(summary["failed"])} failed, {len(summary["skipped"])} skipped'
        )
        if summary['stopped']:
            text += f' (stopped: {summary["stopped"]})'
        log_system_event(text, event_type='update_organize', event_level='information', audit_user=actor_id)
    except Exception:
        logger.warning('Could not write the Organize updates activity entry')


ORGANIZE_MODES = ('off', 'plan', 'move')


def has_reviewed_run(session, library_uuid) -> bool:
    """A person has moved updates in this library before (the gate for automatic moves)."""
    from oneirodex.models import UpdateMove

    return bool(session.scalar(
        select(UpdateMove.id)
        .where(UpdateMove.library_uuid == library_uuid)
        .where(UpdateMove.created_by.is_not(None))
        .where(UpdateMove.state.in_(('moved', 'undone')))
        .limit(1)
    ))


def organize_after_scan(session, library, *, update_folder_name, allowed_bases):
    """Scan tail for a library's Organize updates mode. Never raises.

    ``plan`` writes the plan's counts to Activity. ``move`` also moves every
    ready item, logged and undoable like a person's run, but only once a
    person has completed a run in this library; until then it acts as ``plan``.
    """
    mode = getattr(library, 'organize_updates_mode', None) or 'off'
    if mode not in ('plan', 'move'):
        return None
    try:
        from oneirodex.utils.helpers.platforms import is_pc_family_library

        root_value = (library.last_scan_folder or '').strip()
        if not root_value:
            return None
        folders, games = _library_inputs(session, library)
        folders = {k: v for k, v in folders.items() if plan.is_update_package(Path(v.folder_path or '').name)}
        if not folders:
            return {'mode': mode, 'ready': 0}
        result = plan.build_library_plan(
            library_root=root_value, scan_depth=library.scan_depth, update_folder_name=update_folder_name,
            folders=[plan.FolderRow(row.id, row.folder_path or '') for row in folders.values()],
            games=[plan.GameRow(g.uuid, g.name or '', g.full_disk_path) for g in games.values()],
            allowed_bases=allowed_bases, pc_library=is_pc_family_library(library.platform),
        )
        ready = [item for item in result['items'] if item['class'] != plan.AMBIGUOUS and not item['blocked']]
        counts = plan.plan_counts(result['items'])
        if mode == 'move' and ready and has_reviewed_run(session, library.uuid):
            summary = execute_moves(
                session, library=library,
                requested=[{'id': i['id'], 'destination_relative': i['destination_relative']} for i in ready[:RUN_CAP]],
                update_folder_name=update_folder_name, allowed_bases=allowed_bases, actor_id=None,
            )
            return {'mode': mode, 'ready': len(ready), 'moved': len(summary['moved'])}
        waiting = mode == 'move' and ready
        _log_text(
            f'Organize updates plan for {library.name} after scan: {counts["ready"]} ready, '
            f'{counts["blocked"]} blocked, {counts["ambiguous"]} skipped.'
            + (' Automatic moves start after a person has moved updates in this library once.' if waiting else ''),
        )
        return {'mode': mode, 'ready': len(ready), 'moved': 0}
    except UpdateMoveBlocked as exc:
        _log_text(f'Organize updates after scan skipped for {library.name}: {exc.message}')
        return None
    except Exception:
        session.rollback()
        logger.exception('Organize updates after scan failed')
        return None


def _log_text(text):
    try:
        from oneirodex.utils.event_logging import log_system_event

        log_system_event(text, event_type='update_organize', event_level='information')
    except Exception:
        logger.warning('Could not write the Organize updates activity entry')


def undo_move(session, *, move_id, allowed_bases, actor_id=None):
    """Move one update back. Refuses rather than overwrites."""
    from oneirodex.models import GameUpdate, Library, UnmatchedFolder, UpdateMove
    from oneirodex.utils.security import is_safe_path_strict

    move = session.get(UpdateMove, move_id)
    if move is None:
        raise UpdateMoveBlocked('Move not found', code='not_found')
    if move.state != 'moved':
        raise UpdateMoveBlocked('Only completed moves can be undone')
    library = session.get(Library, move.library_uuid)
    root_value = (getattr(library, 'last_scan_folder', None) or '').strip()
    if not root_value or not Path(root_value).is_dir():
        raise UpdateMoveBlocked('The library scan root is not available')
    root = Path(root_value)
    source = root / move.source_relative
    destination = root / move.destination_relative
    for path in (source, destination):
        if not is_safe_path_strict(str(path), allowed_bases)[0] or not plan._inside(path, root):
            raise UpdateMoveBlocked('The move points outside this library scan root')
    if not destination.is_dir() or destination.is_symlink() or plan._symlink_below(destination, root):
        raise UpdateMoveBlocked('The moved update folder is no longer where it was put')
    if os.path.lexists(source):
        raise UpdateMoveBlocked('Something already exists at the original location')
    if not source.parent.is_dir() or plan._symlink_below(source.parent, root):
        raise UpdateMoveBlocked("The update's original folder no longer exists")
    if _scan_running(session):
        raise UpdateMoveBlocked('A scan is running; undo after it finishes')
    lock = _lock_for(move.library_uuid)
    if not lock.acquire(blocking=False):
        raise UpdateMoveBlocked('Updates in this library are being moved')
    try:
        os.rename(destination, source)
        try:
            session.execute(delete(GameUpdate).where(GameUpdate.file_path == str(destination)))
            session.add(UnmatchedFolder(
                library_uuid=move.library_uuid, folder_path=str(source), status='Unmatched',
                content_type='Games', failed_time=datetime.now(timezone.utc).replace(tzinfo=None),
            ))
            move.state = 'undone'
            move.undone_at = _now()
            session.commit()
        except Exception:
            session.rollback()
            try:
                os.rename(source, destination)
            except OSError:
                logger.exception('Could not reverse an update undo after a failed commit')
            raise UpdateMoveBlocked('The undo could not be recorded', code='internal')
        if move.new_game_relative:
            for directory in (destination.parent, root / move.new_game_relative):
                try:
                    directory.rmdir()  # only when empty
                except OSError:
                    break
        try:
            from oneirodex.utils.event_logging import log_system_event

            log_system_event(
                f'Organize updates: moved {move.folder_name} back to {move.source_relative}',
                event_type='update_organize', event_level='information', audit_user=actor_id,
            )
        except Exception:
            pass
        return {'move_id': move.id, 'state': move.state}
    finally:
        lock.release()


def reconcile_update_moves(session, *, limit=100):
    """Settle moves a crash left in ``moving``. Returns how many need review.

    Runs from the periodic file-cleanup worker, so rows from a run that may
    still be in progress (recent, or its library lock held) are left alone.
    """
    from oneirodex.models import Library, UnmatchedFolder, UpdateMove

    rows = session.execute(
        select(UpdateMove).where(UpdateMove.state == 'moving').limit(limit)
    ).scalars().all()
    review = 0
    cutoff = _now() - RECONCILE_AFTER
    for move in rows:
        created = move.created_at
        if created is not None and created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        lock = _lock_for(move.library_uuid)
        if (created is not None and created > cutoff) or lock.locked():
            continue  # possibly still in flight in this process
        library = session.get(Library, move.library_uuid)
        root_value = (getattr(library, 'last_scan_folder', None) or '').strip()
        if not root_value or not Path(root_value).is_dir():
            review += 1
            continue
        root = Path(root_value)
        source = root / move.source_relative
        destination = root / move.destination_relative
        if destination.exists() and not source.exists():
            move.state = 'moved'
            move.moved_at = move.moved_at or _now()
            session.execute(delete(UnmatchedFolder).where(
                UnmatchedFolder.library_uuid == move.library_uuid,
                UnmatchedFolder.folder_path == str(source),
            ))
        elif source.exists() and not destination.exists():
            move.state = 'failed'
            move.error = 'Interrupted before the move; nothing changed'
        else:
            move.state = 'failed'
            move.error = 'Interrupted; check both folders'
            review += 1
    session.commit()
    return review


def recent_moves(session, *, library_uuid=None, limit=100):
    from oneirodex.models import UpdateMove

    query = select(UpdateMove).order_by(UpdateMove.created_at.desc()).limit(limit)
    if library_uuid:
        query = query.where(UpdateMove.library_uuid == library_uuid)
    return [
        {
            'id': move.id, 'run_id': move.run_id, 'library_uuid': move.library_uuid,
            'game_uuid': move.game_uuid, 'game_name': move.game_name,
            'folder_name': move.folder_name, 'source_relative': move.source_relative,
            'destination_relative': move.destination_relative,
            'new_game_relative': move.new_game_relative, 'state': move.state, 'error': move.error,
            'created_at': move.created_at.isoformat() if move.created_at else None,
            'moved_at': move.moved_at.isoformat() if move.moved_at else None,
            'undone_at': move.undone_at.isoformat() if move.undone_at else None,
        }
        for move in session.execute(query).scalars()
    ]
