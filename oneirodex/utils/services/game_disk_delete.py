"""Stage game files until the catalog commit decides their fate."""
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import ctypes
import errno
import logging
import os
from pathlib import Path
import shutil
import stat
import sys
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


class GameDeletionUnsupported(GameDeletionRecoveryPending):
    """The games mount cannot stage a deletion safely (ownership or modes forced)."""


# A journal row that still cannot finish after this long stops blocking its
# game: the row is dropped, the files stay where they are and are logged.
ABANDON_AFTER = timedelta(hours=24)
#: How long a freshly prepared row is left to the request that created it.
RECONCILE_GRACE = timedelta(seconds=30)

# rename(2) flags are not universal: NFS, SMB/CIFS and FUSE filesystems
# without rename2 support (Unraid's /mnt/user shares) answer EINVAL/ENOSYS.
_NOREPLACE_UNSUPPORTED = {errno.EINVAL, errno.ENOSYS, errno.ENOTSUP, errno.EOPNOTSUPP}


def _rename_without_replace(source, destination, *, source_fd, destination_fd):
    try:
        _rename_noreplace_syscall(source, destination, source_fd=source_fd, destination_fd=destination_fd)
    except OSError as exc:
        if exc.errno not in _NOREPLACE_UNSUPPORTED:
            raise
        # The filesystem has no no-replace rename. Check, then rename: every
        # destination here is either a fresh random quarantine name inside a
        # private folder, or the original name being restored.
        if _lstat(destination, destination_fd) is not None:
            raise FileExistsError(errno.EEXIST, os.strerror(errno.EEXIST), str(destination)) from exc
        os.rename(source, destination, src_dir_fd=source_fd, dst_dir_fd=destination_fd)


def _rename_noreplace_syscall(source, destination, *, source_fd, destination_fd):
    libc = ctypes.CDLL(None, use_errno=True)
    if sys.platform == 'darwin':
        result = libc.renameatx_np(source_fd, os.fsencode(source), destination_fd, os.fsencode(destination), 4)
    elif sys.platform.startswith('linux') and hasattr(libc, 'renameat2'):
        result = libc.renameat2(source_fd, os.fsencode(source), destination_fd, os.fsencode(destination), 1)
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
def _pin_windows_path(path, *, access=0):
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
    # Omit FILE_SHARE_DELETE so the opened entry stays at this name.
    handle = open_dir(str(path), access, share_read_write, None, open_existing,
                      directory_and_no_reparse, None)
    if handle == invalid_handle:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        if not _identity(path.lstat()):
            raise GameDeletionRecoveryPending()
        yield kernel, handle
    finally:
        kernel.CloseHandle(handle)


@contextmanager
def _pin_windows_parent(parent):
    from contextlib import ExitStack

    with ExitStack() as stack:
        for directory in (*reversed(parent.parents), parent):
            if directory == Path(directory.anchor):
                continue
            stack.enter_context(_pin_windows_path(directory))
        yield _identity(parent.stat())


def _change_windows_entry(kernel, handle, *, destination=None):
    from ctypes import wintypes

    if destination is None:
        info_type = 4  # FileDispositionInfo
        buffer = wintypes.BOOLEAN(True)
    else:
        info_type = 3  # FileRenameInfo
        name = os.fsdecode(destination).encode('utf-16-le')

        class RenameInfo(ctypes.Structure):
            _fields_ = [('replace_existing', wintypes.DWORD), ('root', wintypes.HANDLE),
                        ('name_length', wintypes.DWORD), ('name', ctypes.c_char * (len(name) + 2))]

        buffer = RenameInfo(0, None, len(name))
        ctypes.memmove(ctypes.addressof(buffer) + RenameInfo.name.offset, name, len(name))
    change = kernel.SetFileInformationByHandle
    change.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPVOID, wintypes.DWORD]
    change.restype = wintypes.BOOL
    if not change(handle, info_type, ctypes.byref(buffer), ctypes.sizeof(buffer)):
        raise ctypes.WinError(ctypes.get_last_error())


def _move_entry(source, destination, *, source_fd, destination_fd, identity):
    if os.name == 'nt':
        with _pin_windows_path(source, access=0x10000) as (kernel, handle):
            if _identity(_lstat(source)) != identity:
                raise GameDeletionRecoveryPending()
            _change_windows_entry(kernel, handle, destination=destination)
    else:
        _rename_without_replace(source, destination, source_fd=source_fd, destination_fd=destination_fd)


def _purge_entry(path, entry, *, parent_fd, identity):
    is_directory = stat.S_ISDIR(entry.st_mode)
    if os.name == 'nt':
        with _pin_windows_path(path, access=0x10000) as (kernel, handle):
            if _identity(_lstat(path)) != identity:
                raise GameDeletionRecoveryPending()
            if is_directory:
                with os.scandir(path) as children:
                    for child in children:
                        child_entry = child.stat(follow_symlinks=False)
                        child_identity = _identity(child_entry)
                        if child_identity:
                            _purge_entry(Path(child.path), child_entry, parent_fd=None, identity=child_identity)
                        elif child.is_junction():
                            raise GameDeletionRecoveryPending()
                        else:
                            os.unlink(child.path)
            _change_windows_entry(kernel, handle)
    elif is_directory:
        _check_nested_mounts(path, parent_fd, entry.st_dev)
        shutil.rmtree(path, dir_fd=parent_fd)
    else:
        os.unlink(path, dir_fd=parent_fd)


def _check_nested_mounts(path, parent_fd, device):
    if sys.platform.startswith('linux'):
        staged = os.fsencode(Path(os.readlink(f'/proc/self/fd/{parent_fd}')) / path)
        with open('/proc/self/mountinfo', 'rb') as mounts:
            for line in mounts:
                mount = line.split()[4]
                for escape, character in ((b'\\040', b' '), (b'\\011', b'\t'),
                                          (b'\\012', b'\n'), (b'\\134', b'\\')):
                    mount = mount.replace(escape, character)
                if mount == staged or mount.startswith(staged + b'/'):
                    raise GameDeletionRecoveryPending()
    for _, _, _, directory_fd in os.fwalk(path, follow_symlinks=False, dir_fd=parent_fd):
        if os.fstat(directory_fd).st_dev != device:
            raise GameDeletionRecoveryPending()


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


@contextmanager
def _open_stage(directory, parent_fd):
    if parent_fd is None:
        with _pin_windows_path(directory):
            yield directory, None
        return
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent_fd)
    try:
        info = os.fstat(fd)
        if info.st_uid != os.geteuid() or info.st_mode & 0o777 != 0o700:
            # Mounts that force owner or modes (SMB/CIFS uid=/file_mode=, NFS
            # squash) cannot keep the quarantine folder private.
            raise GameDeletionUnsupported()
        yield Path(), fd
    finally:
        os.close(fd)


def _staged_path(original, operation_id):
    return original.with_name(f'.oneirodex-delete-{operation_id}') / 'entry'


def _finish(session, job, allowed_bases):
    original = Path(job.original_path)
    staged = Path(job.staged_path)
    if staged != _staged_path(original, job.operation_id):
        raise GameDeletionRecoveryPending()
    with _open_parent(original, allowed_bases) as (parent, parent_fd, identity):
        if not job.entry_identity or not identity or identity != job.parent_identity:
            raise GameDeletionRecoveryPending()
        original_entry = parent / original.name
        stage_directory = parent / staged.parent.name
        stage_exists = _lstat(stage_directory, parent_fd) is not None
        if stage_exists:
            with _open_stage(stage_directory, parent_fd) as (stage, stage_fd):
                staged_entry = stage / staged.name
                entry = _lstat(staged_entry, stage_fd)
                _recover_entry(session, job, original_entry, parent_fd, staged_entry, stage_fd, entry)
                if stage_fd is not None:
                    os.fsync(stage_fd)
        elif job.phase != 'prepared' or _identity(_lstat(original_entry, parent_fd)) != job.entry_identity:
            raise GameDeletionRecoveryPending()
        if parent_fd is not None:
            os.fsync(parent_fd)
        session.delete(job)
        session.commit()
        if stage_exists:
            try:
                os.rmdir(stage_directory, dir_fd=parent_fd)
            except OSError:
                pass  # Only an empty quarantine directory is eligible for removal here.


def _recover_entry(session, job, original, parent_fd, staged, stage_fd, entry):
    expected = job.entry_identity
    if entry is not None and _identity(entry) != expected:
        raise GameDeletionRecoveryPending()
    original_matches = _identity(_lstat(original, parent_fd)) == expected
    if job.phase == 'prepared':
        if entry is not None:
            _exclude_active_scans(session)
            _move_entry(staged, original, source_fd=stage_fd, destination_fd=parent_fd, identity=expected)
        elif not original_matches:
            raise GameDeletionRecoveryPending()
    elif job.phase == 'committed':
        if original_matches:
            raise GameDeletionRecoveryPending()
        if entry is not None:
            _purge_entry(staged, entry, parent_fd=stage_fd, identity=expected)
    else:
        raise GameDeletionRecoveryPending()


def _discard_empty_stage(original, staged, allowed_bases):
    """Remove a quarantine folder nothing was moved into. rmdir refuses a
    non-empty folder, so a move that did land is never lost here."""
    try:
        with _open_parent(original, allowed_bases) as (parent, parent_fd, _identity_now):
            os.rmdir(parent / staged.parent.name, dir_fd=parent_fd)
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
    with _open_parent(original, allowed_bases) as (parent, parent_fd, parent_identity):
        entry = _lstat(parent / original.name, parent_fd)
        entry_identity = _identity(entry)
        if entry is not None and (
            stat.S_ISLNK(entry.st_mode)
            or getattr(entry, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
        ):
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
        with _open_parent(original, allowed_bases) as (parent, parent_fd, identity):
            source = parent / original.name
            entry = _lstat(source, parent_fd)
            if identity != job.parent_identity or _identity(entry) != job.entry_identity:
                raise GameDeletionConflict()
            if parent_fd is not None and stat.S_ISDIR(entry.st_mode):
                _check_nested_mounts(source, parent_fd, entry.st_dev)
            stage_directory = parent / staged.parent.name
            os.mkdir(stage_directory, mode=0o700, dir_fd=parent_fd)
            stage_created = True
            with _open_stage(stage_directory, parent_fd) as (stage, stage_fd):
                target = stage / staged.name
                _move_entry(source, target, source_fd=parent_fd, destination_fd=stage_fd, identity=job.entry_identity)
                staged_on_disk = True
                if _identity(_lstat(target, stage_fd)) != job.entry_identity:
                    raise GameDeletionRecoveryPending()
                if stage_fd is not None:
                    os.fsync(stage_fd)
            if parent_fd is not None:
                os.fsync(parent_fd)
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
