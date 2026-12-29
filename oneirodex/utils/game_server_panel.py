"""Start, stop and restart game servers that a Pterodactyl or Pelican panel runs.

``GAME_SERVER_PANEL_URL`` is the panel's address and ``GAME_SERVER_PANEL_KEY``
a client API key made on its account page. A registered server then names its
container as ``panel:1a7ce997``, the short id in the panel's own address. The
key can do what its account can, so make one for an account that only has these
servers.
"""
from __future__ import annotations

import os
import re

from oneirodex.utils.game_server_power import ACTIONS, PowerError

_SERVER = re.compile(r'panel:([0-9a-zA-Z]{4,36})\Z')
_STATES = {'running': 'running', 'starting': 'starting', 'stopping': 'stopping', 'offline': 'exited'}


def available() -> bool:
    return bool(_url() and _key())


def _url() -> str:
    value = str(os.getenv('GAME_SERVER_PANEL_URL', '')).strip().rstrip('/')
    return value if re.match(r'https?://[^/]+', value) else ''


def _key() -> str:
    return str(os.getenv('GAME_SERVER_PANEL_KEY', '')).strip()


def server_id(container: str | None) -> str | None:
    found = _SERVER.fullmatch(str(container or '').strip())
    return found[1] if found else None


def _call(method: str, path: str, body: dict | None = None):
    import requests

    if not available():
        raise PowerError('The panel is not set up', 503)
    try:
        # The address is the operator's own and usually on the home network.
        response = requests.request(method, f'{_url()}/api/client/servers/{path}', json=body, timeout=15,
                                    allow_redirects=False,
                                    headers={'Authorization': f'Bearer {_key()}', 'Accept': 'application/json'})
    except requests.RequestException as exc:
        raise PowerError('Could not reach the panel') from exc
    if response.status_code == 404:
        raise PowerError('The panel has no such server', 404)
    if response.status_code in (401, 403):
        raise PowerError('The panel does not accept the key')
    if response.status_code == 409:
        raise PowerError('The panel is busy with this server', 409)
    if response.status_code not in (200, 204):
        raise PowerError(f'The panel answered {response.status_code}')
    return response


def state(server: str) -> dict:
    try:
        now = str(_call('GET', f'{server}/resources').json()['attributes']['current_state'])
    except (ValueError, KeyError, TypeError):
        raise PowerError('The panel gave an answer that could not be read') from None
    return {'state': _STATES.get(now, now[:20]), 'running': now == 'running', 'started_at': None, 'health': None}


def power(server: str, action: str) -> dict:
    if action not in ACTIONS:
        raise PowerError('Unknown action', 400)
    _call('POST', f'{server}/power', {'signal': action})
    return state(server)
