"""WLED and OpenRGB clients for the ambient-lighting bridge (INSP-15).

WLED strips speak a small JSON API over HTTP. OpenRGB (the desktop RGB tool)
runs an SDK server on TCP 6742 with a binary protocol; Oneirodex only asks it
to load a named profile the operator saved in OpenRGB ("Playing", "Idle"), so
it never has to understand every device's LED layout.
"""

from __future__ import annotations

import socket
import struct
from typing import Any, Callable
from urllib.parse import urljoin

import requests

from oneirodex.utils.http_safe import safe_request
from oneirodex.utils.security import validate_connector_http_url

OPENRGB_DEFAULT_PORT = 6742
_OPENRGB_MAGIC = b'ORGB'
_PKT_REQUEST_PROTOCOL_VERSION = 40
_PKT_SET_CLIENT_NAME = 50
_PKT_REQUEST_LOAD_PROFILE = 152
_OPENRGB_CLIENT_PROTOCOL = 3


class WledClient:
    """WLED JSON API: one colour (or a preset) while playing, a preset or off after."""

    def __init__(
        self,
        base_url: str,
        *,
        session: requests.Session | None = None,
        timeout_sec: float = 3.0,
        validator=validate_connector_http_url,
    ) -> None:
        self.state_url = urljoin(base_url.rstrip('/') + '/', 'json/state')
        self._session = session or requests.Session()
        self.timeout_sec = timeout_sec
        self._validator = validator

    def _post_state(self, body: dict[str, Any]) -> None:
        resp = safe_request(
            'POST', self.state_url, validator=self._validator, session=self._session,
            json=body, timeout=self.timeout_sec,
        )
        if resp.status_code >= 400:
            raise RuntimeError(f'WLED HTTP {resp.status_code}')

    def set_color(self, rgb: tuple[int, int, int], brightness: int | None = None) -> None:
        body: dict[str, Any] = {
            'on': True,
            'seg': [{'col': [[max(0, min(255, c)) for c in rgb]], 'fx': 0}],
        }
        if brightness is not None:
            body['bri'] = max(1, min(255, int(brightness)))
        self._post_state(body)

    def apply_preset(self, preset: int) -> None:
        self._post_state({'ps': int(preset)})

    def turn_off(self) -> None:
        self._post_state({'on': False})


def parse_host_port(value: str, default_port: int = OPENRGB_DEFAULT_PORT) -> tuple[str, int]:
    """``host`` or ``host:port`` → (host, port); raises ValueError."""
    raw = str(value or '').strip()
    if not raw or '/' in raw or ' ' in raw:
        raise ValueError('OpenRGB address must be host or host:port')
    if raw.startswith('['):
        host, _, rest = raw[1:].partition(']')
        port_text = rest[1:] if rest.startswith(':') else ''
    elif raw.count(':') == 1:
        host, port_text = raw.split(':', 1)
    else:
        host, port_text = raw, ''
    if not host:
        raise ValueError('OpenRGB address must be host or host:port')
    port = default_port
    if port_text:
        if not port_text.isdigit() or not 0 < int(port_text) < 65536:
            raise ValueError('OpenRGB port must be 1-65535')
        port = int(port_text)
    return host, port


def validate_openrgb_address(value: str, validator=validate_connector_http_url) -> tuple[bool, str]:
    """Run the connector URL policy on the address, as ``http://host:port``."""
    try:
        host, port = parse_host_port(value)
    except ValueError as exc:
        return False, str(exc)
    shown = f'[{host}]' if ':' in host else host
    ok, result = validator(f'http://{shown}:{port}')
    if not ok:
        return False, result
    return True, f'{host}:{port}' if ':' not in host else f'[{host}]:{port}'


def _packet(pkt_id: int, data: bytes = b'', device: int = 0) -> bytes:
    return _OPENRGB_MAGIC + struct.pack('<III', device, pkt_id, len(data)) + data


def _read_exact(sock: socket.socket, size: int) -> bytes:
    chunks = b''
    while len(chunks) < size:
        chunk = sock.recv(size - len(chunks))
        if not chunk:
            raise RuntimeError('OpenRGB closed the connection')
        chunks += chunk
    return chunks


class OpenRgbClient:
    """OpenRGB SDK server: load a saved profile by name."""

    def __init__(
        self,
        address: str,
        *,
        timeout_sec: float = 3.0,
        connect: Callable[..., socket.socket] = socket.create_connection,
    ) -> None:
        self.host, self.port = parse_host_port(address)
        self.timeout_sec = timeout_sec
        self._connect = connect

    def load_profile(self, name: str) -> None:
        profile = str(name or '').strip()
        if not profile or '\x00' in profile or len(profile) > 200:
            raise RuntimeError('OpenRGB profile name is not valid')
        try:
            with self._connect((self.host, self.port), timeout=self.timeout_sec) as sock:
                sock.settimeout(self.timeout_sec)
                sock.sendall(_packet(_PKT_REQUEST_PROTOCOL_VERSION,
                                     struct.pack('<I', _OPENRGB_CLIENT_PROTOCOL)))
                header = _read_exact(sock, 16)
                if header[:4] != _OPENRGB_MAGIC:
                    raise RuntimeError('Not an OpenRGB SDK server')
                _device, _pkt, size = struct.unpack('<III', header[4:])
                if size > 64:
                    raise RuntimeError('Not an OpenRGB SDK server')
                server_version = struct.unpack('<I', _read_exact(sock, size)[:4])[0] if size >= 4 else 0
                if server_version < 2:
                    raise RuntimeError('OpenRGB is too old for profiles (needs 0.6 or later)')
                sock.sendall(_packet(_PKT_SET_CLIENT_NAME, b'Oneirodex\x00'))
                sock.sendall(_packet(_PKT_REQUEST_LOAD_PROFILE, profile.encode('utf-8') + b'\x00'))
        except OSError as exc:
            raise RuntimeError('OpenRGB unreachable') from exc
