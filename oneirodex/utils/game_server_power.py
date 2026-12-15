"""Start, stop and restart household game servers through the Docker Engine API.

A registered server can name its container (``GameServer.container_id``, an id
or a container name). When the operator gives Oneirodex a Docker endpoint, the
admin can read the container's state and power it from the Servers page.

``GAME_SERVER_DOCKER_HOST`` picks the endpoint:

* ``unix:///var/run/docker.sock`` for a mounted socket, or
* ``tcp://docker-socket-proxy:2375`` for a socket proxy that allows only the
  containers ``start``/``stop``/``restart`` and inspect calls (recommended).

Unset means the feature is off and the page shows status only. Nothing here
creates, removes or execs into containers.
"""

from __future__ import annotations

import http.client
import json
import logging
import os
import re
import socket
from typing import Any
from urllib.parse import quote, urlparse

logger = logging.getLogger(__name__)

API_VERSION = 'v1.41'
ACTIONS = ('start', 'stop', 'restart')
_CONTAINER_REF = re.compile(r'^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$')


class PowerError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


class _UnixHTTPConnection(http.client.HTTPConnection):
    def __init__(self, path: str, timeout: float):
        super().__init__('localhost', timeout=timeout)
        self._path = path

    def connect(self):
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        sock.settimeout(self.timeout)
        sock.connect(self._path)
        self.sock = sock


def docker_host() -> str:
    return (os.getenv('GAME_SERVER_DOCKER_HOST') or '').strip()


def power_available() -> bool:
    host = docker_host()
    return host.startswith('unix://') or host.startswith('tcp://')


def valid_container_ref(value: str | None) -> bool:
    return bool(value and _CONTAINER_REF.match(value))


def _connection(timeout: float) -> http.client.HTTPConnection:
    host = docker_host()
    if host.startswith('unix://'):
        return _UnixHTTPConnection(host[len('unix://'):], timeout)
    if host.startswith('tcp://'):
        parsed = urlparse('http://' + host[len('tcp://'):])
        if not parsed.hostname:
            raise PowerError('GAME_SERVER_DOCKER_HOST has no host', 503)
        return http.client.HTTPConnection(parsed.hostname, parsed.port or 2375, timeout=timeout)
    raise PowerError('Server power is not set up', 503)


def _call(method: str, path: str, *, timeout: float = 20.0) -> tuple[int, Any]:
    conn = _connection(timeout)
    try:
        conn.request(method, f'/{API_VERSION}{path}', headers={'Host': 'docker'})
        resp = conn.getresponse()
        raw = resp.read()
    except (OSError, http.client.HTTPException) as exc:
        logger.info('docker call %s %s failed: %s', method, path, type(exc).__name__)
        raise PowerError('Could not reach Docker') from exc
    finally:
        conn.close()
    payload: Any = None
    if raw:
        try:
            payload = json.loads(raw)
        except ValueError:
            payload = None
    return resp.status, payload


def container_state(container_ref: str) -> dict[str, Any]:
    """``{state, running, started_at, health}`` for a container, or raises PowerError."""
    if not valid_container_ref(container_ref):
        raise PowerError('Container name is not valid', 400)
    status, payload = _call('GET', f'/containers/{quote(container_ref, safe="")}/json', timeout=5.0)
    if status == 404:
        raise PowerError('Container not found', 404)
    if status != 200 or not isinstance(payload, dict):
        raise PowerError(f'Docker answered {status}')
    state = payload.get('State') if isinstance(payload.get('State'), dict) else {}
    health = state.get('Health') if isinstance(state.get('Health'), dict) else {}
    return {
        'state': str(state.get('Status') or 'unknown'),
        'running': bool(state.get('Running')),
        'started_at': state.get('StartedAt') or None,
        'health': health.get('Status') or None,
    }


def power_container(container_ref: str, action: str) -> dict[str, Any]:
    """Run ``action`` on the container and return its new state."""
    if action not in ACTIONS:
        raise PowerError('Unknown action', 400)
    if not valid_container_ref(container_ref):
        raise PowerError('Container name is not valid', 400)
    status, payload = _call('POST', f'/containers/{quote(container_ref, safe="")}/{action}?t=20', timeout=45.0)
    # 304: already in the requested state, which is fine.
    if status == 404:
        raise PowerError('Container not found', 404)
    if status not in (204, 304):
        message = payload.get('message') if isinstance(payload, dict) else None
        logger.info('docker %s on %s answered %s: %s', action, container_ref, status, message)
        raise PowerError(f'Docker answered {status}')
    return container_state(container_ref)
