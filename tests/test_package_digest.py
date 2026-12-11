"""HEROIC-UPDATE-01: operator-published SHA-256 sidecars for single-file packages."""

import asyncio
import hashlib

import pytest

from oneirodex.utils.package_digest import (
    MalformedDigest,
    parse_sidecar,
    published_sha256,
)

DIGEST = 'ab' * 32


def test_parse_accepts_bare_and_sha256sum_lines():
    assert parse_sidecar(DIGEST.upper() + '\n', 'Game.zip') == DIGEST
    assert parse_sidecar(f'{DIGEST}  Game.zip\n', 'Game.zip') == DIGEST
    assert parse_sidecar(f'{DIGEST} *Game.zip', 'Game.zip') == DIGEST
    other = 'cd' * 32
    listing = f'# checksums\n{other}  Other.zip\n{DIGEST}  sub/Game.zip\n'
    assert parse_sidecar(listing, 'Game.zip') == DIGEST


@pytest.mark.parametrize('text', ['', 'not-a-digest  Game.zip', 'abc', f'{DIGEST}  Other.zip'])
def test_parse_refuses_what_is_not_this_packages_digest(text):
    with pytest.raises(MalformedDigest):
        parse_sidecar(text, 'Game.zip')


def test_published_sha256_reads_the_sidecar_beside_the_package(tmp_path):
    package = tmp_path / 'Game.zip'
    package.write_bytes(b'PK\x03\x04data')
    assert published_sha256(str(package)) is None
    (tmp_path / 'Game.zip.sha256').write_text(f'{DIGEST}  Game.zip\n', encoding='utf-8')
    assert published_sha256(str(package)) == DIGEST
    (tmp_path / 'Game.zip.sha256').write_bytes(b'x' * 5000)
    with pytest.raises(MalformedDigest):
        published_sha256(str(package))


def _stream(tmp_path, payload, expected, resume=None):
    from asgi import LazyASGIApp

    path = tmp_path / 'Game.zip'
    path.write_bytes(payload)
    app = object.__new__(LazyASGIApp)
    events = []

    async def send(event):
        events.append(event)

    handle = open(path, 'rb')  # noqa: SIM115 -- _stream_file closes it
    asyncio.run(app._stream_file(send, handle, 'Game.zip', resume=resume,
                                 expected_sha256=expected))
    return events[0]['status'], dict(events[0]['headers']), b''.join(
        event.get('body', b'') for event in events[1:])


def test_matching_package_is_served_with_its_digest(tmp_path):
    payload = b'PK\x03\x04' + b'game' * 100
    digest = hashlib.sha256(payload).hexdigest()
    status, headers, body = _stream(tmp_path, payload, digest)
    assert status == 200 and body == payload
    assert headers[b'x-oneirodex-package-sha256'] == digest.encode()

    status, headers, _ = _stream(tmp_path, payload, digest, resume={b'x-oneirodex-resume': b'1'})
    assert status == 200
    assert headers[b'etag'] == f'"sha256-{digest}"'.encode()
    assert headers[b'x-oneirodex-package-sha256'] == digest.encode()


def test_mismatched_package_is_refused_before_any_bytes(tmp_path):
    status, headers, body = _stream(tmp_path, b'PK\x03\x04swapped', DIGEST)
    assert status == 409
    assert b'published SHA-256' in body and b'PK' not in body
    assert b'x-oneirodex-package-sha256' not in headers
