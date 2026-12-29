"""Home Assistant sensors over MQTT: who is playing, a scan running, requests waiting.

Home Assistant's MQTT discovery makes the sensors by itself from the "config"
messages, all under one Oneirodex device. The numbers are sent every half
minute, and Home Assistant marks them unavailable when they stop coming.
"""
from __future__ import annotations

import json
import logging
import os
import re

from sqlalchemy import func, select

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.mqtt import MqttError, publish
from oneirodex.utils.periodic_worker import PeriodicWorker
from oneirodex.utils.secret_box import seal, unseal

logger = logging.getLogger(__name__)

SETTINGS_KEY = 'homeAssistantMqtt'
PUBLISH_SECONDS = 30
EXPIRE_SECONDS = 120
_PURPOSE = 'mqtt-password'
_PREFIX = re.compile(r'[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*')
DEFAULTS = {'enabled': False, 'host': '', 'port': 1883, 'tls': False, 'username': '', 'prefix': 'homeassistant',
            'names': True}

#: key -> (kind, name, icon, extra discovery fields)
SENSORS = {
    'now_playing': ('sensor', 'Now playing', 'mdi:controller', {}),
    'players': ('sensor', 'Players', 'mdi:account-group', {'state_class': 'measurement'}),
    'scan_running': ('binary_sensor', 'Library scan', 'mdi:magnify-scan', {'device_class': 'running'}),
    'requests_waiting': ('sensor', 'Requests waiting', 'mdi:gift-outline', {'state_class': 'measurement'}),
    'games': ('sensor', 'Games', 'mdi:gamepad-square', {'state_class': 'measurement'}),
}


class HomeAssistantError(ValueError):
    pass


# -- settings ----------------------------------------------------------------

def _stored() -> dict:
    from oneirodex.utils.global_settings import global_settings_row

    row = global_settings_row()
    stored = (row.settings or {}).get(SETTINGS_KEY) if row else None
    return stored if isinstance(stored, dict) else {}


def load() -> dict:
    """The settings an admin may see: whether there is a password, not what it is."""
    stored = _stored()
    return {**{key: stored.get(key, value) for key, value in DEFAULTS.items()},
            'has_password': bool(stored.get('password')), 'last_error': stored.get('last_error')}


def clean(body: dict) -> dict:
    from oneirodex.utils.security import validate_connector_http_url

    host = str(body.get('host') or '').strip()
    try:
        port = int(body.get('port') or 1883)
    except (TypeError, ValueError):
        port = 0
    prefix = str(body.get('prefix') or 'homeassistant').strip().strip('/')
    enabled = body.get('enabled') is True
    if not 1 <= port <= 65535:
        raise HomeAssistantError('The port must be between 1 and 65535')
    if len(prefix) > 80 or not _PREFIX.fullmatch(prefix):
        raise HomeAssistantError('The topic prefix can hold letters, digits, - and _')
    if enabled and not host:
        raise HomeAssistantError('Enter the address of your MQTT broker')
    if host:
        # The same rule as every other address an admin enters: the LAN is fine
        # unless ALLOW_PRIVATE_LAN_URLS says no, cloud metadata never is.
        if not re.fullmatch(r'[A-Za-z0-9._:-]{1,253}', host):
            raise HomeAssistantError('Enter only the broker’s name or IP address')
        shown = f'[{host}]' if ':' in host else host
        allowed, _reason = validate_connector_http_url(f'http://{shown}:{port}')
        if not allowed:
            raise HomeAssistantError('That address is not allowed by the outbound policy')
    return {'enabled': enabled, 'host': host, 'port': port, 'tls': body.get('tls') is True,
            'username': str(body.get('username') or '').strip()[:128], 'prefix': prefix,
            'names': body.get('names') is not False}


def _write(settings: dict) -> None:
    from oneirodex.utils.global_settings import global_settings_row_or_create

    row = global_settings_row_or_create()
    row.settings = {**(row.settings or {}), SETTINGS_KEY: settings}
    db.session.commit()


def save(config, body: dict) -> dict:
    """Save, then try it once so a wrong address or password shows right away."""
    settings, before = clean(body), _stored()
    password = body.get('password')
    if isinstance(password, str) and password:
        settings['password'] = seal(config, _PURPOSE, password[:256])
    elif password is None and before.get('password') and before.get('host') == settings['host']:
        # Kept only for the broker it was entered for.
        settings['password'] = before['password']
    moved = any(before.get(key) != settings[key] for key in ('host', 'port', 'prefix'))
    if before.get('enabled') and (moved or not settings['enabled']):
        try:
            _send(config, before, [(topic, '', True) for topic, _text, _keep in _discovery(before)])
        except MqttError as exc:
            logger.info('Could not remove the old Home Assistant sensors: %s', exc)
    if settings['enabled']:
        try:
            _send(config, settings, _discovery(settings) + _states(settings))
        except MqttError as exc:
            settings['last_error'] = str(exc)
    _write(settings)
    return load()


# -- messages ----------------------------------------------------------------

def numbers(*, names: bool) -> dict:
    from oneirodex.models import Game, GameRequest
    from oneirodex.utils.activity_feed import list_now_playing
    from oneirodex.utils.scan_queue import is_scan_busy

    def count(query) -> int:
        return int(db.session.execute(query).scalar() or 0)

    # Members who hide what they play are left out of this list.
    playing = list_now_playing()
    lines = [f"{row['user']}: {row['game_name']}" for row in playing] if names else []
    # Home Assistant refuses a state over 255 characters.
    text = ', '.join(lines)[:250] if names else 'Somebody'
    return {
        'now_playing': text if playing else 'Nobody', 'playing': lines,
        'players': len({row['user_id'] for row in playing}),
        'scan_running': 'ON' if is_scan_busy() else 'OFF',
        'requests_waiting': count(select(func.count(GameRequest.id)).where(GameRequest.status == 'pending')),
        'games': count(select(func.count(Game.id))),
    }


def _state_topic(settings: dict) -> str:
    return f"{settings['prefix']}/oneirodex/state"


def _discovery(settings: dict) -> list[tuple[str, str, bool]]:
    from oneirodex.runtime_info import app_version

    device = {'identifiers': ['oneirodex'], 'name': 'Oneirodex', 'manufacturer': 'Oneirodex',
              'sw_version': str(app_version)}
    state = _state_topic(settings)
    found = []
    for key, (kind, name, icon, extra) in SENSORS.items():
        config = {
            'name': name, 'unique_id': f'oneirodex_{key}', 'object_id': f'oneirodex_{key}', 'icon': icon,
            'state_topic': state, 'value_template': '{{ value_json.%s }}' % key,
            'expire_after': EXPIRE_SECONDS, 'device': device, **extra,
        }
        if key == 'now_playing':
            config |= {'json_attributes_topic': state,
                       'json_attributes_template': '{{ {"playing": value_json.playing} | tojson }}'}
        found.append((f"{settings['prefix']}/{kind}/oneirodex/{key}/config", json.dumps(config), True))
    return found


def _states(settings: dict) -> list[tuple[str, str, bool]]:
    # Not kept by the broker: Home Assistant would take an old state for a new one.
    return [(_state_topic(settings), json.dumps(numbers(names=settings.get('names', True))), False)]


def _send(config, settings: dict, messages) -> None:
    sealed = settings.get('password')
    password = unseal(config, _PURPOSE, sealed) if sealed else None
    if sealed and password is None:
        raise MqttError('The saved password can no longer be read. Enter it again.')
    publish(settings['host'], settings['port'], messages, client_id=f'oneirodex-{os.getpid()}',
            tls=settings['tls'], username=settings['username'] or None, password=password)


def send_message(config, topic: str, message: str) -> None:
    """One message to the saved broker, for a Home Assistant automation to act on."""
    settings = _stored()
    if not settings.get('host'):
        raise MqttError('No broker is set up under Home Assistant')
    _send(config, {**DEFAULTS, **settings}, [(topic, message, False)])


def publish_once(config) -> None:
    """One round. A new error, or the end of one, is noted for the settings page."""
    settings = _stored()
    if not settings.get('enabled'):
        return
    error = None
    messages = _discovery(settings) + _states(settings)
    db.session.commit()  # do not hold a connection while the broker answers
    try:
        _send(config, settings, messages)
    except MqttError as exc:
        error = str(exc)
    if error != settings.get('last_error'):
        current = _stored()
        if current.get('host') == settings['host']:
            _write({**current, 'last_error': error})


_worker = PeriodicWorker('oneirodex-home-assistant')


def start_home_assistant_publisher(app):
    def run_once():
        try:
            with app.app_context():
                publish_once(app.config)
        except Exception as exc:  # noqa: BLE001 -- the next round tries again
            logger.warning('Home Assistant update failed: %s', type(exc).__name__)

    return _worker.start(run_once, interval=PUBLISH_SECONDS, delay=20)
