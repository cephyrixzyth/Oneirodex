"""WLED and OpenRGB lighting providers (INSP-15)."""

from __future__ import annotations

import ipaddress
import socket
import struct
import threading
from unittest.mock import MagicMock

import pytest

from oneirodex.utils import ambient_lighting as al
from oneirodex.utils.lighting_devices import (
    OpenRgbClient,
    WledClient,
    parse_host_port,
    validate_openrgb_address,
)


@pytest.fixture
def resolvable(monkeypatch):
    from oneirodex.utils import security

    monkeypatch.setattr(security, '_resolve_host', lambda host: [ipaddress.ip_address('93.184.216.34')])


def test_wled_colour_preset_and_off(resolvable):
    session = MagicMock()
    session.request.return_value = MagicMock(status_code=200, is_redirect=False)
    client = WledClient('http://wled', session=session)
    client.set_color((255, 128, 32), brightness=128)
    client.apply_preset(3)
    client.turn_off()
    calls = session.request.call_args_list
    assert calls[0][0][:2] == ('POST', 'http://93.184.216.34/json/state')
    assert calls[0][1]['json'] == {'on': True, 'seg': [{'col': [[255, 128, 32]], 'fx': 0}], 'bri': 128}
    assert calls[1][1]['json'] == {'ps': 3}
    assert calls[2][1]['json'] == {'on': False}


@pytest.mark.parametrize('raw,expected', [
    ('pc.local', ('pc.local', 6742)),
    ('10.0.0.5:7000', ('10.0.0.5', 7000)),
    ('[fe80::1]:6742', ('fe80::1', 6742)),
])
def test_host_port_parsing(raw, expected):
    assert parse_host_port(raw) == expected


@pytest.mark.parametrize('raw', ['', 'http://pc', 'pc:0', 'pc:99999', 'a b'])
def test_bad_addresses(raw):
    with pytest.raises(ValueError):
        parse_host_port(raw)


def test_openrgb_address_follows_the_connector_policy():
    deny = lambda url: (False, 'not allowed')  # noqa: E731
    assert validate_openrgb_address('169.254.169.254', deny) == (False, 'not allowed')
    allow = lambda url: (True, url)  # noqa: E731
    assert validate_openrgb_address('pc.local', allow) == (True, 'pc.local:6742')


def _fake_openrgb_server(version: int):
    server = socket.socket()
    server.bind(('127.0.0.1', 0))
    server.listen(1)
    received: list[tuple[int, bytes]] = []

    def serve():
        conn, _ = server.accept()
        with conn:
            conn.settimeout(2)
            def read(n):
                buf = b''
                while len(buf) < n:
                    chunk = conn.recv(n - len(buf))
                    if not chunk:
                        return None
                    buf += chunk
                return buf
            while True:
                header = read(16)
                if not header:
                    break
                _dev, pkt, size = struct.unpack('<III', header[4:])
                data = read(size) if size else b''
                received.append((pkt, data))
                if pkt == 40:
                    conn.sendall(b'ORGB' + struct.pack('<III', 0, 40, 4) + struct.pack('<I', version))
        server.close()

    thread = threading.Thread(target=serve, daemon=True)
    thread.start()
    return server.getsockname()[1], received, thread


def test_openrgb_loads_a_profile():
    port, received, thread = _fake_openrgb_server(version=3)
    OpenRgbClient(f'127.0.0.1:{port}').load_profile('Playing')
    thread.join(2)
    assert [pkt for pkt, _ in received] == [40, 50, 152]
    assert received[0][1] == struct.pack('<I', 3)
    assert received[1][1] == b'Oneirodex\x00'
    assert received[2][1] == b'Playing\x00'


def test_openrgb_refuses_old_servers():
    port, _received, thread = _fake_openrgb_server(version=1)
    with pytest.raises(RuntimeError, match='too old'):
        OpenRgbClient(f'127.0.0.1:{port}').load_profile('Playing')
    thread.join(2)


def test_openrgb_unreachable_is_a_fixed_message():
    def refuse(*_a, **_k):
        raise ConnectionRefusedError('10.0.0.5:6742 refused')

    with pytest.raises(RuntimeError, match='^OpenRGB unreachable$'):
        OpenRgbClient('10.0.0.5', connect=refuse).load_profile('Playing')


def test_play_accent_and_clear_dispatch(monkeypatch):
    wled = MagicMock()
    monkeypatch.setattr(al, '_wled_client', lambda cfg, config=None: wled)
    cfg = {'provider': 'wled', 'ambient_accent_color': '10,20,30', 'wled_play_preset': None,
           'wled_stop_preset': 7}
    al._apply_play_accent(cfg, config={})
    al._apply_play_clear(cfg, config={})
    wled.set_color.assert_called_once_with((10, 20, 30))
    wled.apply_preset.assert_called_once_with(7)

    rgb = MagicMock()
    monkeypatch.setattr(al, '_openrgb_client', lambda cfg, config=None: rgb)
    cfg = {'provider': 'openrgb', 'openrgb_play_profile': 'Playing', 'openrgb_stop_profile': ''}
    al._apply_play_accent(cfg, config={})
    al._apply_play_clear(cfg, config={})
    rgb.load_profile.assert_called_once_with('Playing')


def test_save_validates_new_fields(app, db_session, global_settings, monkeypatch):
    monkeypatch.setitem(app.config, 'ALLOW_PRIVATE_LAN_URLS', True)
    with app.app_context():
        saved = al.save_ambient_config({
            'provider': 'wled',
            'wled_url': 'http://192.168.1.30',
            'wled_play_preset': '4',
            'openrgb_host': '192.168.1.40',
            'openrgb_play_profile': 'Playing',
        })
        assert saved['provider'] == 'wled'
        assert saved['wled_url'] == 'http://192.168.1.30'
        assert saved['wled_play_preset'] == 4
        assert saved['openrgb_host'] == '192.168.1.40:6742'
        with pytest.raises(ValueError, match='preset'):
            al.save_ambient_config({'wled_stop_preset': '999'})
        with pytest.raises(ValueError):
            al.save_ambient_config({'openrgb_host': '169.254.169.254'})
