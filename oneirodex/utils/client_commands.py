"""Queued companion commands from the web UI (install / update / uninstall / open_path).

Commands are rows in ``client_commands``. Every operation on one member's
queue runs under a transaction-scoped advisory lock for that member, so a
claim, a cancel and an enqueue never interleave.
"""

from __future__ import annotations

import json
import logging
import os
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal

from sqlalchemy import select, text

from oneirodex.utils.library_paths import library_dir

_VALID_ACTIONS = frozenset({
    'download',
    'install',
    'update',
    'uninstall',
    'apply_patch',
    'apply_mod_pack',
    'open_path',
})
# Companion actions that pull or mutate installs. Child accounts and anyone
# without write:download must not queue these; open_path stays ACL-only.
WRITE_DOWNLOAD_ACTIONS = frozenset({
    'download',
    'install',
    'update',
    'uninstall',
    'apply_patch',
    'apply_mod_pack',
})
_VALID_KINDS = frozenset({'base', 'update', 'extra'})
_IN_FLIGHT_TTL_SECONDS = 600
_OPEN_PATH_MAX_LEN = 4096


def rom_patch_apply_enabled() -> bool:
    """True when companion Flips apply is allowed (ENABLE_ROM_PATCH_APPLY)."""
    from oneirodex.utils.runtime_config import get_runtime_config

    config = get_runtime_config()
    if config is not None:
        raw = config.get('ENABLE_ROM_PATCH_APPLY', '')
    else:
        raw = os.getenv('ENABLE_ROM_PATCH_APPLY', 'true')
    return str(raw).lower() in ('1', 'true', 'yes', 'on')


def mod_tracking_enabled() -> bool:
    """True when companion mod pack apply is allowed (ENABLE_MOD_TRACKING)."""
    from oneirodex.utils.runtime_config import get_runtime_config

    config = get_runtime_config()
    if config is not None:
        raw = config.get('ENABLE_MOD_TRACKING', 'true')
    else:
        raw = os.getenv('ENABLE_MOD_TRACKING', 'true')
    return str(raw).lower() in ('1', 'true', 'yes', 'on')


def _library_root() -> str:
    from oneirodex.utils.runtime_config import get_runtime_config

    config = get_runtime_config()
    upload = config.get('UPLOAD_FOLDER') if config is not None else None
    if upload:
        return upload
    return library_dir(os.path.dirname(os.path.dirname(__file__)))


def _open_path_allowed_bases() -> list[str]:
    """Configured library / scan roots that may be revealed via open_path."""
    bases: list[str] = []
    app_config = None
    from types import SimpleNamespace

    from oneirodex.utils.runtime_config import get_runtime_config

    runtime_config = get_runtime_config()
    if runtime_config is not None:
        app_config = SimpleNamespace(config=runtime_config)
    if app_config is not None:
        from oneirodex.utils.security import get_allowed_base_directories

        for base in get_allowed_base_directories(app_config):
            if base and base not in bases:
                bases.append(base)
        # Include last successful scan roots (UnmatchedFolder paths live under these).
        try:
            from sqlalchemy import select

            from oneirodex.runtime_native.db_session import native_db as db
            from oneirodex.models import Library

            for folder in db.session.execute(
                select(Library.last_scan_folder).where(Library.last_scan_folder.isnot(None))
            ).scalars():
                cleaned = str(folder or '').strip()
                if cleaned and cleaned not in bases:
                    bases.append(cleaned)
        except Exception:
            pass
    return bases


def validate_open_path_target(path: str | None) -> str:
    """Require an absolute path under configured library roots. Raises ValueError."""
    cleaned = str(path or '').strip()
    if not cleaned:
        raise ValueError('path is required for open_path')
    if len(cleaned) > _OPEN_PATH_MAX_LEN:
        raise ValueError('path too long')
    if any(ch in cleaned for ch in ('\x00', '\n', '\r')):
        raise ValueError('path contains invalid characters')
    try:
        path_obj = Path(cleaned)
    except (OSError, ValueError, TypeError) as exc:
        raise ValueError('invalid path') from exc
    if not path_obj.is_absolute():
        raise ValueError('path must be absolute')

    bases = _open_path_allowed_bases()
    if not bases:
        raise ValueError('no library roots configured for open_path')

    from oneirodex.utils.security import is_safe_path

    try:
        ok, err = is_safe_path(cleaned, bases)
    except (ImportError, RuntimeError):
        # is_safe_path may log via Flask; fall back to relative_to checks.
        ok, err = False, 'Access denied - path outside allowed directories'
        try:
            resolved = path_obj.resolve(strict=False)
            for base in bases:
                if not base:
                    continue
                try:
                    resolved.relative_to(Path(base).resolve(strict=False))
                    ok, err = True, None
                    break
                except ValueError:
                    continue
        except (OSError, ValueError):
            ok, err = False, 'invalid path'

    if not ok:
        raise ValueError(err or 'path outside allowed library roots')
    return cleaned


def open_path_target_authorized(user, game, path: str | None, *, admin: bool = False) -> bool:
    """Bind member path reveals to an accessible game's recorded folder.

    Admins can use the additional paths shown by admin game details and the
    unmatched / scan-job tools. The enqueue validator still constrains every
    target to a configured library or scan root.
    """
    if admin:
        return True
    if not game or not getattr(user, 'is_authenticated', True):
        return False
    requested = str(path or '').strip()
    game_folder = str(getattr(game, 'full_disk_path', '') or '').strip()
    if not requested or not game_folder:
        return False
    try:
        requested_path = Path(requested)
        game_path = Path(game_folder)
        if not requested_path.is_absolute() or not game_path.is_absolute():
            return False
        requested_resolved = requested_path.resolve(strict=False)
        game_resolved = game_path.resolve(strict=False)
        requested_resolved.relative_to(game_resolved)
        return True
    except (OSError, RuntimeError, ValueError, TypeError):
        return False


def _legacy_store_path(user_id: int) -> str:
    return os.path.join(_library_root(), 'client_commands', f'user_{int(user_id)}.json')


def _parse_iso(value: Any) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()


def _import_legacy_queue(session, user_id: int) -> None:
    """Move a queue file written before the queue lived in the database.

    Runs under the member's queue lock. The file is renamed afterwards, so it
    is read once; a file that cannot be parsed is kept beside it for inspection.
    """
    from oneirodex.models import ClientCommand

    path = _legacy_store_path(user_id)
    if not os.path.isfile(path):
        return
    try:
        with open(path, 'r', encoding='utf-8') as fh:
            data = json.load(fh)
        commands = data['commands'] if isinstance(data, dict) else None
        if not isinstance(commands, list):
            raise ValueError('no command list')
    except OSError:
        return
    except (ValueError, KeyError):
        try:
            os.replace(path, f'{path}.unreadable')
        except OSError:
            return
        logging.getLogger(__name__).warning(
            'Companion command queue %s could not be read; kept as %s',
            os.path.basename(path), os.path.basename(path) + '.unreadable',
        )
        return
    known = set(session.execute(
        select(ClientCommand.id).where(ClientCommand.user_id == user_id)
    ).scalars())
    for row in commands:
        if not isinstance(row, dict) or row.get('action') not in _VALID_ACTIONS:
            continue
        command_id = str(row.get('id') or uuid.uuid4())[:36]
        if command_id in known:
            continue
        known.add(command_id)
        status = row.get('status') if row.get('status') in {'pending', 'in_flight', 'failed'} else 'pending'
        session.add(ClientCommand(
            id=command_id, user_id=user_id,
            game_uuid=str(row.get('game_uuid') or '')[:64], action=str(row['action']), status=status,
            kind=row.get('kind') or None, version_uuid=row.get('version_uuid') or None,
            path=row.get('path') or None,
            select_item=bool(row['select']) if row.get('select') is not None else None,
            target_device_id=row.get('target_device_id') or None,
            claimed_device_id=row.get('claimed_device_id') or None,
            lease_id=row.get('lease_id') or None,
            attempts=int(row.get('attempts') or 0),
            result=str(row['result'])[:64] if row.get('result') else None,
            created_at=_parse_iso(row.get('created_at')) or datetime.now(timezone.utc),
            claimed_at=_parse_iso(row.get('claimed_at')), retry_at=_parse_iso(row.get('retry_at')),
        ))
    session.flush()
    try:
        os.replace(path, f'{path}.imported')
    except OSError:
        logging.getLogger(__name__).warning(
            'Companion command queue %s was imported but could not be renamed',
            os.path.basename(path),
        )


@contextmanager
def _locked_queue(user_id: int) -> Iterator[tuple[Any, list[Any]]]:
    """Yield ``(session, rows)`` for one member's queue, oldest first.

    The advisory lock is released when the transaction ends: committed on a
    clean exit, rolled back when the block raises.
    """
    from oneirodex.models import ClientCommand
    from oneirodex.runtime_native.db_session import native_db

    session = native_db.session
    try:
        session.execute(
            text('SELECT pg_advisory_xact_lock(hashtext(:lock_key))'),
            {'lock_key': f'client_commands:{int(user_id)}'},
        )
        _import_legacy_queue(session, user_id)
        rows = list(session.execute(
            select(ClientCommand).where(ClientCommand.user_id == user_id).order_by(ClientCommand.seq)
        ).scalars())
        yield session, rows
        session.commit()
    except BaseException:
        session.rollback()
        raise


def _reclaim_stale(queue: list[Any], *, now: datetime) -> None:
    """Return commands whose claim was never finished to pending."""
    for row in queue:
        if row.status != 'in_flight':
            continue
        age = (now - row.claimed_at).total_seconds() if row.claimed_at else _IN_FLIGHT_TTL_SECONDS + 1
        if age > _IN_FLIGHT_TTL_SECONDS:
            row.status = 'pending'
            row.claimed_at = None


def _public_command(row: Any) -> dict[str, Any]:
    delivered = {
        'id': row.id,
        'game_uuid': row.game_uuid or '',
        'action': row.action,
        'created_at': _iso(row.created_at),
        'status': row.status or 'pending',
    }
    if row.lease_id:
        delivered['lease_id'] = row.lease_id
    if row.kind:
        delivered['kind'] = row.kind
    if row.version_uuid:
        delivered['version_uuid'] = row.version_uuid
    if row.path:
        delivered['path'] = row.path
    if row.select_item is not None:
        delivered['select'] = bool(row.select_item)
    return delivered


def _claimable(row: Any) -> bool:
    if row.action not in _VALID_ACTIONS or row.status != 'pending':
        return False
    if row.action == 'open_path':
        return bool(str(row.path or '').strip())
    return bool(str(row.game_uuid or '').strip())


def enqueue_client_command(
    user_id: int,
    game_uuid: str,
    action: str,
    *,
    kind: str | None = None,
    version_uuid: str | None = None,
    path: str | None = None,
    select: bool | None = None,
    target_device_id: str | None = None,
) -> dict[str, Any]:
    """Append a pending command for the companion to claim."""
    from oneirodex.models import ClientCommand

    cleaned_uuid = str(game_uuid or '').strip()
    cleaned_action = str(action or '').strip().lower()
    cleaned_kind = str(kind or '').strip().lower() or None
    cleaned_version = str(version_uuid or '').strip() or None
    if cleaned_action not in _VALID_ACTIONS:
        raise ValueError(f'action must be one of: {", ".join(sorted(_VALID_ACTIONS))}')

    cleaned_path: str | None = None
    cleaned_select: bool | None = None
    if cleaned_action == 'open_path':
        cleaned_path = validate_open_path_target(path)
        cleaned_select = True if select is None else bool(select)
        # game_uuid optional for unmatched folders / admin scanjobs.
    else:
        if not cleaned_uuid:
            raise ValueError('game_uuid is required')

    if cleaned_action == 'apply_patch':
        if not rom_patch_apply_enabled():
            raise ValueError(
                'ROM patch apply is disabled. Set ENABLE_ROM_PATCH_APPLY=true and configure Flips.'
            )
        if cleaned_kind != 'extra' or not cleaned_version:
            raise ValueError('apply_patch requires kind=extra and version_uuid')
    if cleaned_action == 'apply_mod_pack':
        if not mod_tracking_enabled():
            raise ValueError('Mod tracking is disabled. Set ENABLE_MOD_TRACKING=true.')
    if cleaned_kind is not None and cleaned_kind not in _VALID_KINDS:
        raise ValueError(f'kind must be one of: {", ".join(sorted(_VALID_KINDS))}')
    if cleaned_kind in {'update', 'extra'} and not cleaned_version:
        raise ValueError('version_uuid required for update/extra kind')
    if target_device_id and (not isinstance(target_device_id, str) or len(target_device_id) > 128):
        raise ValueError('Invalid target device')

    command = ClientCommand(
        id=str(uuid.uuid4()), user_id=user_id, game_uuid=cleaned_uuid, action=cleaned_action,
        status='pending', created_at=datetime.now(timezone.utc),
        target_device_id=target_device_id or None, kind=cleaned_kind, version_uuid=cleaned_version,
        path=cleaned_path, select_item=cleaned_select, attempts=0,
    )

    def _is_duplicate(row: Any) -> bool:
        # A pending command for the same game+action+version (or open_path target).
        if (row.target_device_id or None) != (target_device_id or None):
            return False
        if row.status != 'pending' or row.action != cleaned_action:
            return False
        if cleaned_action == 'open_path':
            return (row.path or None) == cleaned_path
        return row.game_uuid == cleaned_uuid and (row.version_uuid or None) == cleaned_version

    with _locked_queue(user_id) as (session, queue):
        kept = []
        for row in queue:
            if _is_duplicate(row):
                session.delete(row)
            else:
                kept.append(row)
        while len(kept) + 1 > 50:
            expired = next((row for row in kept if row.status == 'failed'), None)
            if expired is None:
                raise ValueError('Companion queue is full. Finish existing commands before adding more.')
            kept.remove(expired)
            session.delete(expired)
        session.add(command)

    queued = {
        'id': command.id,
        'game_uuid': cleaned_uuid,
        'action': cleaned_action,
        'status': 'pending',
        'created_at': _iso(command.created_at),
    }
    if target_device_id:
        queued['target_device_id'] = target_device_id
    if cleaned_kind:
        queued['kind'] = cleaned_kind
    if cleaned_version:
        queued['version_uuid'] = cleaned_version
    if cleaned_path is not None:
        queued['path'] = cleaned_path
    if cleaned_select is not None:
        queued['select'] = cleaned_select
    return queued


def claim_pending_commands(user_id: int, *, limit: int = 10, device_id: str | None = None,
                           renew_lease: str | None = None, legacy_device_id: str | None = None) -> list[dict[str, Any]]:
    """Mark up to ``limit`` pending commands in_flight and return them (durable until ack)."""
    claimed: list[dict[str, Any]] = []
    now = datetime.now(timezone.utc)
    with _locked_queue(user_id) as (_session, queue):
        _reclaim_stale(queue, now=now)
        if renew_lease:
            for row in queue:
                if (row.status == 'in_flight' and row.lease_id == renew_lease
                        and row.claimed_device_id == device_id):
                    row.claimed_at = now
            return []
        if device_id and any(row.status == 'in_flight' and row.claimed_device_id == device_id
                             for row in queue):
            return []
        for row in queue:
            if len(claimed) >= limit:
                break
            target = row.target_device_id
            if not _claimable(row) or (target and target != (device_id or legacy_device_id)):
                continue
            if row.retry_at and row.retry_at > now:
                continue
            row.status = 'in_flight'
            row.claimed_at = now
            if device_id:
                row.lease_id = str(uuid.uuid4())
                row.claimed_device_id = device_id
                row.target_device_id = device_id
            else:
                row.claimed_device_id = None
                row.lease_id = None
            claimed.append(_public_command(row))
    return claimed


def list_command_status(user_id: int, *, game_uuid: str | None = None) -> list[dict[str, Any]]:
    """Outstanding or failed work visible to its owner, omitting paths and lease secrets."""
    with _locked_queue(user_id) as (_session, queue):
        _reclaim_stale(queue, now=datetime.now(timezone.utc))
        listed = []
        for row in reversed(queue):
            if game_uuid is not None and row.game_uuid != game_uuid:
                continue
            entry = {
                'id': row.id, 'action': row.action, 'status': row.status,
                'target_device_id': row.target_device_id, 'retry_at': _iso(row.retry_at),
                'attempts': row.attempts, 'result': row.result,
            }
            if game_uuid is None:
                entry['game_uuid'] = row.game_uuid
            listed.append(entry)
    return listed


def command_status_for_game(user_id: int, game_uuid: str) -> list[dict[str, Any]]:
    return list_command_status(user_id, game_uuid=game_uuid)


def cancel_queued_command(user_id: int, command_id: str) -> Literal['cancelled', 'not_found', 'in_flight']:
    """Cancel work before a companion claims it, or dismiss a failed command, under the claim lock."""
    with _locked_queue(user_id) as (session, queue):
        _reclaim_stale(queue, now=datetime.now(timezone.utc))
        for row in queue:
            if row.id != command_id:
                continue
            if row.status == 'in_flight':
                return 'in_flight'
            if row.status not in {'pending', 'failed'}:
                break
            session.delete(row)
            return 'cancelled'
    return 'not_found'


def retry_failed_command(user_id: int, command_id: str) -> Literal['retried', 'not_found']:
    """Put a failed command back in the queue for the same device, with a fresh attempt count."""
    with _locked_queue(user_id) as (_session, queue):
        for row in queue:
            if row.id != command_id or row.status != 'failed':
                continue
            row.status = 'pending'
            row.attempts = 0
            row.retry_at = row.result = row.claimed_at = row.lease_id = row.claimed_device_id = None
            return 'retried'
    return 'not_found'


def ack_client_commands(user_id: int, command_ids: list[str]) -> int:
    """Remove successfully handled commands from the queue."""
    wanted = {str(cid).strip() for cid in command_ids if str(cid).strip()}
    if not wanted:
        return 0
    removed = 0
    with _locked_queue(user_id) as (session, queue):
        for row in queue:
            if row.id in wanted and not row.lease_id and row.status == 'in_flight':
                session.delete(row)
                removed += 1
    return removed


def nack_client_commands(user_id: int, command_ids: list[str]) -> int:
    """Return in-flight commands to pending so they can be retried."""
    wanted = {str(cid).strip() for cid in command_ids if str(cid).strip()}
    if not wanted:
        return 0
    released = 0
    with _locked_queue(user_id) as (_session, queue):
        for row in queue:
            if row.status == 'in_flight' and row.id in wanted and not row.lease_id:
                row.status = 'pending'
                row.claimed_at = None
                released += 1
    return released


def finish_leased_command(user_id: int, command_id: str, device_id: str, lease_id: str, result: str) -> int:
    """Complete only the matching generation of a device's lease."""
    with _locked_queue(user_id) as (session, queue):
        for row in queue:
            if (row.status != 'in_flight' or row.id != command_id
                    or row.lease_id != lease_id or row.claimed_device_id != device_id):
                continue
            if result == 'ok':
                session.delete(row)
                return 1
            row.lease_id = row.claimed_at = row.claimed_device_id = None
            row.attempts = int(row.attempts or 0) + 1
            if result == 'busy' and row.attempts < 8:
                row.status = 'pending'
                delay = min(600, 15 * 2 ** row.attempts)
                row.retry_at = datetime.now(timezone.utc) + timedelta(seconds=delay)
            else:
                row.status = 'failed'
                row.result = str(result)[:64]
            return 1
    return 0
