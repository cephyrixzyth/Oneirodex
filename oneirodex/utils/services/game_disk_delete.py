"""Delete files from the games folder without losing them to a failed commit.

Every disk delete works the same way: the entry is renamed into a hidden
quarantine folder beside it (``.oneirodex-delete-<id>/entry``, which scans
ignore), the database change is committed, then the quarantined entry is
purged. If the database change fails the entry is renamed back.

``stage_path`` / ``restore_staged_path`` / ``purge_staged_path`` are that
mechanism on its own. ``delete_game_from_disk`` adds a journal row around it so
a crash between the steps is finished or undone by the background worker.

Only plain renames are used, so this behaves the same on local disks, NFS, SMB
and Unraid user shares. Links are never followed.
"""
from datetime import datetime, timedelta, timezone
import errno
import logging
import os
from pathlib import Path
import shutil
import stat
from uuid import uuid4

from sqlalchemy import or_, select, text
from sqlalchemy.exc import IntegrityError

from oneirodex.models import Game, GameDiskDeletion, ScanJob
from oneirodex.utils.security import is_safe_path_strict

logger = logging.getLogger(__name__)


class GameDeletionConflict(Exception):
    pass


class GameDeletionRecoveryPending(Exception):
    pass


class GameDeletionScanRunning(Exception):
    pass


class GameDeletionLinked(GameDeletionConflict):
    """The library entry is a symlink or junction; links are never followed."""


# A journal row that still cannot finish after this long stops blocking its
# game: the row is dropped, the files stay where they are and are logged.
ABANDON_AFTER = timedelta(hours=24)
#: How long a freshly prepared row is left to the request that created it.
RECONCILE_GRACE = timedelta(seconds=30)


def _lstat(path):
    try:
        return os.lstat(path)
    except (FileNotFoundError, NotADirectoryError):
        return None


def _is_link(entry):
    return stat.S_ISLNK(entry.st_mode) or bool(
        getattr(entry, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    )


def _identity(entry):
    if entry is None or not entry.st_ino or (
        getattr(entry, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    ):
        return None
    return f'{entry.st_dev}:{entry.st_ino}:{stat.S_IFMT(entry.st_mode)}'


def _rename_without_replace(source, destination):
    # Every destination is either a fresh random quarantine name inside a
    # folder created for it, or the original name being restored.
    if _lstat(destination) is not None:
        raise FileExistsError(errno.EEXIST, os.strerror(errno.EEXIST), str(destination))
    os.rename(source, destination)


def _move_entry(source, destination, *, identity):
    if _identity(_lstat(source)) != identity:
        raise GameDeletionRecoveryPending()
    _rename_without_replace(source, destination)


def _check_single_filesystem(path, device):
    """Refuse to purge a folder that has another filesystem mounted inside."""
    for directory, children, _files in os.walk(path):
        for name in children:
            child = os.lstat(os.path.join(directory, name))
            if not _is_link(child) and child.st_dev != device:
                raise GameDeletionRecoveryPending()


def _purge_entry(path, entry, *, identity):
    if _identity(_lstat(path)) != identity:
        raise GameDeletionRecoveryPending()
    if stat.S_ISDIR(entry.st_mode) and not _is_link(entry):
        _check_single_filesystem(path, entry.st_dev)
        shutil.rmtree(path)
    else:
        os.unlink(path)


def _sync_directory(path):
    """Make a rename inside ``path`` durable where the platform allows it."""
    if os.name == 'nt':
        return
    try:
        fd = os.open(path, os.O_RDONLY)
    except OSError:
        return
    try:
        os.fsync(fd)
    except OSError:
        pass
    finally:
        os.close(fd)


def _staged_path(original, operation_id):
    return original.with_name(f'.oneirodex-delete-{operation_id}') / 'entry'


def _remove_stage_directory(staged):
    try:
        os.rmdir(Path(staged).parent)
    except OSError:
        pass  # Only an empty quarantine directory is eligible for removal here.


def stage_path(path):
    """Move ``path`` into a new quarantine folder beside it and return where it went."""
    original = Path(path)
    staged = _staged_path(original, uuid4().hex)
    identity = _identity(_lstat(original))
    os.mkdir(staged.parent, mode=0o700)
    try:
        _move_entry(original, staged, identity=identity)
    except BaseException:
        _remove_stage_directory(staged)
        raise
    return str(staged)


def restore_staged_path(staged, path):
    """Put a staged entry back under its original name."""
    _rename_without_replace(staged, path)
    _remove_stage_directory(staged)


def purge_staged_path(staged):
    """Delete a staged entry for good, together with its quarantine folder."""
    entry = _lstat(staged)
    if entry is not None:
        _purge_entry(staged, entry, identity=_identity(entry))
    _remove_stage_directory(staged)


def _checked_parent(original, allowed_bases):
    """Return the real parent folder of ``original`` and its identity."""
    if not is_safe_path_strict(str(original), allowed_bases)[0]:
        raise GameDeletionRecoveryPending()
    parent = original.parent.resolve(strict=True)
    if not is_safe_path_strict(str(parent / original.name), allowed_bases)[0]:
        raise GameDeletionRecoveryPending()
    return parent, _identity(parent.stat())


def _exclude_active_scans(session):
    # All scan admissions write scan_jobs before scanning. SHARE lets other
    # deletes proceed and keeps scan admission out until this transaction ends.
    session.execute(text('LOCK TABLE scan_jobs IN SHARE MODE'))
    if session.scalar(select(ScanJob.id).where(ScanJob.status.in_(('Running', 'Stopping'))).limit(1)):
        raise GameDeletionScanRunning()


def _finish(session, job, allowed_bases):
    original = Path(job.original_path)
    staged = Path(job.staged_path)
    if staged != _staged_path(original, job.operation_id):
        raise GameDeletionRecoveryPending()
    parent, identity = _checked_parent(original, allowed_bases)
    if not job.entry_identity or not identity or identity != job.parent_identity:
        raise GameDeletionRecoveryPending()
    original_entry = parent / original.name
    stage_directory = parent / staged.parent.name
    stage = _lstat(stage_directory)
    if stage is not None:
        if _is_link(stage) or not stat.S_ISDIR(stage.st_mode):
            raise GameDeletionRecoveryPending()
        staged_entry = stage_directory / staged.name
        _recover_entry(session, job, original_entry, staged_entry, _lstat(staged_entry))
        _sync_directory(stage_directory)
    elif job.phase != 'prepared' or _identity(_lstat(original_entry)) != job.entry_identity:
        raise GameDeletionRecoveryPending()
    _sync_directory(parent)
    session.delete(job)
    session.commit()
    if stage is not None:
        _remove_stage_directory(staged_entry)


def _recover_entry(session, job, original, staged, entry):
    expected = job.entry_identity
    if entry is not None and _identity(entry) != expected:
        raise GameDeletionRecoveryPending()
    original_matches = _identity(_lstat(original)) == expected
    if job.phase == 'prepared':
        if entry is not None:
            _exclude_active_scans(session)
            _move_entry(staged, original, identity=expected)
        elif not original_matches:
            raise GameDeletionRecoveryPending()
    elif job.phase == 'committed':
        if original_matches:
            raise GameDeletionRecoveryPending()
        if entry is not None:
            _purge_entry(staged, entry, identity=expected)
    else:
        raise GameDeletionRecoveryPending()


def _discard_empty_stage(original, staged, allowed_bases):
    """Remove a quarantine folder nothing was moved into. rmdir refuses a
    non-empty folder, so a move that did land is never lost here."""
    try:
        parent, _parent_identity = _checked_parent(original, allowed_bases)
        os.rmdir(parent / staged.parent.name)
    except FileNotFoundError:
        return True
    except (OSError, GameDeletionRecoveryPending):
        return False
    return True


def _lock_job(session, game_uuid, operation_id):
    return session.scalar(
        select(GameDiskDeletion)
        .where(GameDiskDeletion.game_uuid == game_uuid, GameDiskDeletion.operation_id == operation_id)
        .execution_options(populate_existing=True)
        .with_for_update()
    )


def delete_game_from_disk(session, game_uuid, path, *, allowed_bases, delete_catalog):
    """Return whether cleanup remains pending after a committed catalog deletion."""
    original = Path(path)
    operation_id = uuid4().hex
    staged = _staged_path(original, operation_id)
    parent, parent_identity = _checked_parent(original, allowed_bases)
    entry = _lstat(parent / original.name)
    entry_identity = _identity(entry)
    if entry is not None and _is_link(entry):
        raise GameDeletionLinked()
    if (
        not parent_identity or not entry_identity
        or not (stat.S_ISREG(entry.st_mode) or stat.S_ISDIR(entry.st_mode))
    ):
        raise GameDeletionConflict()
    job = GameDiskDeletion(
        game_uuid=game_uuid, operation_id=operation_id, original_path=str(original),
        staged_path=str(staged), phase='prepared', created_at=datetime.now(timezone.utc),
        parent_identity=parent_identity, entry_identity=entry_identity,
    )
    session.add(job)
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise GameDeletionConflict() from exc

    committed = False
    stage_created = False
    staged_on_disk = False
    try:
        job = _lock_job(session, game_uuid, operation_id)
        _exclude_active_scans(session)
        game = session.scalar(
            select(Game).where(Game.uuid == game_uuid).execution_options(populate_existing=True)
            .with_for_update()
        )
        if job is None or game is None or game.full_disk_path != path:
            raise GameDeletionConflict()
        parent, identity = _checked_parent(original, allowed_bases)
        source = parent / original.name
        entry = _lstat(source)
        if identity != job.parent_identity or _identity(entry) != job.entry_identity:
            raise GameDeletionConflict()
        if stat.S_ISDIR(entry.st_mode):
            _check_single_filesystem(source, entry.st_dev)
        stage_directory = parent / staged.parent.name
        os.mkdir(stage_directory, mode=0o700)
        stage_created = True
        target = stage_directory / staged.name
        _move_entry(source, target, identity=job.entry_identity)
        staged_on_disk = True
        if _identity(_lstat(target)) != job.entry_identity:
            raise GameDeletionRecoveryPending()
        _sync_directory(stage_directory)
        _sync_directory(parent)
        delete_catalog(game.uuid, job)
    except Exception:
        session.rollback()
        try:
            job = _lock_job(session, game_uuid, operation_id)
            committed = job is not None and job.phase == 'committed'
            if job is not None and not committed and (
                not stage_created
                or (not staged_on_disk and _discard_empty_stage(original, staged, allowed_bases))
            ):
                session.delete(job)
                session.commit()
            elif job is not None:
                _finish(session, job, allowed_bases)
            elif staged_on_disk:
                # A worker may have already finished committed cleanup.
                committed = session.scalar(select(Game.id).where(Game.uuid == game_uuid)) is None
        except Exception as exc:
            session.rollback()
            if committed:
                return True
            raise GameDeletionRecoveryPending() from exc
        if committed:
            return False
        raise

    try:
        job = _lock_job(session, game_uuid, operation_id)
        if job is not None:
            _finish(session, job, allowed_bases)
    except Exception:
        session.rollback()
        return True
    return False


def reconcile_game_disk_deletions(session, *, allowed_bases, limit=25, grace=RECONCILE_GRACE):
    # A row that was only just prepared belongs to a request that is about to
    # lock it and stage the folder. Taking it here first would make that
    # request fail with a conflict, so it is left alone until it has aged.
    settled = datetime.now(timezone.utc) - grace
    next_job = (
        select(GameDiskDeletion)
        .where(or_(GameDiskDeletion.phase != 'prepared', GameDiskDeletion.created_at <= settled))
        .order_by(
            GameDiskDeletion.last_attempt_at.asc().nulls_first(), GameDiskDeletion.created_at,
            GameDiskDeletion.game_uuid,
        )
        .limit(1)
        .execution_options(populate_existing=True)
        .with_for_update(skip_locked=True)
    )
    attempted = set()
    pending = 0
    for _ in range(limit):
        job = session.scalar(next_job.where(GameDiskDeletion.game_uuid.not_in(attempted)))
        if job is None:
            break
        attempted.add(job.game_uuid)
        game_uuid, operation_id = job.game_uuid, job.operation_id
        try:
            _finish(session, job, allowed_bases)
        except (OSError, GameDeletionRecoveryPending, GameDeletionScanRunning) as exc:
            session.rollback()
            job = _lock_job(session, game_uuid, operation_id)
            if job is None:
                continue
            now = datetime.now(timezone.utc)
            created = job.created_at
            if created is not None and created.tzinfo is None:
                created = created.replace(tzinfo=timezone.utc)
            if created is not None and now - created >= ABANDON_AFTER:
                logger.warning(
                    'Game disk deletion for %s abandoned after %s (%s, phase %s). '
                    'Files were left in place: original %s, quarantine %s. '
                    'Delete them by hand if the game is gone.',
                    job.game_uuid, ABANDON_AFTER, type(exc).__name__, job.phase,
                    job.original_path, job.staged_path,
                )
                session.delete(job)
            else:
                pending += 1
                job.last_attempt_at = now
            session.commit()
    return pending
