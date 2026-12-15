"""Handheld custom-firmware sync (INSP-27): manifest and the shell client."""

import json
import os
import shutil
import subprocess
import threading
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest

from oneirodex.platform import LibraryPlatform
from oneirodex.utils import handheld_sync as handheld
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

SCRIPT = Path(__file__).resolve().parent.parent / 'clients' / 'handheld' / 'oneirodex-sync.sh'
GBA = '11111111-1111-1111-1111-111111111111'
SNES = '22222222-2222-2222-2222-222222222222'


def _game(uuid, path, platform):
    return SimpleNamespace(uuid=uuid, full_disk_path=str(path),
                           library=SimpleNamespace(platform=platform))


@pytest.fixture
def library(tmp_path, monkeypatch):
    rom = tmp_path / 'lib' / 'Minish Cap.gba'
    rom.parent.mkdir()
    rom.write_bytes(b'A' * 64)
    zipped = tmp_path / 'lib' / 'Earthbound.zip'
    zipped.write_bytes(b'PK')
    pc = tmp_path / 'lib' / 'setup.exe'
    pc.write_bytes(b'MZ')
    games = [
        _game(GBA, rom, LibraryPlatform.GBA),
        _game(SNES, zipped, LibraryPlatform.SNES),
        _game(str(uuid4()), pc, LibraryPlatform.PCWIN),
        _game(str(uuid4()), tmp_path / 'missing.gba', LibraryPlatform.GBA),
    ]
    save = SimpleNamespace(slot_name='cloud-sram', revision=3,
                           updated_at=datetime(2026, 12, 1, tzinfo=timezone.utc))
    monkeypatch.setattr(handheld, '_games_for_source', lambda user, source: games)
    monkeypatch.setattr('oneirodex.utils.library_acl.user_can_access_game', lambda u, g: True)
    monkeypatch.setattr('oneirodex.utils.emulator_saves.list_saves',
                        lambda uid, guid: [save] if guid == GBA else [])
    return games


def test_manifest_maps_systems_and_skips_the_rest(library):
    rows = handheld.build_manifest(SimpleNamespace(id=1), cfw='knulli')
    assert rows == [
        ('rom', GBA, 64, 'gba/Minish Cap.gba'),
        ('save', GBA, 3, 1796083200),
        ('rom', SNES, 0, 'snes/'),
    ]
    text = handheld.render_manifest(rows, cfw='knulli')
    assert 'layout\tknulli\t/userdata/roms\t/userdata/saves\t1' in text
    with pytest.raises(handheld.HandheldError):
        handheld.build_manifest(SimpleNamespace(id=1), cfw='onionos')


def test_file_names_cannot_break_the_line_format():
    assert handheld._clean('a\tb\nc/d') == 'a b c d'


class FakeServer:
    """Just enough of Oneirodex for the shell client."""

    def __init__(self, manifest):
        self.manifest = manifest
        self.saves = {GBA: (3, b'SERVER-SAVE')}
        self.uploads = []
        self.downloads = []
        self.claims = 0
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def _send(self, status, body, ctype='application/json', headers=None):
                data = body if isinstance(body, bytes) else body.encode()
                self.send_response(status)
                self.send_header('Content-Type', ctype)
                self.send_header('Content-Length', str(len(data)))
                for key, value in (headers or {}).items():
                    self.send_header(key, value)
                self.end_headers()
                self.wfile.write(data)

            def _authed(self):
                return self.headers.get('Authorization') == 'Bearer gt_test_token'

            def do_POST(self):
                length = int(self.headers.get('Content-Length') or 0)
                body = self.rfile.read(length)
                if self.path == '/api/pairing/start':
                    assert json.loads(body)['preset'] == 'handheld'
                    return self._send(200, json.dumps({'ok': True, 'pairing_id': 'p1',
                                                       'code': 'ABCD-EFGH', 'poll_secret': 's1'}))
                if self.path == '/api/pairing/claim':
                    fake.claims += 1
                    if fake.claims < 2:
                        return self._send(200, '{"ok": true, "status": "pending"}')
                    return self._send(200, '{"ok": true, "status": "paired", "token": "gt_test_token"}')
                if not self._authed():
                    return self._send(401, '{}')
                guid = self.path.split('/')[3]
                rev = fake.saves.get(guid, (0, b''))[0] + 1
                fake.uploads.append((guid, body))
                fake.saves[guid] = (rev, b'uploaded')
                return self._send(201, json.dumps({'slot_name': 'cloud-sram', 'revision': rev}))

            def do_GET(self):
                if not self._authed():
                    return self._send(401, '{}')
                if self.path.startswith('/api/handheld/manifest'):
                    return self._send(200, fake.manifest(), 'text/plain')
                if self.path.startswith('/api/downloadrom/'):
                    guid = self.path.rsplit('/', 1)[1]
                    fake.downloads.append(guid)
                    if guid == SNES:
                        return self._send(200, b'S' * 32, 'application/octet-stream',
                                          {'Content-Disposition': 'attachment; filename="Earthbound.sfc"'})
                    return self._send(200, b'A' * 64, 'application/octet-stream')
                if self.path.endswith('/saves/cloud-sram'):
                    guid = self.path.split('/')[3]
                    return self._send(200, fake.saves[guid][1], 'application/octet-stream')
                return self._send(404, '{}')

        self.httpd = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.url = f'http://127.0.0.1:{self.httpd.server_address[1]}'
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()


@pytest.mark.skipif(not (shutil.which('curl') and shutil.which('sh')), reason='needs sh and curl')
def test_shell_client_pairs_copies_roms_and_syncs_saves(tmp_path):
    def manifest():
        rows = [('rom', GBA, 64, 'gba/Minish Cap.gba'), ('rom', SNES, 0, 'snes/')]
        rev = server.saves[GBA][0]
        rows.append(('save', GBA, rev, 1764547200))
        return handheld.render_manifest(rows, cfw='knulli')

    server = FakeServer(manifest)
    device = tmp_path / 'device'
    (device / 'userdata' / 'roms').mkdir(parents=True)
    client = tmp_path / 'client'
    client.mkdir()
    shutil.copy(SCRIPT, client / 'oneirodex-sync.sh')
    (client / 'oneirodex.conf').write_text(f"SERVER='{server.url}/'\n")
    env = {**os.environ, 'ONEIRODEX_ROOT': str(device), 'PAIR_WAIT': '0'}

    def run():
        out = subprocess.run(['sh', str(client / 'oneirodex-sync.sh')], env=env,
                             capture_output=True, text=True, timeout=60)
        assert out.returncode == 0, out.stdout + out.stderr
        return out.stdout

    out = run()
    assert 'enter ABCD-EFGH' in out and 'Paired.' in out
    assert "TOKEN='gt_test_token'" in (client / 'oneirodex.conf').read_text()
    assert (device / 'userdata/roms/gba/Minish Cap.gba').read_bytes() == b'A' * 64
    assert (device / 'userdata/roms/snes/Earthbound.sfc').read_bytes() == b'S' * 32
    srm = device / 'userdata/saves/gba/Minish Cap.srm'
    assert srm.read_bytes() == b'SERVER-SAVE'
    assert '2 games on the handheld, 0 failed; saves up 0, down 1' in out

    # Nothing changed: nothing is fetched again.
    server.downloads.clear()
    out = run()
    assert server.downloads == []
    assert 'saves up 0, down 0, conflicts 0' in out

    # Played on the handheld: the save goes up with the revision it replaced.
    srm.write_bytes(b'HANDHELD-SAVE')
    os.utime(srm, (1800000000, 1800000000))
    out = run()
    assert 'saves up 1, down 0' in out
    guid, body = server.uploads[-1]
    assert guid == GBA and b'HANDHELD-SAVE' in body
    assert b'name="expected_revision"\r\n\r\n3' in body

    # Played in the browser and on the handheld since: keep both.
    server.saves[GBA] = (server.saves[GBA][0] + 1, b'BROWSER-SAVE')
    srm.write_bytes(b'HANDHELD-AGAIN')
    os.utime(srm, (1800000100, 1800000100))
    out = run()
    assert 'conflicts 1' in out
    assert srm.read_bytes() == b'HANDHELD-AGAIN'
    assert (srm.parent / 'Minish Cap.srm.server').read_bytes() == b'BROWSER-SAVE'
    out = run()
    assert 'saves up 0, down 0, conflicts 0' in out


def test_manifest_route_returns_plain_text(db_session, library):
    from oneirodex.models import User
    from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
    from tests.fixtures.json_routes_client import JsonRoutesClient

    uid = str(uuid4())
    member = User(name=f'hh_{uid[:8]}', email=f'hh_{uid[:8]}@example.com', role='user',
                  user_id=uid, state=True)
    member.set_password('handheld-test-password')
    db_session.add(member)
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, {'member': member})
    res = client.request('GET', '/api/handheld/manifest?cfw=muos', as_user='member')
    assert res.status_code == 200, res.text
    assert res.headers['content-type'].startswith('text/plain')
    assert res.text.splitlines()[1] == 'layout\tmuos\t/mnt/mmc/ROMS\t/run/muos/storage/save/file\t0'
    res = client.request('GET', '/api/handheld/manifest?cfw=nope', as_user='member')
    assert res.status_code == 400
