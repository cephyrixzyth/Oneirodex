"""Noctiflux bridge: signing, path map, the Oneirodex element plugin, and the
send -> poll -> swap round trip against a stand-in Noctiflux."""
from __future__ import annotations

import hashlib
import hmac
import importlib.util
import json
import os
from pathlib import Path
import stat
import sys
import types
from uuid import UUID, uuid4
import zipfile

import pytest

from oneirodex.platform import LibraryPlatform
from oneirodex.utils import noctiflux_bridge as bridge
from oneirodex.utils.noctiflux_client import sign

PLUGIN_DIR = Path(bridge.DATA_DIR) / 'plugin' / 'oneirodex'


def _plugin():
    spec = importlib.util.spec_from_file_location('oneirodex_noctiflux_plugin', PLUGIN_DIR / 'plugin.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class Step:
    def __init__(self, element, file, settings=None, variables=None):
        self.element = element
        self.file = str(file)
        self.settings = settings or {}
        self.variables = variables or {}
        self.lines = []
        self.new_file = None

    def log(self, message):
        self.lines.append(str(message))

    def use_file(self, path):
        self.new_file = os.fspath(path)

    def receipt(self):
        return json.loads(Path(self.new_file).read_text())


def _tool(tmp_path, name, body):
    path = tmp_path / name
    path.write_text(f'#!{sys.executable}\n' + body)
    path.chmod(path.stat().st_mode | stat.S_IEXEC)
    return str(path)


FAKE_CHDMAN = '''
import sys
args = sys.argv[1:]
if args[0] in ('createcd', 'createdvd'):
    out = args[args.index('-o') + 1]
    open(out, 'wb').write(b'MComprHD' + args[0].encode() + b'\\0' * 64)
elif args[0] == 'verify':
    data = open(args[args.index('-i') + 1], 'rb').read(8)
    sys.exit(0 if data == b'MComprHD' else 3)
'''

FAKE_7Z = '''
import sys, zipfile
args = sys.argv[1:]
target = [a[2:] for a in args if a.startswith('-o')][0]
zipfile.ZipFile(args[-1]).extractall(target)
'''


# -- signing and paths ---------------------------------------------------------------

def test_signature_matches_noctiflux_scheme():
    body = b'{"paths":["/a"],"blueprint":"x"}'
    headers = sign('token-1', 'post', '/api/files', body, timestamp=1700000000, nonce='n1')
    message = ':'.join(['POST', '/api/files', '1700000000', 'n1', hashlib.sha256(body).hexdigest()])
    expected = hmac.new(b'token-1', message.encode(), hashlib.sha256).hexdigest()
    assert headers == {'X-Timestamp': '1700000000', 'X-Nonce': 'n1', 'X-Signature': expected}
    empty = sign('token-1', 'GET', '/api/status', b'', timestamp=1, nonce='n2')
    assert empty['X-Signature'] == hmac.new(b'token-1', b'GET:/api/status:1:n2:', hashlib.sha256).hexdigest()


def test_path_map_both_ways_and_refuses_unmapped():
    raw = '/storage/roms=>/media/roms | /storage=>/mnt/user'
    assert bridge.to_remote('/storage/roms/psx/a.cue', raw) == '/media/roms/psx/a.cue'
    assert bridge.to_remote('/storage/other/b.iso', raw) == '/mnt/user/other/b.iso'
    assert bridge.to_local('/media/roms/psx/a.chd.oneirodex-ready', raw) == \
        '/storage/roms/psx/a.chd.oneirodex-ready'
    with pytest.raises(bridge.NoctifluxConfigError):
        bridge.to_remote('/elsewhere/c.iso', raw)
    with pytest.raises(bridge.NoctifluxConfigError):
        bridge.to_local('/nowhere/c.iso', raw)
    # A prefix only matches at a separator.
    with pytest.raises(bridge.NoctifluxConfigError):
        bridge.to_remote('/storage/roms-old/x.iso', '/storage/roms=>/media/roms')
    assert bridge.to_remote('/storage/roms/x.iso', '/storage/roms=>R:\\roms') == 'R:\\roms\\x.iso'
    assert bridge.to_remote('/a/b', '') == '/a/b'


def test_recipe_platform_rules():
    assert bridge.recipe_applies('chd', 'PSX')
    assert not bridge.recipe_applies('chd', 'NGC')
    assert bridge.recipe_applies('rvz', 'WII') and not bridge.recipe_applies('rvz', 'PSX')
    assert not bridge.recipe_applies('download', 'PSX')
    # Every platform a recipe names has to exist, or the rule silently does nothing.
    for recipe in bridge.RECIPES.values():
        for name in (*recipe.get('platforms_only', ()), *recipe.get('platforms_excluded', ())):
            assert name in LibraryPlatform.__members__
    assert bridge.media_for('PS2') == 'dvd' and bridge.media_for('PSX') == 'cd'


def test_starter_pack_files_are_complete():
    plugin = json.loads((PLUGIN_DIR / 'plugin.json').read_text())
    elements = {row['id'] for row in plugin['elements']}
    module = _plugin()
    for key, recipe in bridge.RECIPES.items():
        doc = bridge.starter_blueprint(key)
        assert doc['format'] == 'noctiflux.blueprint'
        assert [s['element'] for s in doc['steps']] == ['file.input', recipe['element']]
        # Noctiflux refuses a blueprint whose step ids are not UUIDs.
        first, second = (str(UUID(s['id'])) for s in doc['steps'])
        assert first != second and doc['steps'][0]['routes'] == {'Done': second}
        assert recipe['element'] in elements
        assert callable(getattr(module, recipe['element'].split('.', 1)[1]))
    with zipfile.ZipFile(__import__('io').BytesIO(bridge.plugin_archive())) as archive:
        names = set(archive.namelist())
    assert 'oneirodex-noctiflux/plugin/oneirodex/plugin.py' in names
    assert 'oneirodex-noctiflux/docker-mods/oneirodex-tools.sh' in names
    assert 'oneirodex-noctiflux/docker-mods/oneirodex-dolphin.sh' in names


# -- the element plugin ----------------------------------------------------------------

def test_disc_to_chd_writes_ready_file_and_receipt(tmp_path):
    plugin = _plugin()
    chdman = _tool(tmp_path, 'chdman', FAKE_CHDMAN)
    games = tmp_path / 'games'
    games.mkdir()
    (games / 'Game (Track 1).bin').write_bytes(b'x' * 100)
    (games / 'Game (Track 2).bin').write_bytes(b'y' * 50)
    cue = games / 'Game.cue'
    cue.write_text('FILE "Game (Track 1).bin" BINARY\n  TRACK 01 MODE2/2352\n'
                   'FILE "Game (Track 2).bin" BINARY\n  TRACK 02 AUDIO\n')
    step = Step('oneirodex.disc_to_chd', cue, {'chdman': chdman, 'media': 'auto', 'verify': True},
                {'oneirodex.job': 'job-1', 'oneirodex.recipe': 'chd', 'oneirodex.media': 'cd'})
    assert plugin.disc_to_chd(step) == 'Converted'
    receipt = step.receipt()
    assert receipt['format'] == 'oneirodex.noctiflux-receipt' and receipt['job'] == 'job-1'
    assert receipt['output'] == str(games / 'Game.chd.oneirodex-ready')
    assert receipt['final_name'] == 'Game.chd'
    assert receipt['bytes_before'] == cue.stat().st_size + 150
    assert (games / 'Game.chd.oneirodex-ready').read_bytes().startswith(b'MComprHDcreatecd')
    assert cue.exists() and not (games / 'Game.chd').exists()

    # A result left by a cancelled job is made again; a finished file is not.
    leftover = games / 'Game.chd.oneirodex-ready'
    leftover.write_bytes(b'stale')
    assert plugin.disc_to_chd(Step('oneirodex.disc_to_chd', cue, {'chdman': chdman})) == 'Converted'
    assert leftover.read_bytes().startswith(b'MComprHD')
    leftover.rename(games / 'Game.chd')
    again = Step('oneirodex.disc_to_chd', cue, {'chdman': chdman})
    assert plugin.disc_to_chd(again) == 'Skipped'
    assert 'already exists' in again.receipt()['skipped']


def test_disc_to_chd_uses_dvd_for_ps2_and_skips_other_files(tmp_path):
    plugin = _plugin()
    chdman = _tool(tmp_path, 'chdman', FAKE_CHDMAN)
    iso = tmp_path / 'Disc.iso'
    iso.write_bytes(b'\0' * 2048)
    step = Step('oneirodex.disc_to_chd', iso, {'chdman': chdman}, {'oneirodex.media': 'dvd'})
    assert plugin.disc_to_chd(step) == 'Converted'
    assert (tmp_path / 'Disc.chd.oneirodex-ready').read_bytes().startswith(b'MComprHDcreatedvd')
    rom = tmp_path / 'Game.nes'
    rom.write_bytes(b'NES')
    skipped = Step('oneirodex.disc_to_chd', rom, {'chdman': chdman})
    assert plugin.disc_to_chd(skipped) == 'Skipped'


def test_elements_use_the_original_not_the_working_copy(tmp_path):
    """Noctiflux hands a step a private copy with no extension, and only takes a
    new working file from that copy's own folder."""
    plugin = _plugin()
    chdman = _tool(tmp_path, 'chdman', FAKE_CHDMAN)
    games, work = tmp_path / 'games', tmp_path / 'work'
    games.mkdir()
    work.mkdir()
    iso = games / 'Disc.iso'
    iso.write_bytes(b'\0' * 2048)
    copy = work / 'step-1'
    copy.write_bytes(iso.read_bytes())
    variables = {'file.original.path': str(iso), 'oneirodex.media': 'cd'}
    step = Step('oneirodex.disc_to_chd', copy, {'chdman': chdman}, variables)
    assert plugin.disc_to_chd(step) == 'Converted'
    assert (games / 'Disc.chd.oneirodex-ready').is_file()
    assert Path(step.new_file).parent == work
    assert step.receipt()['source'] == str(iso)
    assert sorted(p.name for p in games.iterdir()) == ['Disc.chd.oneirodex-ready', 'Disc.iso']

    gone = Step('oneirodex.disc_to_chd', copy, {'chdman': chdman},
                {'file.original.path': str(games / 'Missing.iso')})
    with pytest.raises(plugin.ToolFailed, match='can see'):
        plugin.disc_to_chd(gone)


def test_missing_tool_fails_without_leaving_a_part_file(tmp_path):
    plugin = _plugin()
    iso = tmp_path / 'Disc.iso'
    iso.write_bytes(b'\0' * 10)
    step = Step('oneirodex.disc_to_chd', iso, {'chdman': str(tmp_path / 'nope')})
    with pytest.raises(plugin.ToolFailed, match='not installed'):
        plugin.disc_to_chd(step)
    assert not list(tmp_path.glob('*.oneirodex-part'))


def test_repack_and_unpack_download(tmp_path):
    plugin = _plugin()
    seven = _tool(tmp_path, '7z', FAKE_7Z)
    archive = tmp_path / 'Game.7z'
    with zipfile.ZipFile(archive, 'w') as out:  # the fake 7z reads zips
        out.writestr('Game.sfc', b'rom' * 10)
    step = Step('oneirodex.repack_zip', archive, {'seven_zip': seven})
    assert plugin.repack_zip(step) == 'Repacked'
    with zipfile.ZipFile(tmp_path / 'Game.zip.oneirodex-ready') as made:
        assert made.namelist() == ['Game.sfc']

    download = tmp_path / 'download'
    download.mkdir()
    with zipfile.ZipFile(download / 'Release.zip', 'w') as out:
        out.writestr('Game.cue', 'FILE "Game.bin" BINARY')
        out.writestr('Game.bin', b'data')
        out.writestr('readme.txt', 'drop me')
    (download / 'release.nfo').write_text('drop me too')
    (download / 'Bonus.pdf').write_bytes(b'%PDF')
    library = tmp_path / 'library'
    library.mkdir()
    step = Step('oneirodex.unpack_download', download / 'Release.zip', {'seven_zip': seven,
                'drop_patterns': ['*.nfo', '*.txt']},
                {'oneirodex.content': str(download), 'oneirodex.destination': str(library),
                 'oneirodex.name': 'Game (USA)', 'oneirodex.job': 'j2'})
    assert plugin.unpack_download(step) == 'Delivered'
    delivered = library / 'Game (USA)'
    assert sorted(p.name for p in delivered.iterdir()) == ['Bonus.pdf', 'Game.bin', 'Game.cue']
    assert step.receipt()['outputs'] == [str(delivered)]
    assert not list(library.glob('.oneirodex-incoming-*'))


def test_first_archive_part_detection():
    plugin = _plugin()
    first = [n for n in ['a.part1.rar', 'a.part01.rar', 'a.part2.rar', 'b.7z.001', 'b.7z.002', 'c.rar', 'd.zip']
             if plugin._first_part(Path(n))]
    assert first == ['a.part1.rar', 'a.part01.rar', 'b.7z.001', 'c.rar', 'd.zip']


# -- round trip with the database ------------------------------------------------------

class FakeNoctiflux:
    def __init__(self, plugin, tmp_path):
        self.plugin = plugin
        self.records = {}
        self.forgotten = []
        self.submitted = []
        self.chdman = _tool(tmp_path, 'chdman', FAKE_CHDMAN)

    def submit(self, paths, blueprint, variables=None):
        self.submitted.append((paths, blueprint, variables))
        for path in paths:
            identifier = str(uuid4())
            self.records[identifier] = {'id': identifier, 'path': path, 'status': 'queued',
                                        'variables': dict(variables or {}), 'blueprint': blueprint}

    def run_all(self):
        for record in self.records.values():
            step = Step('oneirodex.disc_to_chd', record['path'], {'chdman': self.chdman},
                        record['variables'])
            self.plugin.disc_to_chd(step)
            record['receipt'] = Path(step.new_file).read_bytes()
            record['status'] = 'done'

    def search(self, path, limit=20):
        return [r for r in self.records.values() if r['path'] == path][:limit]

    def file(self, file_id):
        return self.records[file_id]

    def download(self, file_id):
        return self.records[file_id]['receipt']

    def forget(self, ids):
        self.forgotten.extend(ids)


@pytest.fixture
def psx_game(db_session, tmp_path, monkeypatch, reusable_secret_keyring):
    from oneirodex.models import Game, Library
    from oneirodex.platform import LibraryPlatform
    from oneirodex.utils import noctiflux_jobs

    root = tmp_path / 'roms'
    folder = root / 'Game'
    folder.mkdir(parents=True)
    (folder / 'Game.bin').write_bytes(b'z' * 4096)
    (folder / 'Game.cue').write_text('FILE "Game.bin" BINARY\n  TRACK 01 MODE2/2352\n')
    (folder / 'Game.m3u').write_text('Game.cue\n')
    keep = tmp_path / 'originals'
    keep.mkdir()
    library = Library(name=f'PSX_{uuid4().hex[:6]}', platform=LibraryPlatform.PSX, last_scan_folder=str(root))
    db_session.add(library)
    db_session.flush()
    game = Game(uuid=str(uuid4()), name='Noctiflux Game', library_uuid=library.uuid,
                full_disk_path=str(folder / 'Game.cue'), file_sha1='a' * 40, size=4200)
    db_session.add(game)
    db_session.commit()
    monkeypatch.setattr(noctiflux_jobs, '_allowed_bases', lambda: [str(tmp_path)])
    bridge.save_settings({'enabled': True, 'url': 'http://noctiflux.test:8787', 'token': 'secret-token',
                          'originals': 'keep', 'originals_dir': str(keep),
                          'recipes': {'chd': 'bp-chd'}})
    return game, folder, keep


def test_settings_hide_the_token_and_keep_it_on_mask(psx_game):
    shown = bridge.public_settings()
    assert shown['token_configured'] and 'token' not in shown and shown['ready']
    bridge.save_settings({'token': bridge.TOKEN_MASK})
    assert bridge.settings()['token'] == 'secret-token'
    with pytest.raises(bridge.NoctifluxConfigError, match='library folder'):
        bridge.save_settings({'originals_dir': str(Path(psx_game[1]))})


def test_send_poll_and_swap_keeps_originals(psx_game, monkeypatch, tmp_path, db_session):
    from oneirodex.models import Game, NoctifluxJob
    from oneirodex.utils import noctiflux_jobs

    game, folder, keep = psx_game
    fake = FakeNoctiflux(_plugin(), tmp_path)
    monkeypatch.setattr(bridge, 'client', lambda current=None: fake)

    assert [r['key'] for r in noctiflux_jobs.recipes_for_game(game) if r['ready']] == ['chd']
    jobs = noctiflux_jobs.send_game(game.uuid, 'chd')
    assert len(jobs) == 1 and jobs[0]['status'] == 'sent'
    paths, blueprint, variables = fake.submitted[0]
    assert paths == [str(folder / 'Game.cue')] and blueprint == 'bp-chd'
    assert variables['oneirodex.media'] == 'cd' and variables['oneirodex.job'] == jobs[0]['uuid']
    with pytest.raises(noctiflux_jobs.NoctifluxJobError, match='already with Noctiflux'):
        noctiflux_jobs.send_game(game.uuid, 'chd')

    assert noctiflux_jobs.poll_jobs()['done'] == 0  # still queued in Noctiflux
    fake.run_all()
    assert noctiflux_jobs.poll_jobs()['done'] == 1

    db_session.expire_all()
    job = db_session.query(NoctifluxJob).one()
    assert job.status == 'done', job.message
    assert job.output_path == str(folder / 'Game.chd')
    assert sorted(p.name for p in folder.iterdir()) == ['Game.chd', 'Game.m3u']
    assert (folder / 'Game.m3u').read_text().strip() == 'Game.chd'
    assert sorted(p.name for p in (keep / job.uuid).iterdir()) == ['Game.bin', 'Game.cue']
    refreshed = db_session.get(Game, game.id)
    assert refreshed.full_disk_path == str(folder / 'Game.chd')
    assert refreshed.file_sha1 == 'a' * 40  # identity kept
    assert job.source_hashes['sha1'] == 'a' * 40
    assert fake.forgotten == [job.noctiflux_file_id]
    assert noctiflux_jobs.summary()['converted'] == 1


def test_swap_waits_while_someone_plays(psx_game, monkeypatch, tmp_path, db_session):
    from datetime import datetime, timezone
    from oneirodex.models import NoctifluxJob, PlaySession, User
    from oneirodex.utils import noctiflux_jobs

    game, folder, _keep = psx_game
    player = User(name=f'p_{uuid4().hex[:8]}', email=f'p_{uuid4().hex[:8]}@example.com',
                  role='user', user_id=str(uuid4()), state=True)
    player.set_password('noctiflux-test-password')
    db_session.add(player)
    db_session.flush()
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    db_session.add(PlaySession(user_id=player.id, game_uuid=game.uuid, started_at=now,
                               last_heartbeat_at=now, status='active'))
    db_session.commit()
    fake = FakeNoctiflux(_plugin(), tmp_path)
    monkeypatch.setattr(bridge, 'client', lambda current=None: fake)
    noctiflux_jobs.send_game(game.uuid, 'chd')
    fake.run_all()
    noctiflux_jobs.poll_jobs()
    db_session.expire_all()
    job = db_session.query(NoctifluxJob).one()
    assert job.status == 'finishing'
    assert (folder / 'Game.cue').exists() and (folder / 'Game.chd.oneirodex-ready').exists()


def test_bad_receipt_location_fails_without_touching_files(psx_game, monkeypatch, tmp_path, db_session):
    from oneirodex.models import NoctifluxJob
    from oneirodex.utils import noctiflux_jobs

    game, folder, _keep = psx_game
    fake = FakeNoctiflux(_plugin(), tmp_path)
    monkeypatch.setattr(bridge, 'client', lambda current=None: fake)
    noctiflux_jobs.send_game(game.uuid, 'chd')
    fake.run_all()
    record = next(iter(fake.records.values()))
    receipt = json.loads(record['receipt'])
    stray = tmp_path / 'Game.chd.oneirodex-ready'
    stray.write_bytes(b'MComprHD')
    receipt['output'] = str(stray)
    record['receipt'] = json.dumps(receipt).encode()
    noctiflux_jobs.poll_jobs()
    db_session.expire_all()
    job = db_session.query(NoctifluxJob).one()
    assert job.status == 'failed' and 'same folder' in job.message
    assert (folder / 'Game.cue').exists() and not (folder / 'Game.chd').exists()


def test_keep_mode_needs_an_originals_folder(psx_game):
    from oneirodex.utils import noctiflux_jobs

    game, _folder, _keep = psx_game
    bridge.save_settings({'originals_dir': ''})
    with pytest.raises(noctiflux_jobs.NoctifluxJobError, match='originals folder'):
        noctiflux_jobs.send_game(game.uuid, 'chd')


def test_admin_routes(psx_game, db_session, monkeypatch, tmp_path):
    from oneirodex.models import User
    from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
    from tests.fixtures.json_routes_client import JsonRoutesClient

    def member(role):
        row = User(name=f'{role}_{uuid4().hex[:8]}', email=f'{role}_{uuid4().hex[:8]}@example.com',
                   role=role, user_id=str(uuid4()), state=True)
        row.set_password('noctiflux-route-password')
        db_session.add(row)
        db_session.flush()
        return row

    admin, user = member('admin'), member('user')
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, {'admin': admin, 'user': user})
    assert client.request('GET', '/api/admin/noctiflux', as_user='user').status_code == 403
    body = client.request('GET', '/api/admin/noctiflux', as_user='admin').json()
    assert body['settings']['token_configured'] and 'token' not in body['settings']
    game = psx_game[0]
    info = client.request('GET', f'/api/admin/noctiflux/games/{game.uuid}', as_user='admin').json()
    assert info['ready'] and info['recipes'][0]['key'] == 'chd'
    fake = FakeNoctiflux(_plugin(), tmp_path)
    monkeypatch.setattr(bridge, 'client', lambda current=None: fake)
    sent = client.request('POST', f'/api/admin/noctiflux/games/{game.uuid}', as_user='admin',
                          json={'recipe': 'chd'})
    assert sent.status_code == 201, sent.text
    bad = client.request('POST', f'/api/admin/noctiflux/games/{game.uuid}', as_user='admin',
                         json={'recipe': 'nope'})
    assert bad.status_code == 400
    plugin = client.request('GET', '/api/admin/noctiflux/plugin.zip', as_user='admin')
    assert plugin.status_code == 200 and plugin.content[:2] == b'PK'
