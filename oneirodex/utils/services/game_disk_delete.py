"""Stage game files until the catalog commit decides their fate."""
from contextlib import contextmanager
from datetime import datetime, timezone
import ctypes
import errno
import os
from pathlib import Path
import shutil
import stat
import sys
from uuid import uuid4

from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError

from oneirodex.models import Game, GameDiskDeletion, ScanJob
from oneirodex.utils.security import is_safe_path_strict


class GameDeletionConflict(Exception):
    pass


class GameDeletionRecoveryPending(Exception):
    pass


class GameDeletionScanRunning(Exception):
    pass


def _rename_without_replace(source, destination, *, parent_fd=None):
    if os.name == 'nt':
        os.rename(source, destination)
        return
    libc = ctypes.CDLL(None, use_errno=True)
    if sys.platform == 'darwin':
        result = libc.renameatx_np(parent_fd, os.fsencode(source), parent_fd, os.fsencode(destination), 4)
    elif sys.platform.startswith('linux') and hasattr(libc, 'renameat2'):
        result = libc.renameat2(parent_fd, os.fsencode(source), parent_fd, os.fsencode(destination), 1)
    else:
        raise OSError(errno.ENOTSUP, 'Atomic rename without replacement is unavailable')
    if result != 0:
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error))


def _lstat(path, parent_fd=None):
    try:
        return os.stat(path, dir_fd=parent_fd, follow_symlinks=False)
    except FileNotFoundError:
        return None


def _identity(entry):
    if entry is None or not entry.st_ino or (
        getattr(entry, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    ):
        return None
    return f'{entry.st_dev}:{entry.st_ino}:{stat.S_IFMT(entry.st_mode)}'


@contextmanager
def _pin_windows_parent(parent):
    from ctypes import wintypes

    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    open_dir = kernel.CreateFileW
    open_dir.argtypes = [
        wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID,
        wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE,
    ]
    open_dir.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    share_read_write = 0x3
    open_existing = 3
    directory_and_no_reparse = 0x02200000
    invalid_handle = ctypes.c_void_p(-1).value
    handles = []
    try:
        for directory in (*reversed(parent.parents), parent):
            if directory == Path(directory.anchor):
                continue
            # Omit FILE_SHARE_DELETE to keep this component in place until
            # the path-based Windows rename or removal call has returned.
            handle = open_dir(str(directory), 0, share_read_write, None,
                              open_existing, directory_and_no_reparse, None)
            if handle == invalid_handle:
                raise ctypes.WinError(ctypes.get_last_error())
            handles.append(handle)
            if directory.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
                raise GameDeletionRecoveryPending()
        yield _identity(parent.stat())
    finally:
        for handle in reversed(handles):
            kernel.CloseHandle(handle)


@contextmanager
def _open_parent(original, allowed_bases):
    if not is_safe_path_strict(str(original), allowed_bases)[0]:
        raise GameDeletionRecoveryPending()
    parent = original.parent.resolve(strict=True)
    if not is_safe_path_strict(str(parent / original.name), allowed_bases)[0]:
        raise GameDeletionRecoveryPending()
    if os.name == 'nt':
        with _pin_windows_parent(parent) as identity:
            yield parent, None, identity
        return

    # Walk the canonical path without following a replacement symlink. Keep
    # the directory open so rename, stat and removal use the same directory.
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    parent_fd = os.open(parent.anchor, flags)
    try:
        for part in parent.parts[1:]:
            child_fd = os.open(part, flags, dir_fd=parent_fd)
            os.close(parent_fd)
            parent_fd = child_fd
        yield Path(), parent_fd, _identity(os.fstat(parent_fd))
    finally:
        os.close(parent_fd)


def _exclude_active_scans(session):
    # All scan admissions write scan_jobs before scanning. SHARE lets other
    # deletes proceed and keeps scan admission out until this transaction ends.
    session.execute(text('LOCK TABLE scan_jobs IN SHARE MODE'))
    if session.scalar(select(ScanJob.id).where(ScanJob.status.in_(('Running', 'Stopping'))).limit(1)):
        raise GameDeletionScanRunning()


def _finish(session, job, allowed_bases):
    original = Path(job.original_path)
    staged = Path(job.staged_path)
    if staged != original.with_name(f'.oneirodex-delete-{job.operation_id}'):
        raise GameDeletionRecoveryPending()
    with _open_parent(original, allowed_bases) as (parent, parent_fd, identity):
        if not job.entry_identity or not identity or identity != job.parent_identity:
            raise GameDeletionRecoveryPending()
        original_entry = parent / original.name
        staged_entry = parent / staged.name
        entry = _lstat(staged_entry, parent_fd)
        if entry is not None and _identity(entry) != job.entry_identity:
            raise GameDeletionRecoveryPending()
        if job.phase == 'prepared':
            if entry is not None:
                _exclude_active_scans(session)
                _rename_without_replace(staged_entry, original_entry, parent_fd=parent_fd)
            elif _identity(_lstat(original_entry, parent_fd)) != job.entry_identity:
                raise GameDeletionRecoveryPending()
        elif job.phase == 'committed':
            if entry is not None and stat.S_ISDIR(entry.st_mode):
                shutil.rmtree(staged_entry, dir_fd=parent_fd)
            elif entry is not None and stat.S_ISREG(entry.st_mode):
                os.unlink(staged_entry, dir_fd=parent_fd)
            elif entry is not None:
                raise GameDeletionRecoveryPending()
        else:
            raise GameDeletionRecoveryPending()
        if parent_fd is not None:
            os.fsync(parent_fd)
    session.delete(job)
    session.commit()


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
    staged = original.with_name(f'.oneirodex-delete-{operation_id}')
    with _open_parent(original, allowed_bases) as (parent, parent_fd, parent_identity):
        entry = _lstat(parent / original.name, parent_fd)
        entry_identity = _identity(entry)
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
        with _open_parent(original, allowed_bases) as (parent, parent_fd, identity):
            source = parent / original.name
            if identity != job.parent_identity or _identity(_lstat(source, parent_fd)) != job.entry_identity:
                raise GameDeletionConflict()
            _rename_without_replace(source, parent / staged.name, parent_fd=parent_fd)
            staged_on_disk = True
            if _identity(_lstat(parent / staged.name, parent_fd)) != job.entry_identity:
                raise GameDeletionRecoveryPending()
            if parent_fd is not None:
                os.fsync(parent_fd)
        delete_catalog(game.uuid, job)
    except Exception:
        session.rollback()
        try:
            job = _lock_job(session, game_uuid, operation_id)
            committed = job is not None and job.phase == 'committed'
            if job is not None:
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


def reconcile_game_disk_deletions(session, *, allowed_bases, limit=25):
    next_job = (
        select(GameDiskDeletion)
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
        try:
            _finish(session, job, allowed_bases)
        except (OSError, GameDeletionRecoveryPending, GameDeletionScanRunning):
            pending += 1
            job.last_attempt_at = datetime.now(timezone.utc)
            session.commit()
    return pending
