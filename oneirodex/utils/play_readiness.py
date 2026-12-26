"""Describe what the server can establish about the browser launch route."""
from __future__ import annotations

NEXT_ACTIONS = {
    'missing_game_file': 'Ask a librarian to attach the game file.',
    'unsupported_archive': 'Ask a librarian for a supported archive or extracted game.',
    'no_browser_core': 'Check the installed cores in Admin → Play → Emulators.',
    'catalog_only': 'Use a compatible companion or external player.',
    'missing_firmware': 'Ask an administrator to install the required firmware.',
    'unknown_platform': 'Check the library platform and available play methods.',
}


def browser_readiness(fields):
    if fields.get('firmware_missing'):
        reason = 'missing_firmware'
    elif fields.get('can_play_in_browser') and fields.get('play_url'):
        reason = 'ready'
    else:
        reason = fields.get('play_blocker') or 'unknown_platform'
    return {'device': 'browser', 'available': reason == 'ready', 'reason': reason,
            'next_action': NEXT_ACTIONS.get(reason, 'Open the game.' if reason == 'ready' else 'Check the game setup.'),
            'core': fields.get('emulator_core') or None}


# -- per-device routes beyond the browser (Dec 12 follow-up) -------------------

ROUTE_ACTIONS = {
    'ready': 'Ready.',
    'no_files': 'Ask a librarian to attach the game file.',
    'files_missing': 'The game file has gone from the server; ask a librarian to rescan.',
    'no_companion': 'Install the desktop companion and pair it from Account → Devices.',
    'companion_offline': 'Open the companion on your PC so it reconnects.',
    'remote_disabled': 'Remote play is not turned on for this server.',
    'remote_not_configured': 'Ask an administrator to set up the remote-play host.',
}


def _route(device, reason, **extra):
    return {
        'device': device,
        'available': reason == 'ready',
        'reason': reason,
        'next_action': ROUTE_ACTIONS.get(reason, 'Check the game setup.'),
        **extra,
    }


def _files_reason(game) -> str:
    import os

    path = (getattr(game, 'full_disk_path', None) or '').strip()
    if not path:
        return 'no_files'
    try:
        return 'ready' if os.path.exists(path) else 'files_missing'
    except OSError:
        return 'files_missing'


def route_readiness(user, game) -> list[dict]:
    """Why each non-browser route can or cannot start this game for this member.

    ``download`` (to this device), ``companion`` (a paired desktop companion,
    by how many are online) and ``remote`` (the household's remote-play host).
    Facts only: nothing here starts anything.
    """
    from oneirodex.utils.client_presence import companion_targets
    from oneirodex.utils.remote_play import member_remote_play_status

    files = _files_reason(game)
    routes = [_route('download', files)]

    devices = companion_targets(user.id) if user is not None else []
    online = [device for device in devices if device.get('online')]
    if files != 'ready':
        companion_reason = files
    elif not devices:
        companion_reason = 'no_companion'
    elif not online:
        companion_reason = 'companion_offline'
    else:
        companion_reason = 'ready'
    routes.append(_route(
        'companion', companion_reason,
        devices_online=len(online), devices_total=len(devices),
        device_names=[device.get('device_name') or 'Companion' for device in online][:5],
    ))

    try:
        remote = member_remote_play_status()
    except Exception:  # noqa: BLE001 - a broken config reads as not set up
        remote = {'enabled': True, 'configured': False}
    if not remote.get('enabled'):
        remote_reason = 'remote_disabled'
    elif not remote.get('configured'):
        remote_reason = 'remote_not_configured'
    else:
        remote_reason = 'ready'
    routes.append(_route('remote', remote_reason, host=remote.get('host_label') or None))
    return routes
