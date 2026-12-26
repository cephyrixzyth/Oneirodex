"""RetroArch Cloud Sync: a stand-in for its client against the WebDAV routes.

``Device`` follows RetroArch 1.22's own rules (tasks/task_cloudsync.c): the
three-way comparison, "anything but 2xx or 404 failed", and a 404's body being
written to disk when there is one.
"""
import asyncio
import base64
import hashlib
from urllib.parse import quote
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from flask import Flask
from sqlalchemy import select

from oneirodex.models import ApiToken, Game, Library, RetroarchFile, User
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.runtime_native.retroarch_dav import mount_retroarch_dav
from oneirodex.utils import emulator_saves as saves
from oneirodex.utils import login_rate_limit
from oneirodex.utils import retroarch_sync as sync
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

SRM = 'saves/Snes9x/Chrono Trigger (USA).srm'


def _user(db_session, name='player', role='user'):
    uid = str(uuid4())
    row = User(name=f'{name}_{uid[:8]}', email=f'{uid[:8]}@example.com', role=role, user_id=uid, state=True)
    row.set_password('retroarch-sync-password')
    db_session.add(row)
    db_session.flush()
    return row


@pytest.fixture
def world(db_session, tmp_path, monkeypatch):
    monkeypatch.setattr(saves, '_saves_root', lambda: str(tmp_path / 'saves'))
    monkeypatch.setattr(saves, 'save_sync_enabled', lambda: True)
    monkeypatch.setenv('RETROARCH_SYNC_DIR', str(tmp_path / 'retroarch'))
    login_rate_limit.reset_for_tests()
    lib = Library(name=f'RA_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add(lib)
    db_session.flush()
    user = _user(db_session)
    game = Game(uuid=str(uuid4()), name='Chrono Trigger', library_uuid=lib.uuid,
                full_disk_path=f'/games/{uuid4().hex}/Chrono Trigger (USA).sfc')
    db_session.add(game)
    db_session.commit()
    yield user, game
    login_rate_limit.reset_for_tests()


class Device:
    def __init__(self, user, name, password=None):
        flask_app = Flask('retroarch-test')
        flask_app.config.update(SECRET_KEY='x')
        self.app = FastAPI()
        mount_retroarch_dav(self.app, flask_app)
        self.password = password or sync.create_device_password(user, name)[1]
        self.files, self.last, self.conflicts, self.failures = {}, {}, [], []

    def call(self, method, path='', content=None, headers=None, password=None):
        auth = base64.b64encode(f'anyone:{password or self.password}'.encode()).decode()

        async def go():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app),
                                         base_url='http://nas:8080') as client:
                return await client.request(method, '/api/retroarch/' + quote(path), content=content,
                                            headers={'Authorization': f'Basic {auth}', **(headers or {})})
        return asyncio.run(go())

    def _hash(self, path):
        return hashlib.md5(self.files[path]).hexdigest() if path in self.files else None

    def _upload(self, path):
        parts = path.split('/')[:-1]
        for i in range(len(parts)):
            assert self.call('MKCOL', '/'.join(parts[:i + 1]) + '/').status_code in (201, 405)
        if self.call('PUT', path, content=self.files[path]).is_success:
            self.last[path] = self._hash(path)
        else:
            self.failures.append(path)

    def _fetch(self, path):
        answer = self.call('GET', path)
        if answer.is_success or (answer.status_code == 404 and answer.content):
            self.files[path] = answer.content
            self.last[path] = self._hash(path)
        else:
            self.failures.append(path)

    def sync(self):
        self.conflicts, self.failures = [], []
        assert self.call('OPTIONS').is_success
        answer = self.call('GET', 'manifest.server')
        assert answer.status_code == 200
        server = {row['path']: row['hash'] for row in answer.json()}
        for path in sorted({*server, *self.files, *self.last}):
            ours, theirs, before = self._hash(path), server.get(path), self.last.get(path)
            if theirs is None:
                if ours is not None:
                    self._upload(path)
            elif ours is None:
                if not theirs:
                    self.last[path] = ''
                elif before in (None, ''):
                    self._fetch(path)
                elif theirs == before:
                    dest = f'http://nas:8080/api/retroarch/deleted/{quote(path)}-261226-120000'
                    assert self.call('MOVE', path, headers={'Destination': dest}).is_success
                    self.last[path] = ''
                else:
                    self.conflicts.append(path)
            elif ours == theirs:
                self.last[path] = ours
            elif before is None or (theirs != before and ours != before):
                self.conflicts.append(path)
            elif ours != before:
                self._upload(path)
            elif theirs:
                self._fetch(path)
            else:
                del self.files[path]
                self.last[path] = ''
        assert self.call('PUT', 'manifest.server', content=b'[]').is_success


def _browser_save(user, game, data):
    import io

    from werkzeug.datastructures import FileStorage
    return saves.store_save(user_id=user.id, game_uuid=game.uuid, slot_name=saves.CLOUD_SRAM_SLOT,
                            file_storage=FileStorage(stream=io.BytesIO(data), filename='cloud.srm'),
                            device_name='Browser')


def _library_bytes(user, game):
    return saves.read_save_bytes(sync._library_save(user.id, game.uuid))


def test_two_devices_and_the_browser_share_one_battery_save(world):
    user, game = world
    deck, phone = Device(user, 'Steam Deck'), Device(user, 'Phone')
    deck.files[SRM] = b'level 1'
    deck.sync()
    phone.sync()
    assert phone.files[SRM] == b'level 1' == _library_bytes(user, game)

    _browser_save(user, game, b'level 2')
    for device in (deck, phone):
        device.sync()
        assert device.files[SRM] == b'level 2'

    phone.files[SRM] = b'level 3'
    phone.sync()
    deck.sync()
    assert deck.files[SRM] == b'level 3' == _library_bytes(user, game)
    assert not deck.conflicts + phone.conflicts + deck.failures + phone.failures
    assert [row['device_name'] for row in saves.save_history(user.id, game.uuid, 'cloud-sram')['generations']] \
        == ['Browser', 'Steam Deck']


def test_a_fresh_device_never_replaces_the_library_save(world):
    user, game = world
    for keep, expected in (('library', b'forty hours'), ('device', b'new game')):
        _browser_save(user, game, b'forty hours')
        device = Device(user, 'New handheld')
        path = f'saves/{keep}/Chrono Trigger (USA).srm'
        device.files[path] = b'new game'
        device.sync()
        assert _library_bytes(user, game) == b'forty hours'
        row = sync._row(user.id, path)
        assert row.link == 'choose'
        waiting = sync.status(user)['waiting']
        assert [item['path'] for item in waiting] == [path]
        sync.choose(user, row.id, keep)
        device.sync()
        assert device.files[path] == expected == _library_bytes(user, game)
        with pytest.raises(sync.SyncError):
            sync.choose(user, row.id, keep)
        sync.delete(user, path)


def test_keeping_both_leaves_them_apart(world):
    user, game = world
    _browser_save(user, game, b'browser run')
    device = Device(user, 'Deck')
    device.files[SRM] = b'deck run'
    device.sync()
    sync.choose(user, sync._row(user.id, SRM).id, 'both')
    device.files[SRM] = b'deck run, later'
    device.sync()
    assert sync.read(user, SRM) == b'deck run, later'
    assert _library_bytes(user, game) == b'browser run'


def test_deleting_on_a_device_reaches_the_others_but_not_the_library(world):
    user, game = world
    deck, phone = Device(user, 'Deck'), Device(user, 'Phone')
    deck.files[SRM] = b'progress'
    deck.files['states/Snes9x/Unknown Game.state1'] = b'state'
    deck.sync()
    phone.sync()
    deck.files.clear()
    deck.sync()
    phone.sync()
    assert phone.files == {}
    assert _library_bytes(user, game) == b'progress'
    deck.files[SRM] = b'started again'
    deck.sync()
    assert sync._row(user.id, SRM).link == 'choose'


def test_a_device_that_was_offline_reports_a_conflict_and_changes_nothing(world):
    user, game = world
    deck, phone = Device(user, 'Deck'), Device(user, 'Phone')
    deck.files[SRM] = b'one'
    deck.sync()
    phone.sync()
    deck.files[SRM], phone.files[SRM] = b'deck two', b'phone two'
    deck.sync()
    phone.sync()
    assert phone.conflicts == [SRM]
    assert _library_bytes(user, game) == b'deck two'


def test_versions_are_kept_and_restored(world, tmp_path):
    user, _game = world
    device, path = Device(user, 'Deck'), 'states/Snes9x/Some Homebrew.state'
    for number in range(sync.KEEP_VERSIONS + 2):
        device.files[path] = f'state {number}'.encode()
        device.sync()
    row = sync._row(user.id, path)
    assert [item.version for item in row.versions] == [7, 6, 5, 4, 3]
    assert len(list((tmp_path / 'retroarch').rglob('*.bin'))) == sync.KEEP_VERSIONS
    sync.restore(user, row.id, 4)
    device.sync()
    assert device.files[path] == b'state 3'
    with pytest.raises(sync.SyncError):
        sync.restore(user, row.id, 1)


@pytest.mark.parametrize('path', [
    'thumbnails/a.png', 'system/bios.bin', 'saves', 'saves/../../etc/passwd', 'saves//x.srm',
    'saves/a\\b.srm', 'saves/a\nb.srm', 'manifest.local', 'saves/' + 'x' * 600,
])
def test_only_tidy_paths_in_known_folders(world, path):
    user, _game = world
    with pytest.raises(sync.SyncError) as refused:
        sync.write(user, path, b'x')
    assert refused.value.status in (400, 403)
    assert sync.status(user)['files'] == 0


def test_sign_in(world, db_session):
    user, _game = world
    device = Device(user, 'Deck')
    denied = device.call('OPTIONS', password='wrong-wrong-wrong-wrong')
    assert denied.status_code == 401 and denied.headers['www-authenticate'].startswith('Basic')
    assert device.call('GET', 'manifest.server', password='retroarch-sync-password').status_code == 401
    assert device.call('OPTIONS', password=device.password.replace('-', '').upper()).status_code == 200
    from oneirodex.utils.api_tokens import generate_api_token
    _row, reader = generate_api_token(user, 'reader', ['read:library'])
    assert device.call('OPTIONS', password=reader).status_code == 401
    token = db_session.execute(select(ApiToken).filter_by(user_id=user.id, name='Deck')).scalars().one()
    assert token.scopes == ['write:saves']
    from oneirodex.utils.api_tokens import revoke_api_token
    revoke_api_token(token.id, user.id)
    assert device.call('OPTIONS').status_code == 401


def test_guessing_is_paused(world):
    user, _game = world
    device = Device(user, 'Deck')
    codes = [device.call('OPTIONS', password='nope').status_code for _ in range(40)]
    assert codes[0] == 401 and codes[-1] == 429


def test_members_do_not_see_each_other(world, db_session):
    user, _game = world
    device = Device(user, 'Deck')
    device.files['saves/secret.srm'] = b'mine'
    device.sync()
    other = Device(_user(db_session, 'other'), 'Other')
    other.sync()
    assert other.files == {}
    missing = other.call('GET', 'saves/secret.srm')
    assert missing.status_code == 404 and missing.content == b''


def test_quota_covers_retroarch_files(world, monkeypatch):
    user, _game = world
    monkeypatch.setattr(saves, 'DEFAULT_USER_SAVE_QUOTA_MB', 1)
    monkeypatch.setattr('oneirodex.utils.runtime_config.get_runtime_config', lambda: {})
    device = Device(user, 'Deck')
    assert device.call('PUT', 'states/a.state', content=b'x' * 700_000).status_code == 201
    assert device.call('PUT', 'states/b.state', content=b'x' * 700_000).status_code == 507


def test_an_ambiguous_name_is_not_matched(world, db_session):
    user, game = world
    db_session.add(Game(uuid=str(uuid4()), name='Copy', library_uuid=game.library_uuid,
                        full_disk_path='/elsewhere/Chrono Trigger (USA).zip'))
    db_session.commit()
    sync.write(user, SRM, b'data')
    assert sync._row(user.id, SRM).game_uuid is None


def test_member_api(world, db_session):
    user, game = world
    stranger = _user(db_session, 'stranger')
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, {'me': user, 'them': stranger})
    made = client.request('POST', '/api/me/retroarch', json={'name': 'Deck'}, as_user='me')
    assert made.status_code == 201
    _browser_save(user, game, b'browser')
    device = Device(user, 'Deck', made.json()['password'])
    device.files[SRM] = b'device'
    device.sync()
    status = client.request('GET', '/api/me/retroarch', as_user='me').json()
    assert (status['files'], status['games'], len(status['waiting'])) == (1, 1, 1)
    line = client.request('GET', f'/api/games/{game.uuid}/save-timeline', as_user='me').json()
    assert [entry['kind'] for entry in line['entries']] == ['retroarch', 'battery']
    choice = line['choices'][0]
    assert (choice['device']['device'], choice['library']['device']) == ('Deck', 'Browser')
    url = f"/api/me/retroarch/files/{choice['file_id']}"
    assert client.request('POST', url, json={'keep': 'device'}, as_user='them').status_code == 409
    assert client.request('POST', url, json={'keep': 'nonsense'}, as_user='me').status_code == 400
    assert client.request('POST', url, json={'keep': 'device'}, as_user='me').status_code == 200
    assert _library_bytes(user, game) == b'device'


def test_deleting_the_account_removes_the_files(world, db_session):
    from oneirodex.utils.user_deletion import _candidate_still_referenced, _user_file_candidates

    user, _game = world
    sync.write(user, 'states/a.state', b'x')
    mine = [item for item in _user_file_candidates(db_session, user) if item[0] == 'retroarch']
    row = db_session.execute(select(RetroarchFile).filter_by(user_id=user.id)).scalars().one()
    assert [item[2] for item in mine] == [f'{user.id}/{row.id}-1.bin']
    assert _candidate_still_referenced(db_session, *mine[0])
    db_session.delete(row)
    db_session.commit()
    assert not _candidate_still_referenced(db_session, *mine[0])
