"""Opt-in emulator save-state storage (per user / game)."""

from __future__ import annotations

import os
import tempfile
import stat
from pathlib import Path
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from oneirodex.utils.runtime_config import get_runtime_config
from sqlalchemy import func, select
from werkzeug.utils import secure_filename

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.models import EmulatorSave, EmulatorSaveGeneration, GlobalSettings, User
from oneirodex.utils.save_crypto import context_for_row, maybe_decrypt, maybe_encrypt, save_context
from oneirodex.utils.library_paths import library_dir

MAX_SAVE_BYTES = 2 * 1024 * 1024  # 2 MiB
MAX_SLOTS_PER_GAME = 10
#: Earlier versions of a slot kept for rollback; older ones go when a write passes this.
MAX_GENERATIONS_PER_SLOT = 20
DEFAULT_USER_SAVE_QUOTA_MB = 1024
DEFAULT_SAVE_AUDIT_ENTRY_LIMIT = 100_000


def _fsync_directory(directory: str | os.PathLike[str]) -> bool:
    """Persist a directory entry update where the platform supports it."""
    if os.name == 'nt' or not hasattr(os, 'O_DIRECTORY'):
        return False
    descriptor = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)
    return True


def audit_save_storage(
    session,
    root: str | os.PathLike[str],
    *,
    entry_limit: int = DEFAULT_SAVE_AUDIT_ENTRY_LIMIT,
) -> dict:
    """Return a path-free, report-only inventory of managed save files."""
    resolved_root = Path(root).resolve()
    report = {
        'root_available': resolved_root.is_dir(),
        'complete': False,
        'entry_limit': max(1, int(entry_limit)),
        'entries_scanned': 0,
        'regular_files': 0,
        'referenced_files': 0,
        'missing_references': 0,
        'outside_root_references': 0,
        'unreferenced_files': 0,
        'symlinks_skipped': 0,
        'scan_limit_reached': False,
        'mutated_files': False,
    }
    if not report['root_available']:
        return report

    referenced: set[str] = set()
    paths = session.execute(select(EmulatorSave.storage_path)).scalars().all()
    paths += session.execute(select(EmulatorSaveGeneration.storage_path)).scalars().all()
    for stored_path in paths:
        if not stored_path:
            continue
        candidate = Path(os.path.abspath(stored_path))
        try:
            candidate.relative_to(resolved_root)
        except ValueError:
            report['outside_root_references'] += 1
            continue
        normalized = os.path.normcase(str(candidate))
        referenced.add(normalized)
        if not candidate.is_file():
            report['missing_references'] += 1

    report['referenced_files'] = len(referenced)
    limit = report['entry_limit']
    pending_dirs = [resolved_root]
    while pending_dirs:
        directory = pending_dirs.pop()
        try:
            with os.scandir(directory) as entries:
                for entry in entries:
                    report['entries_scanned'] += 1
                    if report['entries_scanned'] > limit:
                        report['scan_limit_reached'] = True
                        return report
                    try:
                        if entry.is_symlink():
                            report['symlinks_skipped'] += 1
                        elif entry.is_dir(follow_symlinks=False):
                            pending_dirs.append(Path(entry.path))
                        elif stat.S_ISREG(entry.stat(follow_symlinks=False).st_mode):
                            report['regular_files'] += 1
                            if os.path.normcase(os.path.abspath(entry.path)) not in referenced:
                                report['unreferenced_files'] += 1
                    except OSError:
                        report['complete'] = False
                        return report
        except OSError:
            report['complete'] = False
            return report
    report['complete'] = True
    return report


class SaveQuotaExceeded(ValueError):
    """An upload would exceed the member's aggregate save-storage quota."""

    code = 'payload_too_large'


class SaveRevisionConflict(ValueError):
    """The slot changed since the caller last read it."""

    code = 'conflict'

    def __init__(self, current_revision: int):
        self.current_revision = int(current_revision)
        super().__init__('A newer save exists for this slot')


def save_quota_would_be_exceeded(
    total_bytes: int,
    replacement_bytes: int,
    upload_bytes: int,
    quota_bytes: int,
) -> bool:
    """Check a write against the member total, excluding the replaced slot."""
    return (
        max(0, int(total_bytes))
        - max(0, int(replacement_bytes))
        + max(0, int(upload_bytes))
        > max(0, int(quota_bytes))
    )

# Slot vocabulary the WebRetro shell writes. `auto` is the state taken when
# the member leaves the room (Back / Power / tab hidden); `cloud-state` is the
# explicit "Sync now"; `qs-<name>` are the member's named quick saves; and
# `cloud-sram` is battery SRAM, which is a save *file* and never a state.
AUTO_STATE_SLOT = 'auto'
CLOUD_STATE_SLOT = 'cloud-state'
CLOUD_SRAM_SLOT = 'cloud-sram'
QUICK_SAVE_PREFIX = 'qs-'
# A state only opens in the player that made it, so the other two browser
# players keep "where you left off" in slots of their own (gzip-compressed).
ENGINE_STATE_SLOTS = {'auto-emulatorjs': 'emulatorjs', 'auto-nostalgist': 'nostalgist'}
# An automatic save replaces the one from a few minutes before it without
# keeping that as an earlier version; a longer gap means another play session.
CHECKPOINT_WINDOW = timedelta(minutes=30)
PICTURE_WIDTH = 320
MAX_PICTURE_BYTES = 48 * 1024
# Saves of a playthrough that is not the active one (utils/save_playthroughs.py).
# They are kept out of every list and out of the slot limit.
PARKED_PREFIX = 'pt-'
# The legacy Wave 7 placeholder slot name, still readable.
LEGACY_STATE_SLOTS = ('cloud1',)


def is_state_slot(row: EmulatorSave) -> bool:
    """A slot that holds a libretro state (resumable), not SRAM."""
    slot = str(row.slot_name or '')
    if slot == CLOUD_SRAM_SLOT:
        return False
    if slot in (AUTO_STATE_SLOT, CLOUD_STATE_SLOT, *ENGINE_STATE_SLOTS) or slot in LEGACY_STATE_SLOTS:
        return True
    if slot.startswith(QUICK_SAVE_PREFIX):
        return True
    return str(row.filename or '').lower().endswith('.state')


def state_engine(slot_name) -> str:
    """The browser player that can open the state in this slot."""
    return ENGINE_STATE_SLOTS.get(str(slot_name or ''), 'webretro')


def small_picture(raw: bytes | None) -> bytes | None:
    """A small WebP of the game's screen, or None when the bytes are no picture."""
    if not raw or len(raw) > MAX_PICTURE_BYTES:
        return None
    from io import BytesIO

    from PIL import Image

    try:
        with Image.open(BytesIO(raw), formats=('PNG', 'JPEG', 'WEBP')) as picture:
            small = picture.convert('RGB')
            small.thumbnail((PICTURE_WIDTH, PICTURE_WIDTH))
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        return None
    out = BytesIO()
    small.save(out, 'WEBP', quality=75)
    return out.getvalue()


def picture_of(user_id: int, game_uuid: str, slot_name: str) -> bytes | None:
    return db.session.execute(select(EmulatorSave.picture).filter_by(
        user_id=user_id, game_uuid=game_uuid, slot_name=slot_name)).scalar()


def resume_summary(row: EmulatorSave) -> dict:
    """The part of a state row a tile needs to say "Resume"."""
    return {
        'slot_name': row.slot_name,
        'updated_at': row.updated_at.isoformat() if row.updated_at else None,
        'has_picture': bool(row.has_picture),
    }


def latest_states_by_engine(user_id: int, game_uuids) -> dict[str, dict[str, dict]]:
    """Newest resumable state per game and browser player for one member, one query.

    Used by the browse payload so a tile can read "Resume" instead of "Play"
    without a request per tile. Games with only SRAM (or nothing) are absent.
    """
    uuids = [str(u) for u in (game_uuids or []) if u]
    if not user_id or not uuids:
        return {}
    rows = db.session.execute(
        select(EmulatorSave)
        .where(EmulatorSave.user_id == user_id, EmulatorSave.game_uuid.in_(uuids),
               ~EmulatorSave.slot_name.startswith(PARKED_PREFIX, autoescape=True))
        .order_by(EmulatorSave.updated_at.desc()),
    ).scalars().all()
    latest: dict[str, dict[str, dict]] = {}
    for row in rows:
        engines = latest.setdefault(row.game_uuid, {})
        engine = state_engine(row.slot_name)
        if engine not in engines and is_state_slot(row):
            engines[engine] = resume_summary(row)
    return latest


def latest_state_by_game(user_id: int, game_uuids) -> dict[str, dict]:
    """The same for the default player alone."""
    return {uuid: engines['webretro']
            for uuid, engines in latest_states_by_engine(user_id, game_uuids).items() if 'webretro' in engines}


def save_sync_enabled() -> bool:
    settings = db.session.execute(
        select(GlobalSettings).order_by(GlobalSettings.id).limit(1),
    ).scalars().first()
    if settings is not None and getattr(settings, 'enable_emulator_save_sync', None) is not None:
        return bool(settings.enable_emulator_save_sync)
    return str(get_runtime_config().get('ENABLE_EMULATOR_SAVE_SYNC', 'true')).lower() in (
        '1', 'true', 'yes', 'on',
    )


def _saves_root() -> str:
    root = get_runtime_config().get('EMULATOR_SAVES_PATH')
    if root:
        return root
    return os.path.join(library_dir(), 'saves')


def list_saves(user_id: int, game_uuid: str) -> list[EmulatorSave]:
    """This member's saves of a game, without the parked ones of other playthroughs."""
    return [row for row in all_saves(user_id, game_uuid)
            if not row.slot_name.startswith(PARKED_PREFIX)]


def all_saves(user_id: int, game_uuid: str) -> list[EmulatorSave]:
    return list(
        db.session.execute(
            select(EmulatorSave)
            .filter_by(user_id=user_id, game_uuid=game_uuid)
            .order_by(EmulatorSave.updated_at.desc(), EmulatorSave.slot_name.asc()),
        ).scalars().all(),
    )


def read_save_bytes(row: EmulatorSave) -> bytes:
    if not row.storage_path or not os.path.isfile(row.storage_path):
        raise FileNotFoundError('Save file missing on disk')
    with open(row.storage_path, 'rb') as handle:
        payload = handle.read()
    return maybe_decrypt(payload, context=context_for_row(row))


def save_history(user_id, game_uuid, slot, before=None):
    query = select(EmulatorSaveGeneration).join(EmulatorSave).where(
        EmulatorSave.user_id == user_id, EmulatorSave.game_uuid == game_uuid,
        EmulatorSave.slot_name == slot,
    )
    if before is not None:
        query = query.where(EmulatorSaveGeneration.id < before)
    items = list(db.session.execute(query.order_by(EmulatorSaveGeneration.id.desc()).limit(26)).scalars())
    rows = [{
        'id': item.id, 'filename': item.filename, 'size_bytes': item.size_bytes,
        'retained_at': item.created_at.isoformat() if item.created_at else None,
        'saved_at': item.saved_at.isoformat() if item.saved_at else None,
        'device_name': item.device_name,
    } for item in items[:25]]
    return {'generations': rows, 'next_before': rows[-1]['id'] if len(items) > 25 else None}


def restore_save_generation(user_id, game_uuid, slot, generation_id, expected_revision):
    import io
    from werkzeug.datastructures import FileStorage

    db.session.execute(select(User.id).where(User.id == user_id).with_for_update()).first()
    pair = db.session.execute(select(EmulatorSaveGeneration, EmulatorSave).join(EmulatorSave).where(
        EmulatorSaveGeneration.id == generation_id, EmulatorSave.user_id == user_id,
        EmulatorSave.game_uuid == game_uuid, EmulatorSave.slot_name == slot,
    )).first()
    if not pair:
        raise FileNotFoundError('Save generation not found')
    generation, owner = pair
    if expected_revision != owner.revision:
        raise SaveRevisionConflict(owner.revision)
    with open(generation.storage_path, 'rb') as handle:
        raw = maybe_decrypt(handle.read(), context=context_for_row(generation, owner=owner))
    return store_save(user_id=user_id, game_uuid=game_uuid, slot_name=slot,
                      file_storage=FileStorage(stream=io.BytesIO(raw), filename=generation.filename),
                      expected_revision=expected_revision, device_name=generation.device_name)


def require_room(user_id: int, incoming: int, *, freed: int = 0) -> None:
    """Raise SaveQuotaExceeded when ``incoming`` more bytes would pass the member's quota."""
    from oneirodex.utils.retroarch_sync import stored_bytes

    config = get_runtime_config() or {}
    try:
        quota_mb = max(1, int(config.get('EMULATOR_SAVES_USER_QUOTA_MB', DEFAULT_USER_SAVE_QUOTA_MB)))
    except (TypeError, ValueError):
        quota_mb = DEFAULT_USER_SAVE_QUOTA_MB
    total_bytes = db.session.execute(
        select(func.coalesce(func.sum(EmulatorSave.size_bytes), 0))
        .where(EmulatorSave.user_id == user_id),
    ).scalar_one()
    history_bytes = db.session.execute(
        select(func.coalesce(func.sum(EmulatorSaveGeneration.size_bytes), 0))
        .join(EmulatorSave, EmulatorSave.id == EmulatorSaveGeneration.save_id)
        .where(EmulatorSave.user_id == user_id),
    ).scalar_one()
    stored = (total_bytes or 0) + (history_bytes or 0) + stored_bytes(user_id) - freed
    if save_quota_would_be_exceeded(stored, 0, incoming, quota_mb * 1024 * 1024):
        raise SaveQuotaExceeded(f'Member save-storage quota exceeded ({quota_mb} MiB total)')


def store_save(
    *,
    user_id: int,
    game_uuid: str,
    slot_name: str,
    file_storage,
    expected_revision: int | None = None,
    device_name: str | None = None,
    picture: bytes | None = None,
    checkpoint: bool = False,
) -> EmulatorSave:
    if not save_sync_enabled():
        raise RuntimeError('Emulator save sync is disabled')

    # Serialize this member's uploads so concurrent requests cannot both pass
    # the aggregate quota check. The lock is held until the save row commits.
    db.session.execute(
        select(User.id).where(User.id == user_id).with_for_update(),
    ).first()

    slot = (slot_name or 'slot1').strip() or 'slot1'
    if len(slot) > 64:
        raise ValueError('Save slot name exceeds 64 characters')
    device = ' '.join(str(device_name or '').split())[:100] or None
    existing = all_saves(user_id, game_uuid)
    current = next((row for row in existing if row.slot_name == slot), None)
    current_revision = int(current.revision or 1) if current else 0
    if expected_revision is not None and int(expected_revision) != current_revision:
        raise SaveRevisionConflict(current_revision)
    shown = [row for row in existing if not row.slot_name.startswith(PARKED_PREFIX)]
    if current is None and not slot.startswith(PARKED_PREFIX) and len(shown) >= MAX_SLOTS_PER_GAME:
        raise ValueError(f'Maximum of {MAX_SLOTS_PER_GAME} save slots per game')

    raw = file_storage.read(MAX_SAVE_BYTES + 1)
    if not raw:
        raise ValueError('Save file was empty')
    if len(raw) > MAX_SAVE_BYTES:
        raise ValueError(f'Save exceeds {MAX_SAVE_BYTES} byte limit')

    # Replaced bytes are retained as a generation, so replacement does not
    # free quota. History is capped per slot: the generations this write pushes
    # past the cap are dropped with it and stop counting.
    expired = []
    replaced = None
    if current is not None and checkpoint and _just_saved(current, device):
        replaced = current.storage_path
        freed = int(current.size_bytes or 0)
    elif current is not None:
        expired = list(db.session.execute(
            select(EmulatorSaveGeneration)
            .where(EmulatorSaveGeneration.save_id == current.id)
            .order_by(EmulatorSaveGeneration.id.desc())
            .offset(MAX_GENERATIONS_PER_SLOT - 1),
        ).scalars())
        freed = sum(int(item.size_bytes or 0) for item in expired)
    else:
        freed = 0
    require_room(user_id, len(raw), freed=freed)

    original = secure_filename(getattr(file_storage, 'filename', None) or 'save.state')
    if not original:
        original = 'save.state'

    dest_dir = os.path.join(_saves_root(), str(user_id), game_uuid)
    os.makedirs(dest_dir, exist_ok=True)
    # Opaque unique names avoid collisions between distinct display slots that
    # sanitize to the same filesystem name, and ensure writes never truncate a
    # previously committed generation.
    generation_id = uuid4().hex
    dest_name = f'{generation_id}.save'
    dest_path = os.path.join(dest_dir, dest_name)
    payload, encrypted = maybe_encrypt(
        raw,
        context=save_context(user_id, game_uuid, slot, generation_id),
    )
    fd, temp_path = tempfile.mkstemp(prefix='.pending-', dir=dest_dir)
    try:
        with os.fdopen(fd, 'wb') as handle:
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_path, dest_path)
        _fsync_directory(dest_dir)
    except Exception:
        try:
            os.remove(temp_path)
        except OSError:
            pass
        raise

    if current is None:
        current = EmulatorSave(
            user_id=user_id,
            game_uuid=game_uuid,
            slot_name=slot,
            filename=original,
            size_bytes=len(raw),
            storage_path=dest_path,
            encrypted=encrypted,
            device_name=device,
            revision=1,
        )
        db.session.add(current)
    else:
        if replaced is None:
            db.session.add(EmulatorSaveGeneration(
                save_id=current.id,
                filename=current.filename,
                size_bytes=current.size_bytes,
                storage_path=current.storage_path,
                encrypted=current.encrypted,
                device_name=current.device_name,
                saved_at=current.updated_at,
            ))
        for item in expired:
            db.session.delete(item)
        current.filename = original
        current.size_bytes = len(raw)
        current.storage_path = dest_path
        current.encrypted = encrypted
        current.device_name = device
        current.updated_at = datetime.now(timezone.utc)
        current.revision = current_revision + 1
    current.picture = small_picture(picture)
    try:
        db.session.commit()
    except Exception:
        db.session.rollback()
        # The commit result can be ambiguous if the connection fails after the
        # server commits. Preserve the unique unreferenced blob for a later,
        # reference-aware recovery/cleanup pass; never risk deleting a live row.
        raise
    _remove_unreferenced_blobs({replaced, *(item.storage_path for item in expired)})
    db.session.refresh(current, ['has_picture'])
    return current


def _just_saved(row: EmulatorSave, device: str | None) -> bool:
    saved = row.updated_at
    if saved is None or row.device_name != device:
        return False
    if saved.tzinfo is None:
        saved = saved.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc) - saved < CHECKPOINT_WINDOW


def _remove_unreferenced_blobs(paths) -> None:
    """Delete save bytes whose rows are gone, unless another row still points there."""
    for path in paths:
        if path and not db.session.execute(
            select(EmulatorSave.id).where(EmulatorSave.storage_path == path).limit(1),
        ).first() and not db.session.execute(
            select(EmulatorSaveGeneration.id).where(
                EmulatorSaveGeneration.storage_path == path,
            ).limit(1),
        ).first():
            try:
                os.remove(path)
            except OSError:
                pass


def delete_save(user_id: int, game_uuid: str, slot_name: str, *, expected_revision: int | None = None) -> bool:
    # Serialize deletion with writes so quota accounting and shared legacy-path
    # reference checks cannot race a replacement.
    db.session.execute(
        select(User.id).where(User.id == user_id).with_for_update(),
    ).first()
    row = db.session.execute(
        select(EmulatorSave).filter_by(
            user_id=user_id,
            game_uuid=game_uuid,
            slot_name=slot_name,
        ),
    ).scalars().first()
    if not row:
        return False
    if expected_revision is not None and row.revision != expected_revision:
        raise SaveRevisionConflict(row.revision)
    paths = [row.storage_path]
    histories = list(db.session.execute(
        select(EmulatorSaveGeneration).filter_by(save_id=row.id),
    ).scalars().all())
    paths.extend(item.storage_path for item in histories)
    for item in histories:
        db.session.delete(item)
    db.session.delete(row)
    db.session.commit()
    # Delete bytes only after metadata commits, and only when no legacy/shared
    # slot path still references them.
    _remove_unreferenced_blobs(set(paths))
    return True


