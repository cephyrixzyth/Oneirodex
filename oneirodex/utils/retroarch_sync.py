"""The server side of RetroArch's Cloud Sync (WebDAV).

RetroArch compares three lists of files: what the device holds, what it held
after its last sync, and ``manifest.server``, which a plain WebDAV server just
stores. Here the server writes that list itself from what it really has. Two
devices syncing at once cannot then overwrite each other's list, and a save
made in the browser shows up as a change the device should fetch.

A battery save (``saves/**/<rom name>.srm``) of a game in the library shares the
``cloud-sram`` slot that browser play and the handheld script use. When both
sides already had different saves nothing is overwritten: the device's copy is
kept beside the library's and the member chooses on the game page.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import re
import secrets
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from uuid import uuid4

from sqlalchemy import func, select

from oneirodex.models import Game, RetroarchFile, RetroarchFileVersion, User
from oneirodex.runtime_native.db_session import native_db as db

MANIFEST = 'manifest.server'
#: Thumbnails and system files (BIOS) can run to gigabytes and are not saves.
FOLDERS = ('saves', 'states', 'config')
KEEP_VERSIONS = 5
MAX_FILES = 5000
MAX_PATH = 512
_PASSWORD_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'  # no i, l, o, 0 or 1
_PASSWORD = re.compile(rf'[{_PASSWORD_ALPHABET}]{{20}}')


class SyncError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


# -- passwords a person can type on a gamepad --------------------------------

def create_device_password(user, name: str, preset: str = 'retroarch'):
    """A token as twenty typed characters. Returns ``(token row, password)``."""
    from oneirodex.models import ApiToken
    from oneirodex.utils.api_tokens import TOKEN_SCOPE_PRESETS, _hash_secret

    for _attempt in range(5):
        raw = ''.join(secrets.choice(_PASSWORD_ALPHABET) for _ in range(20))
        if not db.session.execute(select(ApiToken.id).filter_by(token_prefix=raw[:8])).first():
            break
    row = ApiToken(
        user_id=user.id, name=' '.join(str(name or '').split())[:100] or TOKEN_SCOPE_PRESETS[preset]['label'],
        token_prefix=raw[:8], token_hash=_hash_secret(raw[8:]),
        scopes=list(TOKEN_SCOPE_PRESETS[preset]['scopes']),
    )
    db.session.add(row)
    db.session.commit()
    return row, '-'.join(raw[i:i + 5] for i in range(0, 20, 5))


def member_for_password(password: str, scope: str = 'write:saves'):
    """``(user, token)`` for a device password or a pasted API token, else ``(None, None)``."""
    from oneirodex.utils.api_tokens import forbidden_scopes_for_role, verify_bearer_token

    raw = (password or '').strip()
    typed = raw.replace('-', '').replace(' ', '').lower()
    if _PASSWORD.fullmatch(typed):
        raw = f'gt_{typed[:8]}_{typed[8:]}'
    user, token = verify_bearer_token(raw)
    if user is None or not token.has_scope(scope):
        return None, None
    if scope in forbidden_scopes_for_role(getattr(user, 'role', None)):
        return None, None
    return user, token


# -- paths and storage -------------------------------------------------------

def max_file_bytes() -> int:
    try:
        megabytes = int(os.getenv('RETROARCH_SYNC_MAX_MB') or 64)
    except ValueError:
        megabytes = 64
    return max(1, min(megabytes, 1024)) * 1024 * 1024


def storage_root() -> Path:
    override = (os.getenv('RETROARCH_SYNC_DIR') or '').strip()
    if override:
        return Path(override)
    from oneirodex.utils.library_paths import library_dir

    return Path(library_dir()) / 'retroarch'


def blob_name(user_id: int, file_id: int, version: int) -> str:
    return f'{int(user_id)}/{int(file_id)}-{int(version)}.bin'


def clean_path(path: str) -> str:
    """The path as RetroArch lists it, or SyncError."""
    parts = path.split('/')
    if (len(path) > MAX_PATH or len(parts) < 2 or parts[0] not in FOLDERS
            or any(not part or part in ('.', '..') for part in parts)
            or any(ord(ch) < 32 or ch == '\\' for ch in path)):
        raise SyncError('Only the saves, states and config folders are synced here', 403)
    return path


def stored_bytes(user_id: int) -> int:
    """What this member's RetroArch files take, for the shared save quota."""
    return int(db.session.execute(
        select(func.coalesce(func.sum(RetroarchFileVersion.size_bytes), 0))
        .join(RetroarchFile, RetroarchFile.id == RetroarchFileVersion.file_id)
        .where(RetroarchFile.user_id == user_id)
    ).scalar_one())


def _lock_member(user_id: int) -> None:
    db.session.execute(select(User.id).where(User.id == user_id).with_for_update()).first()


def _row(user_id: int, path: str) -> RetroarchFile | None:
    return db.session.execute(
        select(RetroarchFile).filter_by(user_id=user_id, path=path)
    ).scalars().first()


def is_battery_save(path: str) -> bool:
    return path.startswith('saves/') and path.lower().endswith('.srm')


def content_name(path: str) -> str:
    """``states/Snes9x/Chrono Trigger (USA).state1`` -> ``Chrono Trigger (USA)``."""
    name = PurePosixPath(path).name
    return re.sub(r'\.(srm|sav|rtc|mcd|mcr|state\d*|state\.auto)(\.png)?$', '', name, flags=re.I)


def match_game(user, path: str) -> str | None:
    """The one game whose file has this name, or None. Two candidates are no answer."""
    from oneirodex.utils.library_acl import user_can_access_game

    if not path.startswith(('saves/', 'states/')):
        return None
    stem = content_name(path)
    if not stem:
        return None
    hits = set()
    for game in db.session.execute(
        select(Game).where(Game.full_disk_path.contains(stem, autoescape=True)).limit(200)
    ).scalars():
        name = re.split(r'[\\/]', (game.full_disk_path or '').rstrip('/\\'))[-1]
        if stem in (name, name.rpartition('.')[0]) and user_can_access_game(user, game):
            hits.add(game.uuid)
    return hits.pop() if len(hits) == 1 else None


# -- the battery save shared with browser play -------------------------------

def _library_save(user_id: int, game_uuid: str | None):
    from oneirodex.utils import emulator_saves as saves

    if not game_uuid:
        return None
    return next((row for row in saves.list_saves(user_id, game_uuid)
                 if row.slot_name == saves.CLOUD_SRAM_SLOT), None)


def _refresh_linked(row: RetroarchFile) -> None:
    """Bring a linked row's hash up to date with the game's battery save."""
    from oneirodex.utils.emulator_saves import read_save_bytes

    if row.link != 'linked':
        return
    save = _library_save(row.user_id, row.game_uuid)
    if save is None:
        row.md5, row.size_bytes, row.save_revision = '', 0, None
        return
    if row.save_revision == save.revision and row.md5:
        return
    data = read_save_bytes(save)
    row.md5, row.size_bytes = hashlib.md5(data, usedforsecurity=False).hexdigest(), len(data)
    row.save_revision, row.updated_at = save.revision, save.updated_at
    row.device_name = save.device_name


def _can_link(user_id: int, row: RetroarchFile, data: bytes) -> bool:
    from oneirodex.utils.emulator_saves import MAX_SAVE_BYTES

    if not row.game_uuid or not is_battery_save(row.path) or len(data) > MAX_SAVE_BYTES:
        return False
    # Two cores can each keep a save of one game. The first to arrive is shared.
    return db.session.execute(
        select(RetroarchFile.id).where(
            RetroarchFile.user_id == user_id, RetroarchFile.game_uuid == row.game_uuid,
            RetroarchFile.link == 'linked', RetroarchFile.path != row.path, RetroarchFile.md5 != '',
        ).limit(1)
    ).first() is None


def _store_library_save(row: RetroarchFile, data: bytes, device: str | None) -> None:
    from werkzeug.datastructures import FileStorage

    from oneirodex.utils import emulator_saves as saves

    save = saves.store_save(
        user_id=row.user_id, game_uuid=row.game_uuid, slot_name=saves.CLOUD_SRAM_SLOT,
        file_storage=FileStorage(stream=io.BytesIO(data), filename=PurePosixPath(row.path).name),
        device_name=device,
    )
    row.link, row.save_revision = 'linked', save.revision


# -- what RetroArch asks for -------------------------------------------------

def _require_enabled() -> None:
    from oneirodex.utils.emulator_saves import save_sync_enabled

    if not save_sync_enabled():
        raise SyncError('Save sync is off on this server', 403)


def manifest(user) -> bytes:
    _require_enabled()
    rows = list(db.session.execute(
        select(RetroarchFile).filter_by(user_id=user.id).order_by(RetroarchFile.path)
    ).scalars())
    for row in rows:
        try:
            _refresh_linked(row)
        except FileNotFoundError:
            continue  # keep the last known hash; the device reports the missing file
    db.session.commit()
    return json.dumps([{'path': row.path, 'hash': row.md5} for row in rows], indent=1).encode('utf-8')


def _read_version(row: RetroarchFile, version: int) -> bytes:
    path = storage_root() / blob_name(row.user_id, row.id, version)
    if not path.is_file():
        raise SyncError('File not found', 404)
    return path.read_bytes()


def file_bytes(row: RetroarchFile) -> bytes:
    from oneirodex.utils.emulator_saves import read_save_bytes

    if row.link != 'linked':
        return _read_version(row, row.version)
    save = _library_save(row.user_id, row.game_uuid)
    try:
        if save is not None:
            return read_save_bytes(save)
    except FileNotFoundError:
        pass
    raise SyncError('File not found', 404)


def read(user, path: str) -> bytes:
    _require_enabled()
    row = _row(user.id, clean_path(path))
    if row is None or not row.md5:
        raise SyncError('File not found', 404)
    return file_bytes(row)


def _store_version(row: RetroarchFile, data: bytes, device: str | None) -> list[Path]:
    """Write ``data`` as the next version. Returns blobs to drop once committed."""
    root = storage_root()
    row.version = (row.version or 0) + 1
    target = root / blob_name(row.user_id, row.id, row.version)
    target.parent.mkdir(parents=True, exist_ok=True)
    pending = target.with_name(f'{target.name}.{uuid4().hex}.part')
    try:
        with open(pending, 'wb') as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(pending, target)
    finally:
        pending.unlink(missing_ok=True)
    db.session.add(RetroarchFileVersion(
        file_id=row.id, version=row.version, size_bytes=len(data), device_name=device,
        md5=hashlib.md5(data, usedforsecurity=False).hexdigest(),
    ))
    db.session.flush()
    old = list(db.session.execute(
        select(RetroarchFileVersion).filter_by(file_id=row.id)
        .order_by(RetroarchFileVersion.version.desc()).offset(KEEP_VERSIONS)
    ).scalars())
    for item in old:
        db.session.delete(item)
    return [root / blob_name(row.user_id, row.id, item.version) for item in old]


def _check_quota(user_id: int, extra: int) -> None:
    from oneirodex.models import EmulatorSave, EmulatorSaveGeneration
    from oneirodex.utils.emulator_saves import DEFAULT_USER_SAVE_QUOTA_MB
    from oneirodex.utils.runtime_config import get_runtime_config

    try:
        quota = max(1, int((get_runtime_config() or {}).get('EMULATOR_SAVES_USER_QUOTA_MB', DEFAULT_USER_SAVE_QUOTA_MB)))
    except (TypeError, ValueError):
        quota = DEFAULT_USER_SAVE_QUOTA_MB
    used = stored_bytes(user_id) + int(db.session.execute(
        select(func.coalesce(func.sum(EmulatorSave.size_bytes), 0)).where(EmulatorSave.user_id == user_id)
    ).scalar_one()) + int(db.session.execute(
        select(func.coalesce(func.sum(EmulatorSaveGeneration.size_bytes), 0))
        .join(EmulatorSave, EmulatorSave.id == EmulatorSaveGeneration.save_id)
        .where(EmulatorSave.user_id == user_id)
    ).scalar_one())
    if used + extra > quota * 1024 * 1024:
        raise SyncError(f'Your save storage is full ({quota} MB)', 507)


def write(user, path: str, data: bytes, *, device: str | None = None) -> bool:
    """Keep an uploaded file. True when it is new to the server."""
    _require_enabled()
    path = clean_path(path)
    if len(data) > max_file_bytes():
        raise SyncError('This file is larger than the server accepts', 413)
    _lock_member(user.id)
    row = _row(user.id, path)
    created = row is None or not row.md5
    if row is None:
        count = db.session.execute(
            select(func.count()).select_from(RetroarchFile).where(RetroarchFile.user_id == user.id)
        ).scalar_one()
        if count >= MAX_FILES:
            raise SyncError(f'The limit is {MAX_FILES} files', 507)
        row = RetroarchFile(user_id=user.id, path=path, link='none', md5='', version=0)
        db.session.add(row)
    if row.game_uuid is None:
        row.game_uuid = match_game(user, path)
    db.session.flush()

    if data and row.link != 'apart' and _can_link(user.id, row, data):
        save = _library_save(user.id, row.game_uuid)
        same = False
        if save is not None and row.link != 'linked':
            from oneirodex.utils.emulator_saves import read_save_bytes

            try:
                same = read_save_bytes(save) == data
            except FileNotFoundError:
                save = None
        if save is None or row.link == 'linked' or same:
            if not same:
                try:
                    _store_library_save(row, data, device)
                except ValueError as exc:
                    raise SyncError(str(exc), 507) from None
            else:
                row.link, row.save_revision = 'linked', save.revision
            _finish(row, data, device)
            return created
        row.link = 'choose'
    elif row.link == 'linked':
        row.link = 'none'  # the game left the library, or the file outgrew the slot

    _check_quota(user.id, len(data))
    stale = _store_version(row, data, device)
    _finish(row, data, device)
    for blob in stale:
        blob.unlink(missing_ok=True)
    return created


def _finish(row: RetroarchFile, data: bytes, device: str | None) -> None:
    row.md5, row.size_bytes = hashlib.md5(data, usedforsecurity=False).hexdigest(), len(data)
    row.device_name, row.updated_at = device, datetime.now(timezone.utc)
    db.session.commit()


def delete(user, path: str) -> None:
    """A device deleted this file. Its versions stay, and so does the library's save."""
    _require_enabled()
    _lock_member(user.id)
    row = _row(user.id, clean_path(path))
    if row is None or not row.md5:
        raise SyncError('File not found', 404)
    row.md5, row.size_bytes, row.save_revision = '', 0, None
    if row.link in ('linked', 'choose'):
        row.link = 'none'
    row.updated_at = datetime.now(timezone.utc)
    db.session.commit()


# -- what the member decides -------------------------------------------------

def choose(user, file_id: int, keep: str) -> RetroarchFile:
    """Settle a battery save that differs between a device and the library."""
    _lock_member(user.id)
    row = db.session.execute(
        select(RetroarchFile).filter_by(id=file_id, user_id=user.id)
    ).scalars().first()
    if row is None or row.link != 'choose':
        raise SyncError('That choice was already made', 409)
    if keep == 'both':
        row.link = 'apart'
        db.session.commit()
        return row
    if keep not in ('device', 'library'):
        raise SyncError('keep must be device, library or both')
    if keep == 'device':
        data = _read_version(row, row.version)
        device = row.device_name
        try:
            _store_library_save(row, data, device)
        except ValueError as exc:
            raise SyncError(str(exc), 507) from None
        _finish(row, data, device)
    else:
        # The manifest now lists the library's hash, so the device fetches it.
        row.link, row.save_revision = 'linked', None
        _refresh_linked(row)
        db.session.commit()
    return row


def restore(user, file_id: int, version: int) -> RetroarchFile:
    """Make an earlier version current again; devices fetch it at their next sync."""
    _lock_member(user.id)
    row = db.session.execute(
        select(RetroarchFile).filter_by(id=file_id, user_id=user.id)
    ).scalars().first()
    kept = row and db.session.execute(
        select(RetroarchFileVersion).filter_by(file_id=row.id, version=version)
    ).scalars().first()
    if not kept or row.link == 'linked':
        raise SyncError('That version is no longer kept', 404)
    data, device = _read_version(row, version), kept.device_name
    _check_quota(user.id, len(data))
    stale = _store_version(row, data, device)
    _finish(row, data, device)
    for blob in stale:
        blob.unlink(missing_ok=True)
    return row


def status(user) -> dict:
    """For the account page: what is synced and what waits for a choice."""
    rows = list(db.session.execute(
        select(RetroarchFile).where(RetroarchFile.user_id == user.id, RetroarchFile.md5 != '')
        .order_by(RetroarchFile.updated_at.desc())
    ).scalars())
    names = dict(db.session.execute(
        select(Game.uuid, Game.name).where(Game.uuid.in_({row.game_uuid for row in rows if row.game_uuid}))
    ).all())
    return {
        'files': len(rows),
        'bytes': stored_bytes(user.id),
        'games': len(names),
        'last_sync': rows[0].updated_at.isoformat() if rows else None,
        'waiting': [
            {'game_uuid': row.game_uuid, 'game_name': names.get(row.game_uuid), 'path': row.path}
            for row in rows if row.link == 'choose' and row.game_uuid in names
        ],
    }
