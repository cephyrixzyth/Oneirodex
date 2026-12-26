"""Home Assistant sensors: what a broker is told, and what an admin may see of the settings."""

import json
import socket
import threading

import pytest

from oneirodex.utils import home_assistant, mqtt


class Broker(threading.Thread):
    """One connection of an MQTT 3.1.1 broker, noting what it is sent."""

    def __init__(self, code=0, silent=False):
        super().__init__(daemon=True)
        self.code, self.silent = code, silent
        self.packets: list[tuple[int, bytes]] = []
        self.server = socket.create_server(('127.0.0.1', 0))
        self.port = self.server.getsockname()[1]
        self.start()

    def run(self):
        sock, _address = self.server.accept()
        with sock, self.server, sock.makefile('rb') as stream:
            while kind := stream.read(1):
                length = shift = 0
                while True:
                    digit = stream.read(1)[0]
                    length |= (digit & 127) << shift
                    shift += 7
                    if digit < 128:
                        break
                self.packets.append((kind[0], stream.read(length)))
                if self.silent:
                    continue
                if kind == b'\x10':
                    sock.sendall(bytes([0x20, 2, 0, self.code]))
                    if self.code:
                        return
                elif kind == b'\xc0':
                    sock.sendall(b'\xd0\x00')

    def messages(self):
        self.join(5)
        found = {}
        for kind, body in self.packets:
            if kind & 0xF0 == 0x30:
                size = int.from_bytes(body[:2], 'big')
                found[body[2:2 + size].decode()] = (body[2 + size:].decode(), bool(kind & 1))
        return found


def test_messages_arrive_whole_and_in_order():
    broker = Broker()
    long = 'x' * 20000
    mqtt.publish('127.0.0.1', broker.port, [('a/b', long, True), ('c', '', False)], client_id='t',
                 username='user', password='pass')
    assert broker.messages() == {'a/b': (long, True), 'c': ('', False)}
    kind, connect = broker.packets[0]
    assert kind == 0x10 and connect[:7] == b'\x00\x04MQTT\x04' and connect[7] == 0xC2
    assert connect.endswith(b'\x00\x04user\x00\x04pass')
    assert broker.packets[-1][0] == 0xE0


@pytest.mark.parametrize('broker, words', [
    ({'code': 4}, 'user name or password'), ({'silent': True}, 'in time'),
])
def test_a_broker_that_refuses_or_hangs_is_named(broker, words):
    with pytest.raises(mqtt.MqttError, match=words):
        mqtt.publish('127.0.0.1', Broker(**broker).port, [], client_id='t', timeout=0.5)


@pytest.fixture
def settings_row(db_session):
    from oneirodex.utils.global_settings import global_settings_row_or_create

    row = global_settings_row_or_create()
    before = dict(row.settings or {})
    yield row
    row.settings = before
    db_session.commit()


def test_saving_makes_the_sensors_and_turning_off_removes_them(app, settings_row, monkeypatch):
    monkeypatch.setattr(home_assistant, 'numbers', lambda names: {'now_playing': 'Nobody', 'players': 0})
    broker = Broker()
    body = {'enabled': True, 'host': '127.0.0.1', 'port': broker.port, 'username': 'ha', 'password': 'secret-1'}
    saved = home_assistant.save(app.config, body)
    assert saved['has_password'] and saved['last_error'] is None and 'password' not in saved
    assert 'secret-1' not in json.dumps(settings_row.settings)
    sent = broker.messages()
    config, kept = sent['homeassistant/binary_sensor/oneirodex/scan_running/config']
    assert kept and json.loads(config)['state_topic'] == 'homeassistant/oneirodex/state'
    state, kept = sent['homeassistant/oneirodex/state']
    assert json.loads(state)['players'] == 0 and not kept

    again = Broker()
    # The old broker is gone, so removing the sensors there fails quietly.
    moved = home_assistant.save(app.config, {**body, 'port': again.port, 'password': None})
    assert moved['has_password'] and moved['last_error'] is None
    again.messages()

    last = Broker()
    settings_row.settings = {**settings_row.settings, home_assistant.SETTINGS_KEY: {
        **settings_row.settings[home_assistant.SETTINGS_KEY], 'port': last.port}}
    home_assistant.save(app.config, {**body, 'enabled': False, 'port': last.port, 'password': None})
    sent = last.messages()
    assert sent and all(text == '' and kept for text, kept in sent.values())


def test_a_failing_broker_is_shown_and_the_password_stays_with_its_broker(app, settings_row):
    body = {'enabled': True, 'host': '127.0.0.1', 'port': Broker(code=5).port, 'password': 'p'}
    assert home_assistant.save(app.config, body)['last_error'] == 'The broker does not allow this user'
    moved = home_assistant.save(app.config, {'enabled': False, 'host': '127.0.0.2', 'password': None})
    assert not moved['has_password']


@pytest.mark.parametrize('body', [
    {'enabled': True}, {'host': 'http://x'}, {'host': 'a', 'port': 70000}, {'host': 'a', 'prefix': 'a/#'},
    {'host': '169.254.169.254'},
])
def test_settings_that_make_no_sense_are_refused(app, body):
    with pytest.raises(home_assistant.HomeAssistantError):
        home_assistant.clean(body)


def test_numbers_count_the_household(app, db_session):
    found = home_assistant.numbers(names=True)
    assert set(found) == {'now_playing', 'playing', *home_assistant.SENSORS}
    assert found['scan_running'] in ('ON', 'OFF') and found['games'] >= 0
