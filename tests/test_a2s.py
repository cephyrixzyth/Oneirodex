"""Source-engine server queries and LAN discovery."""

import socket
import struct
import threading

import pytest

from oneirodex.utils import a2s
from oneirodex.utils.game_servers import probe_server_health


def _info_reply(name='Household TF2', game_map='cp_badlands', players=3, max_players=24):
    body = b'I' + bytes([17])
    for text in (name, game_map, 'tf', 'Team Fortress'):
        body += text.encode() + b'\x00'
    body += struct.pack('<H', 440) + bytes([players, max_players, 0, ord('d'), ord('l'), 0, 1])
    return b'\xff\xff\xff\xff' + body


class FakeServer:
    """Answers A2S_INFO, first with a challenge when asked to."""

    def __init__(self, challenge=False):
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.bind(('127.0.0.1', 0))
        self.port = self.sock.getsockname()[1]
        self.challenge = challenge
        self.thread = threading.Thread(target=self.run, daemon=True)
        self.thread.start()

    def run(self):
        self.sock.settimeout(3)
        try:
            for _ in range(4):
                data, addr = self.sock.recvfrom(1400)
                if not data.startswith(a2s.INFO_REQUEST):
                    continue
                if self.challenge and data == a2s.INFO_REQUEST:
                    self.sock.sendto(b'\xff\xff\xff\xffA\x01\x02\x03\x04', addr)
                    continue
                if self.challenge:
                    assert data.endswith(b'\x01\x02\x03\x04')
                self.sock.sendto(_info_reply(), addr)
        except (socket.timeout, OSError):
            pass

    def close(self):
        self.sock.close()


def test_parse_source_and_goldsrc_replies():
    info = a2s.parse_info(_info_reply())
    assert info['name'] == 'Household TF2' and info['players'] == 3 and info['max_players'] == 24
    assert info['password'] is False
    gold = b'\xff\xff\xff\xffm' + b'1.2.3.4:27015\x00Old\x00crossfire\x00valve\x00Half-Life\x00' + bytes([2, 16, 47, ord('d'), ord('w'), 0])
    assert a2s.parse_info(gold)['map'] == 'crossfire'
    with pytest.raises(a2s.A2SError):
        a2s.parse_info(b'\xff\xff\xff\xffI\x11abc')
    with pytest.raises(a2s.A2SError):
        a2s.parse_info(b'junk')


@pytest.mark.parametrize('challenge', [False, True])
def test_query_answers_a_challenge(challenge):
    server = FakeServer(challenge=challenge)
    try:
        assert a2s.query_info('127.0.0.1', server.port)['map'] == 'cp_badlands'
    finally:
        server.close()


def test_health_probe_reports_players_for_udp_servers():
    server = FakeServer()
    try:
        health = probe_server_health(f'udp://127.0.0.1:{server.port}', None)
    finally:
        server.close()
    assert health['reachable'] is True and health['method'] == 'a2s'
    assert (health['players'], health['max_players']) == (3, 24)


def test_discover_lists_answering_servers():
    server = FakeServer()
    try:
        found = a2s.discover('127.0.0.1/32', ports=(server.port,), timeout=1.0, broadcast=False)
    finally:
        server.close()
    assert found == [{'host': '127.0.0.1', 'port': server.port, **a2s.parse_info(_info_reply())}]


def test_scan_targets_stay_on_private_networks():
    assert len(a2s.scan_targets('192.168.1.0/30', ports=(27015,))) == 2
    for bad in ('8.8.8.0/24', '10.0.0.0/16', 'nonsense'):
        with pytest.raises(a2s.A2SError):
            a2s.scan_targets(bad)
