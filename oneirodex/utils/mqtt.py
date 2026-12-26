"""Just enough MQTT 3.1.1 to hand a broker a few messages and leave.

Everything goes out at QoS 0. A ping after the last message, which the broker
answers in order, is what says they all arrived.
"""
from __future__ import annotations

import socket
import ssl
import struct

TIMEOUT = 10
_REFUSED = {
    1: 'The broker does not speak MQTT 3.1.1', 2: 'The broker refused the client name',
    3: 'The broker is not ready', 4: 'The broker refused the user name or password',
    5: 'The broker does not allow this user',
}


class MqttError(RuntimeError):
    """``str(exc)`` is safe to show an admin."""


def _text(value: str) -> bytes:
    data = value.encode('utf-8')
    return struct.pack('>H', len(data)) + data


def _packet(kind: int, body: bytes) -> bytes:
    length, head = len(body), bytearray([kind])
    while True:
        length, digit = divmod(length, 128)
        head.append(digit | (128 if length else 0))
        if not length:
            return bytes(head) + body


def _connect(client_id: str, username: str | None, password: str | None) -> bytes:
    flags, tail = 0x02, _text(client_id)  # a clean session
    if username:
        flags |= 0x80
        tail += _text(username)
        if password:
            flags |= 0x40
            tail += _text(password)
    return _packet(0x10, _text('MQTT') + bytes([4, flags]) + struct.pack('>H', 60) + tail)


def _receive(sock, count: int) -> bytes:
    data = b''
    while len(data) < count:
        chunk = sock.recv(count - len(data))
        if not chunk:
            raise MqttError('The broker closed the connection')
        data += chunk
    return data


def publish(host: str, port: int, messages: list[tuple[str, str, bool]], *, client_id: str, tls: bool = False,
            username: str | None = None, password: str | None = None, timeout: float = TIMEOUT) -> None:
    """Send ``(topic, text, keep)`` messages. The broker holds on to one with ``keep``; an empty one clears it."""
    try:
        with socket.create_connection((host, port), timeout=timeout) as plain:
            sock = ssl.create_default_context().wrap_socket(plain, server_hostname=host) if tls else plain
            sock.sendall(_connect(client_id, username, password))
            answer = _receive(sock, 4)
            if answer[:2] != b'\x20\x02':
                raise MqttError('That does not answer like an MQTT broker')
            if answer[3]:
                raise MqttError(_REFUSED.get(answer[3], 'The broker refused the connection'))
            for topic, text, keep in messages:
                sock.sendall(_packet(0x31 if keep else 0x30, _text(topic) + text.encode('utf-8')))
            sock.sendall(b'\xc0\x00')
            if _receive(sock, 2) != b'\xd0\x00':
                raise MqttError('The broker did not confirm the messages')
            sock.sendall(b'\xe0\x00')
    except ssl.SSLCertVerificationError:
        raise MqttError('The broker’s certificate is not trusted by this server') from None
    except socket.gaierror:
        raise MqttError('That address could not be found') from None
    except (OSError, ssl.SSLError) as exc:
        reason = 'did not answer in time' if isinstance(exc, TimeoutError) else 'could not be reached'
        raise MqttError(f'The broker {reason}') from None
