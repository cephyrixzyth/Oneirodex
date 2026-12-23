"""Companion client lifecycle registry synced to the server for web UI."""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from typing import Any

from oneirodex.utils.json_file_store import locked, write_json_atomic
from oneirodex.utils.library_paths import library_dir

_VALID_STATES = frozenset({'not_downloaded', 'downloaded', 'installed', 'update_available'})


def _library_root() -> str:
    from oneirodex.utils.runtime_config import get_runtime_config

    config = get_runtime_config()
    upload = config.get('UPLOAD_FOLDER') if config is not None else None
    if upload:
        return upload
    return library_dir(os.path.dirname(os.path.dirname(__file__)))


def _store_path(user_id: int) -> str:
    folder = os.path.join(_library_root(), 'client_lifecycle')
    os.makedirs(folder, exist_ok=True)
    return os.path.join(folder, f'user_{int(user_id)}.json')


_MAX_DEVICES = 32
_MAX_DEVICE_ID_LENGTH = 64  # client_devices.device_id
# Which state wins when two devices disagree about the same game.
_STATE_RANK = {'not_downloaded': 0, 'downloaded': 1, 'installed': 2, 'update_available': 3}
_INSTALLED_STATES = frozenset({'installed', 'update_available'})


def _clean_records(records: Any) -> dict[str, str]:
    out: dict[str, str] = {}
    if not isinstance(records, list):
        return out
    for row in records:
        if not isinstance(row, dict):
            continue
        uuid = str(row.get('game_uuid') or '').strip()
        state = str(row.get('state') or '').strip()
        if uuid and state in _VALID_STATES:
            out[uuid] = state
    return out


def _as_rows(mapping: dict[str, str]) -> list[dict[str, str]]:
    return [{'game_uuid': uuid, 'state': state} for uuid, state in sorted(mapping.items())]


def clean_device_id(device_id: Any) -> str | None:
    """A companion's device ID, or None when absent. Raises on a malformed one."""
    if device_id is None:
        return None
    if not isinstance(device_id, str):
        raise ValueError('Invalid device_id')  # noqa: TRY004 -- routes answer ValueError with 400
    cleaned = device_id.strip()
    if not cleaned:
        return None
    if len(cleaned) > _MAX_DEVICE_ID_LENGTH or any(ord(ch) < 32 for ch in cleaned):
        raise ValueError('Invalid device_id')
    return cleaned


def _read_store(path: str) -> tuple[dict[str, str], dict[str, dict[str, Any]]]:
    """Return (last-seen map, {device_id: {'updated_at', 'states'}}).

    The top-level ``records`` list is the store's original per-member map. It
    stays as the "last seen" state for games no device has reported yet, so
    installs recorded before devices were tracked keep showing.
    """
    if not os.path.isfile(path):
        return {}, {}
    try:
        with open(path, 'r', encoding='utf-8') as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return {}, {}
    if not isinstance(data, dict):
        return {}, {}
    legacy = _clean_records(data.get('records'))
    devices: dict[str, dict[str, Any]] = {}
    raw_devices = data.get('devices')
    if isinstance(raw_devices, dict):
        for device_id, entry in raw_devices.items():
            if not isinstance(entry, dict) or not isinstance(device_id, str):
                continue
            devices[device_id] = {
                'updated_at': str(entry.get('updated_at') or ''),
                'states': _clean_records(entry.get('records')),
            }
    return legacy, devices


def _write_store(path: str, legacy: dict[str, str], devices: dict[str, dict[str, Any]]) -> None:
    payload: dict[str, Any] = {'records': _as_rows(legacy)}
    if devices:
        payload['devices'] = {
            device_id: {'updated_at': entry['updated_at'], 'records': _as_rows(entry['states'])}
            for device_id, entry in sorted(devices.items())
        }
    write_json_atomic(path, payload)


def _merged(legacy: dict[str, str], devices: dict[str, dict[str, Any]]) -> dict[str, str]:
    merged = dict(legacy)
    for entry in devices.values():
        for uuid, state in entry['states'].items():
            current = merged.get(uuid)
            if current is None or _STATE_RANK[state] > _STATE_RANK[current]:
                merged[uuid] = state
    return merged


def _read_lifecycle_map(path: str) -> dict[str, str]:
    legacy, devices = _read_store(path)
    return _merged(legacy, devices)


def load_lifecycle_map(user_id: int | None) -> dict[str, str]:
    """Return {game_uuid: state} for the member across all their devices.

    Where devices disagree the most advanced state wins, so a game installed on
    any one PC shows as installed.
    """
    if user_id is None:
        return {}
    return _read_lifecycle_map(_store_path(user_id))


def load_device_lifecycle_map(user_id: int, device_id: str) -> dict[str, str]:
    """Return one device's own states, or the last-seen map for a device not yet seen.

    A companion pulls this on start, so it never adopts another PC's installs.
    """
    legacy, devices = _read_store(_store_path(user_id))
    entry = devices.get(device_id)
    if entry is None:
        return legacy
    return dict(entry['states'])


def installed_device_ids(user_id: int | None, game_uuid: str) -> list[str]:
    """Device IDs that report this game installed, most recently updated first."""
    if user_id is None:
        return []
    _, devices = _read_store(_store_path(user_id))
    hits = [
        (entry['updated_at'], device_id)
        for device_id, entry in devices.items()
        if entry['states'].get(game_uuid) in _INSTALLED_STATES
    ]
    return [device_id for _, device_id in sorted(hits, reverse=True)]


def save_lifecycle_records(
    user_id: int,
    records: list[dict[str, Any]],
    *,
    replace: bool = False,
    device_id: str | None = None,
) -> dict[str, str]:
    """Upsert companion lifecycle rows (default) or replace the whole map.

    Partial companion snapshots must not wipe other games' states; pass
    ``replace=True`` only for an intentional full reset. With ``device_id`` the
    rows belong to that device only, and the returned map is that device's.
    Without it (older companions) the rows update the shared last-seen map.
    """
    incoming = _clean_records(records or [])
    path = _store_path(user_id)
    with locked(path):
        legacy, devices = _read_store(path)
        if device_id is None:
            mapping = {} if replace else legacy
            mapping.update(incoming)
            _write_store(path, mapping, devices)
            return _merged(mapping, devices)
        entry = devices.get(device_id) or {'updated_at': '', 'states': {}}
        states = {} if replace else dict(entry['states'])
        states.update(incoming)
        # A device's own report supersedes the last-seen guess for those games.
        for uuid in incoming:
            legacy.pop(uuid, None)
        devices[device_id] = {
            'updated_at': datetime.now(timezone.utc).isoformat(),
            'states': states,
        }
        while len(devices) > _MAX_DEVICES:
            oldest = min(devices, key=lambda key: devices[key]['updated_at'])
            del devices[oldest]
        _write_store(path, legacy, devices)
        return states


def installed_game_uuids(user_id: int | None) -> set[str]:
    return {
        uuid
        for uuid, state in load_lifecycle_map(user_id).items()
        if state in _INSTALLED_STATES
    }
