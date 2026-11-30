"""Stage game files until the catalog commit decides their fate."""
from datetime import datetime, timezone
import ctypes
import errno
import os
from pathlib import Path
import shutil
import stat
import sys
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from oneirodex.models import Game, GameDiskDeletion
from oneirodex.utils.security import is_safe_path_strict


class GameDeletionConflict(Exception):
    pass


class GameDeletionRecoveryPending(Exception):
    pass


def _rename_without_replace(source, destination):
    if os.name == 'nt':
        os.rename(source, destination)
        return
    libc = ctypes.CDLL(None, use_errno=True)
    if sys.platform == 'darwin':
        result = libc.renamex_np(os.fsencode(source), os.fsencode(destination), 4)
    elif sys.platform.startswith('linux') and hasattr(libc, 'renameat2'):
        result = libc.renameat2(-100, os.fsencode(source), -100, os.fsencode(destination), 1)
    else:
        raise OSError(errno.ENOTSUP, 'Atomic rename without replacement is unavailable')
    if result != 0:
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error))


def _sync_parent(path):
    if os.name != 'nt':
        fd = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def _lstat(path):
    try:
        return path.lstat()
    except FileNotFoundError:
        return None


def _finish(session, job, allowed_bases):
    original = Path(job.original_path)
    staged = Path(job.staged_path)
    if staged != original.with_name(f'.oneirodex-delete-{job.operation_id}'):
        raise GameDeletionRecoveryPending()
    if not all(is_safe_path_strict(str(path), allowed_bases)[0] for path in (original, staged)):
        raise GameDeletionRecoveryPending()
    if not original.parent.is_dir():
        raise GameDeletionRecoveryPending()
    entry = _lstat(staged)
    moved = entry is not None
    if job.phase == 'prepared':
        if entry is not None:
            _rename_without_replace(staged, original)
        elif _lstat(original) is None:
            raise GameDeletionRecoveryPending()
    elif job.phase == 'committed':
        if entry is not None:
            if stat.S_ISDIR(entry.st_mode):
                shutil.rmtree(staged)
            elif stat.S_ISREG(entry.st_mode):
                staged.unlink()
            else:
                raise GameDeletionRecoveryPending()
    else:
        raise GameDeletionRecoveryPending()
    if moved:
        _sync_parent(original)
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
    job = GameDiskDeletion(
        game_uuid=game_uuid, operation_id=operation_id, original_path=str(original),
        staged_path=str(staged), phase='prepared', created_at=datetime.now(timezone.utc),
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
        game = session.scalar(
            select(Game).where(Game.uuid == game_uuid).execution_options(populate_existing=True)
            .with_for_update()
        )
        if job is None or game is None or game.full_disk_path != path:
            raise GameDeletionConflict()
        entry = _lstat(original)
        if (
            not is_safe_path_strict(path, allowed_bases)[0]
            or entry is None
            or not (stat.S_ISREG(entry.st_mode) or stat.S_ISDIR(entry.st_mode))
        ):
            raise GameDeletionConflict()
        _rename_without_replace(original, staged)
        staged_on_disk = True
        _sync_parent(original)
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
    keys = session.execute(
        select(GameDiskDeletion.game_uuid, GameDiskDeletion.operation_id)
        .order_by(GameDiskDeletion.created_at).limit(limit)
    ).all()
    pending = 0
    for game_uuid, operation_id in keys:
        try:
            job = session.scalar(
                select(GameDiskDeletion)
                .where(
                    GameDiskDeletion.game_uuid == game_uuid,
                    GameDiskDeletion.operation_id == operation_id,
                )
                .execution_options(populate_existing=True)
                .with_for_update(skip_locked=True)
            )
            if job is not None:
                _finish(session, job, allowed_bases)
        except (OSError, GameDeletionRecoveryPending):
            session.rollback()
            pending += 1
    return pending
