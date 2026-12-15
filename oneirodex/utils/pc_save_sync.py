"""Cross-device PC save sync (INSP-1).

The desktop companion zips a game's save folders and uploads them here with
the revision it last synced from. If another device uploaded since, the
upload is a conflict: the companion shows both sides and the member picks one
(upload with ``force``, or download the newest). Nothing is ever merged file
by file, and older revisions stay downloadable until retention drops them.

Archives are plain zip files under ``<library>/pc_saves/<user>/<game>/`` (or
``PC_SAVES_DIR``). Each upload is checked: a real zip, a bounded number of
entries, no absolute or parent-relative names, and a size cap
(``PC_SAVE_MAX_MB``, default 64).
"""

from __future__ import annotations

import hashlib
import io
import os
import uuid
import zipfile
from pathlib import Path

from sqlalchemy import func, select

from oneirodex.models import PcSaveSnapshot
from oneirodex.runtime_native.db_session import native_db as db

KEEP_REVISIONS = 20
MAX_ENTRIES = 20_000


class SaveSyncError(Exception):
    def __init__(self, message: str, code: str = 'bad_request', detail=None):
        super().__init__(message)
        self.code = code
        self.detail = detail


def max_upload_bytes() -> int:
    try:
        megabytes = int(os.getenv('PC_SAVE_MAX_MB') or 64)
    except ValueError:
        megabytes = 64
    return max(1, min(megabytes, 1024)) * 1024 * 1024


def pc_saves_root() -> Path:
    override = (os.getenv('PC_SAVES_DIR') or '').strip()
    if override:
        return Path(override)
    from oneirodex.utils.library_paths import library_dir

    return Path(library_dir()) / 'pc_saves'


def _archive_path(user_id: int, game_uuid: str, revision: int) -> Path:
    return pc_saves_root() / str(int(user_id)) / game_uuid / f'{int(revision)}.zip'


def _snapshots(user_id: int, game_uuid: str) -> list[PcSaveSnapshot]:
    return list(db.session.execute(
        select(PcSaveSnapshot)
        .where(PcSaveSnapshot.user_id == user_id, PcSaveSnapshot.game_uuid == game_uuid)
        .order_by(PcSaveSnapshot.revision.desc())
    ).scalars())


def head(user_id: int, game_uuid: str) -> PcSaveSnapshot | None:
    rows = _snapshots(user_id, game_uuid)
    return rows[0] if rows else None


def list_snapshots(user_id: int, game_uuid: str) -> dict:
    rows = _snapshots(user_id, game_uuid)
    return {
        'head': rows[0].to_dict() if rows else None,
        'revisions': [row.to_dict() for row in rows],
        'max_bytes': max_upload_bytes(),
    }


def validate_archive(data: bytes) -> int:
    """Number of files in a safe zip; raises SaveSyncError otherwise."""
    if not data:
        raise SaveSyncError('The save archive is empty')
    if len(data) > max_upload_bytes():
        raise SaveSyncError('The save archive is larger than this server accepts', 'payload_too_large')
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise SaveSyncError('The save archive is not a zip file') from None
    with archive:
        infos = archive.infolist()
        if len(infos) > MAX_ENTRIES:
            raise SaveSyncError('The save archive has too many files')
        files = 0
        for info in infos:
            name = info.filename.replace('\\', '/')
            parts = [part for part in name.split('/') if part]
            if name.startswith('/') or ':' in (parts[0] if parts else '') or '..' in parts:
                raise SaveSyncError('The save archive has an unsafe file name')
            if not info.is_dir():
                files += 1
    return files


def store_snapshot(
    user_id: int,
    game_uuid: str,
    data: bytes,
    *,
    parent_revision: int | None,
    device_name: str,
    force: bool = False,
) -> dict:
    """Keep ``data`` as the next revision, or raise a conflict.

    Two devices can upload at once. The revision row is flushed before the
    archive is written, so the unique (member, game, revision) index makes the
    second upload wait; it then starts over against the new head and gets the
    same answer it would have had arriving a moment later.
    """
    from sqlalchemy.exc import IntegrityError

    validate_archive(data)
    for _attempt in range(3):
        try:
            return _store_snapshot_once(
                user_id, game_uuid, data,
                parent_revision=parent_revision, device_name=device_name, force=force,
            )
        except IntegrityError:
            db.session.rollback()
    raise SaveSyncError('Another device is saving this game right now. Try again.', 'conflict')


def _store_snapshot_once(
    user_id: int,
    game_uuid: str,
    data: bytes,
    *,
    parent_revision: int | None,
    device_name: str,
    force: bool = False,
) -> dict:
    digest = hashlib.sha256(data).hexdigest()
    current = head(user_id, game_uuid)
    if current is not None and current.content_sha256 == digest:
        return {'snapshot': current.to_dict(), 'unchanged': True}
    if current is not None and parent_revision != current.revision and not force:
        raise SaveSyncError(
            'Another device saved this game since this one last synced',
            'conflict',
            detail={'head': current.to_dict()},
        )
    next_revision = (db.session.execute(
        select(func.max(PcSaveSnapshot.revision)).where(
            PcSaveSnapshot.user_id == user_id, PcSaveSnapshot.game_uuid == game_uuid,
        )
    ).scalar() or 0) + 1
    row = PcSaveSnapshot(
        user_id=user_id,
        game_uuid=game_uuid,
        revision=next_revision,
        parent_revision=parent_revision,
        device_name=' '.join(str(device_name or '').split())[:100] or 'A device',
        content_sha256=digest,
        size_bytes=len(data),
    )
    db.session.add(row)
    db.session.flush()  # claims the revision; a concurrent upload waits here
    path = _archive_path(user_id, game_uuid, next_revision)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f'{path.name}.{uuid.uuid4().hex}.part')
    try:
        tmp.write_bytes(data)
        os.replace(tmp, path)
    except OSError:
        tmp.unlink(missing_ok=True)
        db.session.rollback()
        raise
    db.session.commit()
    _prune(user_id, game_uuid)
    return {'snapshot': row.to_dict(), 'unchanged': False}


def _prune(user_id: int, game_uuid: str) -> None:
    rows = _snapshots(user_id, game_uuid)
    for row in rows[KEEP_REVISIONS:]:
        try:
            _archive_path(user_id, game_uuid, row.revision).unlink(missing_ok=True)
        except OSError:
            continue
        db.session.delete(row)
    db.session.commit()


def archive_file(user_id: int, game_uuid: str, revision: int) -> Path:
    row = db.session.execute(
        select(PcSaveSnapshot).where(
            PcSaveSnapshot.user_id == user_id,
            PcSaveSnapshot.game_uuid == game_uuid,
            PcSaveSnapshot.revision == revision,
        )
    ).scalars().first()
    path = _archive_path(user_id, game_uuid, revision)
    if row is None or not path.is_file():
        raise SaveSyncError('That save revision is not on the server', 'not_found')
    return path
