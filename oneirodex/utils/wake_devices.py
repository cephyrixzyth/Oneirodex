"""Turning on the gaming PC or the TV from Oneirodex.

An admin lists the devices. One is woken by a magic packet on the local
network, or by a message to the MQTT broker Home Assistant uses, where an
automation switches the thing on. Members only ever see a name.
"""
from __future__ import annotations

import ipaddress
import logging
import re
import socket
import threading
import time
from uuid import uuid4

from oneirodex.runtime_native.db_session import native_db as db

logger = logging.getLogger(__name__)

SETTINGS_KEY = 'wakeDevices'
MAX_DEVICES = 20
_MAC = re.compile(r'[0-9A-F]{12}')
_TOPIC = re.compile(r'[A-Za-z0-9_\- ]+(/[A-Za-z0-9_\- ]+)*')
WAKE_PORTS = (9, 7)
CHECK_SECONDS = 1.0
#: A second press this soon after the first is the same press.
AGAIN_SECONDS = 3
_last: dict[str, float] = {}
_lock = threading.Lock()


def _stored() -> list[dict]:
    from oneirodex.utils.global_settings import global_settings_row

    row = global_settings_row()
    stored = (row.settings or {}).get(SETTINGS_KEY) if row else None
    return [device for device in stored if isinstance(device, dict)] if isinstance(stored, list) else []


def _text(value, limit: int) -> str:
    return re.sub(r'\s+', ' ', str(value or '')).strip()[:limit]


def _lan_address(value: str, what: str) -> str:
    """An IPv4 address of a home network; nothing outside it gets a packet from here."""
    try:
        address = ipaddress.IPv4Address(value)
    except ValueError:
        raise ValueError(f'{what} is an address like 192.168.1.255') from None
    if str(address) == '255.255.255.255':
        return str(address)
    if not address.is_private or address.is_loopback or address.is_link_local or address.is_unspecified:
        raise ValueError(f'{what} has to be on your own network')
    return str(address)


def clean(raw: dict, known: set[str]) -> dict:
    name = _text(raw.get('name'), 60)
    if not name:
        raise ValueError('Give every device a name')
    kind = 'mqtt' if raw.get('kind') == 'mqtt' else 'packet'
    device = {'id': raw.get('id') if raw.get('id') in known else uuid4().hex[:12], 'name': name, 'kind': kind,
              'children': raw.get('children') is True}
    if kind == 'packet':
        mac = re.sub(r'[^0-9A-F]', '', str(raw.get('mac') or '').upper())
        if not _MAC.fullmatch(mac) or mac in ('0' * 12, 'F' * 12):
            raise ValueError(f'{name}: enter the MAC address, like 1C:69:7A:00:11:22')
        device['mac'] = ':'.join(mac[at:at + 2] for at in range(0, 12, 2))
        device['broadcast'] = _lan_address(_text(raw.get('broadcast'), 15) or '255.255.255.255',
                                           f'{name}: the broadcast address')
    else:
        topic = _text(raw.get('topic'), 120).strip('/')
        if not _TOPIC.fullmatch(topic):
            raise ValueError(f'{name}: a topic holds letters, digits, - _ and /')
        device['topic'] = topic
        device['message'] = _text(raw.get('message'), 200) or 'ON'
    host = _text(raw.get('host'), 15)
    if host:
        device['host'] = _lan_address(host, f'{name}: the address')
        try:
            device['port'] = int(raw.get('port') or 0)
        except (TypeError, ValueError):
            device['port'] = 0
        if not 1 <= device['port'] <= 65535:
            raise ValueError(f'{name}: enter the port that answers when it is on')
    return device


def settings() -> dict:
    from oneirodex.utils.home_assistant import load

    return {'devices': _stored(), 'mqtt_ready': bool(load()['host'])}


def save(body: dict) -> dict:
    from oneirodex.utils.global_settings import global_settings_row_or_create

    rows = body.get('devices')
    if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
        raise ValueError('Send a list of devices')
    if len(rows) > MAX_DEVICES:
        raise ValueError(f'At most {MAX_DEVICES} devices')
    known = {device.get('id') for device in _stored()}
    devices = [clean(row, known) for row in rows]
    if len({device['id'] for device in devices}) != len(devices):
        raise ValueError('The same device is listed twice')
    row = global_settings_row_or_create()
    row.settings = {**(row.settings or {}), SETTINGS_KEY: devices}
    db.session.commit()
    return settings()


def _allowed(user) -> list[dict]:
    child = getattr(user, 'role', None) == 'child'
    return [device for device in _stored() if not child or device.get('children')]


def _find(user, device_id: str) -> dict:
    device = next((device for device in _allowed(user) if device.get('id') == device_id), None)
    if device is None:
        raise LookupError('Device not found')
    return device


def listing(user) -> list[dict]:
    return [{'id': device['id'], 'name': device['name'], 'can_tell': bool(device.get('host'))}
            for device in _allowed(user)]


def is_on(user, device_id: str) -> bool | None:
    """Whether it answers on the port the admin named; None when there is none to ask."""
    device = _find(user, device_id)
    if not device.get('host'):
        return None
    try:
        with socket.create_connection((device['host'], device['port']), timeout=CHECK_SECONDS):
            return True
    except OSError:
        return False


def magic_packet(mac: str) -> bytes:
    return b'\xff' * 6 + bytes.fromhex(mac.replace(':', '')) * 16


def _send_packet(device: dict) -> None:
    packet = magic_packet(device['mac'])
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        for _ in range(3):
            for port in WAKE_PORTS:
                sock.sendto(packet, (device['broadcast'], port))


def wake(config, user, device_id: str) -> dict:
    from oneirodex.utils.home_assistant import send_message
    from oneirodex.utils.mqtt import MqttError

    device = _find(user, device_id)
    with _lock:
        if time.monotonic() - _last.get(device_id, -AGAIN_SECONDS) < AGAIN_SECONDS:
            return {'sent': True}
        _last[device_id] = time.monotonic()
    try:
        if device['kind'] == 'mqtt':
            send_message(config, device['topic'], device['message'])
        else:
            _send_packet(device)
    except (OSError, MqttError) as exc:
        _last.pop(device_id, None)
        logger.warning('Could not wake a device: %s', exc)
        raise ValueError(f'{device["name"]} could not be reached from the server') from None
    return {'sent': True}
