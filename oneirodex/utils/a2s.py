"""Source-engine server queries and LAN discovery (harvest: LAN/A2S discovery).

Valve's A2S_INFO query is answered by Source and GoldSrc games and by many
others that copied it (Rust, ARK, Valheim, 7 Days to Die, Unturned, Space
Engineers...). The registry uses it two ways:

* a game server whose connect string is ``udp://host:port`` gets a live
  status: name, map, players and the player limit;
* an admin can look for servers on the household network: one A2S_INFO goes
  to the broadcast address and to each address of a private subnet on the
  usual query ports, and whatever answers within the timeout is listed.

Only private (RFC 1918 / link-local) ranges up to a /22 are scanned.
"""

from __future__ import annotations

import ipaddress
import select
import socket
import struct
import time
from typing import Any

INFO_REQUEST = b'\xff\xff\xff\xffTSource Engine Query\x00'
# Source defaults, Valheim's query port, 7 Days to Die, Rust.
DEFAULT_PORTS = (27015, 27016, 2457, 26900, 28015)
MAX_SCAN_ADDRESSES = 1024


class A2SError(Exception):
    pass


def info_request(challenge: bytes | None = None) -> bytes:
    return INFO_REQUEST + (challenge or b'')


def _cstring(data: bytes, pos: int) -> tuple[str, int]:
    end = data.index(b'\x00', pos)
    return data[pos:end].decode('utf-8', errors='replace'), end + 1


def parse_info(packet: bytes) -> dict[str, Any]:
    """Fields of an A2S_INFO reply (Source 'I' or GoldSrc 'm' format)."""
    if len(packet) < 6 or packet[:4] != b'\xff\xff\xff\xff':
        raise A2SError('Not an A2S reply')
    kind, data, pos = packet[4], packet, 5
    try:
        if kind == 0x49:  # 'I' Source
            pos += 1  # protocol
            name, pos = _cstring(data, pos)
            game_map, pos = _cstring(data, pos)
            folder, pos = _cstring(data, pos)
            game, pos = _cstring(data, pos)
            app_id = struct.unpack_from('<H', data, pos)[0]
            players, max_players, bots = data[pos + 2], data[pos + 3], data[pos + 4]
            visibility = data[pos + 7] if len(data) > pos + 7 else 0
        elif kind == 0x6D:  # 'm' GoldSrc
            _address, pos = _cstring(data, pos)
            name, pos = _cstring(data, pos)
            game_map, pos = _cstring(data, pos)
            folder, pos = _cstring(data, pos)
            game, pos = _cstring(data, pos)
            players, max_players = data[pos], data[pos + 1]
            app_id, bots, visibility = 0, 0, data[pos + 5] if len(data) > pos + 5 else 0
        else:
            raise A2SError('Unexpected A2S reply')
    except (ValueError, IndexError, struct.error) as exc:
        raise A2SError('Truncated A2S reply') from exc
    return {
        'name': name[:200],
        'map': game_map[:100],
        'folder': folder[:100],
        'game': game[:100],
        'app_id': app_id,
        'players': players,
        'max_players': max_players,
        'bots': bots,
        'password': bool(visibility),
    }


def _challenge(packet: bytes) -> bytes | None:
    if len(packet) >= 9 and packet[:5] == b'\xff\xff\xff\xffA':
        return packet[5:9]
    return None


def query_info(host: str, port: int, timeout: float = 1.5) -> dict[str, Any]:
    """A2S_INFO one server, answering a challenge once."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.settimeout(timeout)
        sock.sendto(info_request(), (host, int(port)))
        for _ in range(2):
            try:
                packet, _addr = sock.recvfrom(1400)
            except socket.timeout as exc:
                raise A2SError('No reply') from exc
            challenge = _challenge(packet)
            if challenge is None:
                return parse_info(packet)
            sock.sendto(info_request(challenge), (host, int(port)))
    raise A2SError('No reply')


def scan_targets(subnet: str | None, ports=DEFAULT_PORTS) -> list[tuple[str, int]]:
    """Addresses to ask: a private subnet's hosts on each port."""
    if not subnet:
        return []
    try:
        network = ipaddress.ip_network(subnet.strip(), strict=False)
    except ValueError as exc:
        raise A2SError('Subnet must look like 192.168.1.0/24') from exc
    if network.version != 4 or not (network.is_private or network.is_link_local):
        raise A2SError('Only private IPv4 networks can be scanned')
    if network.num_addresses > MAX_SCAN_ADDRESSES:
        raise A2SError('Scan at most a /22')
    hosts = [str(h) for h in network.hosts()] or [str(network.network_address)]
    return [(host, port) for host in hosts for port in ports]


def default_subnet() -> str | None:
    """This server's own /24, from the address it uses to reach the LAN."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(('10.255.255.255', 1))  # no packet is sent
            address = ipaddress.ip_address(sock.getsockname()[0])
    except OSError:
        return None
    if not address.is_private:
        return None
    return str(ipaddress.ip_network(f'{address}/24', strict=False))


def discover(
    subnet: str | None = None,
    *,
    ports=DEFAULT_PORTS,
    timeout: float = 2.0,
    broadcast: bool = True,
) -> list[dict[str, Any]]:
    """Every server that answers A2S_INFO within ``timeout`` seconds."""
    targets = scan_targets(subnet, ports)
    found: dict[tuple[str, int], dict[str, Any]] = {}
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.setblocking(False)
        if broadcast:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
            for port in ports:
                try:
                    sock.sendto(info_request(), ('255.255.255.255', port))
                except OSError:
                    pass
        for target in targets:
            for _retry in range(2):
                try:
                    sock.sendto(info_request(), target)
                    break
                except BlockingIOError:
                    # Send buffer is full: give it a moment to drain, once.
                    select.select([], [sock], [], 0.2)
                except OSError:
                    break
        deadline = time.monotonic() + timeout
        while True:
            left = deadline - time.monotonic()
            if left <= 0:
                break
            ready, _, _ = select.select([sock], [], [], left)
            if not ready:
                break
            try:
                packet, addr = sock.recvfrom(1400)
            except (BlockingIOError, OSError):
                continue
            challenge = _challenge(packet)
            if challenge is not None:
                try:
                    sock.sendto(info_request(challenge), addr)
                except OSError:
                    pass
                continue
            try:
                info = parse_info(packet)
            except A2SError:
                continue
            found[(addr[0], addr[1])] = {'host': addr[0], 'port': addr[1], **info}
    return sorted(found.values(), key=lambda row: (row['host'], row['port']))
