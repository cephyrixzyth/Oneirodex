"""Apps written for RomM reading this library: a stand-in for such an app, address translation included."""
import asyncio
import base64
import io
import zipfile
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from flask import Flask

from oneirodex.models import Game, GameCollection, GameCollectionItem, Library, User
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.handheld_apps import mount_handheld_apps, translate
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import emulator_saves as saves
from oneirodex.utils import handheld_apps as apps
from oneirodex.utils import login_rate_limit, security
from oneirodex.utils.retroarch_sync import create_device_password
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


def _user(db_session, role='user'):
    uid = str(uuid4())
    row = User(name=f'app_{uid[:8]}', email=f'{uid[:8]}@example.com', role=role, user_id=uid, state=True)
    row.set_password('handheld-apps-password')
    db_session.add(row)
    db_session.flush()
    return row


@pytest.fixture
def world(db_session, tmp_path, monkeypatch):
    monkeypatch.setenv('ENABLE_HANDHELD_APPS', 'true')
    monkeypatch.setattr(saves, '_saves_root', lambda: str(tmp_path / 'saves'))
    monkeypatch.setattr(saves, 'save_sync_enabled', lambda: True)
    monkeypatch.setattr(security, 'get_allowed_base_directories', lambda _app: [str(tmp_path / 'games')])
    login_rate_limit.reset_for_tests()
    root = tmp_path / 'games'
    (root / 'Disc Game' / 'updates').mkdir(parents=True)
    (root / 'Racer (USA).sfc').write_bytes(b'0123456789')
    (root / 'Disc Game' / 'a.bin').write_bytes(b'track one')
    (root / 'Disc Game' / 'b.cue').write_bytes(b'cue')
    (root / 'Disc Game' / 'updates' / 'v2.bin').write_bytes(b'update')
    outside = tmp_path / 'elsewhere.sfc'
    outside.write_bytes(b'secret')
    snes, psx = (Library(name=f'HA_{uuid4().hex[:6]}', platform=system)
                 for system in (LibraryPlatform.SNES, LibraryPlatform.PSX))
    db_session.add_all([snes, psx])
    db_session.flush()

    def game(name, library, path):
        row = Game(uuid=str(uuid4()), name=name, library_uuid=library.uuid, full_disk_path=str(path), size=10)
        db_session.add(row)
        db_session.flush()
        return row

    made = {'racer': game('Zz Racer', snes, root / 'Racer (USA).sfc'), 'disc': game('Zz Disc', psx, root / 'Disc Game'),
            'outside': game('Zz Outside', snes, outside)}
    user = _user(db_session)
    db_session.commit()
    yield user, made
    login_rate_limit.reset_for_tests()


class App:
    """What such an app does: sign in with a name and a password, then ask."""

    def __init__(self, user, password=None):
        flask_app = Flask('handheld-apps-test')
        flask_app.config.update(SECRET_KEY='x')
        native = FastAPI()
        mount_handheld_apps(native, flask_app)

        async def server(scope, receive, send):
            await native(translate(scope) if scope['type'] == 'http' else scope, receive, send)

        self.server = server
        self.password = password or create_device_password(user, 'Vita', 'handheld')[1]
        self.auth = 'Basic ' + base64.b64encode(f'{user.name}:{self.password}'.encode()).decode()

    def ask(self, method, path, *, auth=None, headers=None, **kwargs):
        async def go():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.server), base_url='http://nas:8080') as web:
                return await web.request(method, path, headers={
                    **({'Authorization': auth or self.auth} if auth != '' else {}), **(headers or {})}, **kwargs)
        return asyncio.run(go())


def test_only_a_request_with_a_device_password_is_read_as_an_apps(monkeypatch):
    basic = [(b'authorization', b'Basic ' + base64.b64encode(b'me:secret'))]
    monkeypatch.setenv('ENABLE_HANDHELD_APPS', 'true')
    ours = {'path': '/api/collections', 'headers': [(b'cookie', b'session=x')]}
    assert translate(ours) is ours
    token = {'path': '/api/collections', 'headers': [(b'authorization', b'Bearer gt_12345678_abc')]}
    assert translate(token) is token
    dav = {'path': '/api/retroarch/manifest.server', 'headers': basic}
    assert translate(dav) is dav
    assert translate({'path': '/api/collections/', 'headers': basic})['path'] == '/api/handheld-apps/collections'
    monkeypatch.setenv('ENABLE_HANDHELD_APPS', '')
    off = {'path': '/api/collections', 'headers': basic}
    assert translate(off) is off


def test_signing_in_both_ways(world):
    user, _games = world
    app = App(user)
    assert app.ask('GET', '/api/heartbeat', auth='').json()['SYSTEM']['VERSION'] == apps.INTERFACE_VERSION
    assert app.ask('GET', '/api/users/me').json()['username'] == user.name
    form = {'grant_type': 'password', 'username': user.name, 'password': app.password, 'scope': 'roms.read me.read'}
    token = app.ask('POST', '/api/token', auth='', data=form).json()
    assert token['token_type'] == 'bearer' and token['scope'] == 'me.read roms.read'
    bearer = f"Bearer {token['access_token']}"
    assert app.ask('GET', '/api/users/me', auth=bearer).json()['id'] == user.id
    again = app.ask('POST', '/api/token', auth='', data={'grant_type': 'refresh_token',
                                                        'refresh_token': token['refresh_token']})
    assert again.status_code == 200
    # The account's own password is not accepted: it would step around two-factor sign-in.
    assert App(user, 'handheld-apps-password').ask('GET', '/api/users/me').status_code == 401
    form['password'] = 'handheld-apps-password'
    assert app.ask('POST', '/api/token', auth='', data=form).status_code == 401


def test_systems_games_and_search(world):
    user, games = world
    app = App(user)
    systems = {row['slug']: row for row in app.ask('GET', '/api/platforms').json()}
    assert systems['snes']['rom_count'] >= 2 and systems['psx']['rom_count'] >= 1
    page = app.ask('GET', '/api/roms', params={'search_term': 'zz ', 'platform_ids': systems['snes']['id']}).json()
    # The file outside the allowed folders is not offered.
    assert [row['name'] for row in page['items']] == ['Zz Racer']
    row = page['items'][0]
    assert (row['fs_name'], row['fs_name_no_tags'], row['fs_extension'], row['fs_size_bytes'], row['multi']) == (
        'Racer (USA).sfc', 'Racer', 'sfc', 10, False)
    disc = app.ask('GET', f"/api/roms/{games['disc'].id}").json()
    assert disc['multi'] and [item['file_name'] for item in disc['files']] == ['a.bin', 'b.cue']
    assert app.ask('GET', f"/api/roms/{games['outside'].id}").status_code == 404
    newest = app.ask('GET', '/api/roms', params={'search_term': 'zz', 'order_by': 'name', 'order_dir': 'desc', 'limit': 1})
    assert newest.json()['total'] == 3 and newest.json()['items'][0]['name'] == 'Zz Racer'
    assert app.ask('GET', '/api/roms', params={'platform_ids': 5}).json()['items'] == []
    assert app.ask('DELETE', f"/api/roms/{games['disc'].id}").status_code == 405


def test_files_can_be_resumed_and_a_folder_comes_as_a_zip(world):
    user, games = world
    app, racer, disc = App(user), games['racer'].id, games['disc'].id
    whole = app.ask('GET', f'/api/roms/{racer}/content/Racer%20(USA).sfc')
    assert whole.content == b'0123456789' and whole.headers['content-length'] == '10'
    part = app.ask('GET', f'/api/roms/{racer}/content/x', headers={'Range': 'bytes=4-'})
    assert (part.status_code, part.content) == (206, b'456789')
    folder = app.ask('GET', f'/api/roms/{disc}/content/Disc%20Game')
    with zipfile.ZipFile(io.BytesIO(folder.content)) as archive:
        assert sorted(name.rsplit('/', 1)[-1] for name in archive.namelist()) == ['a.bin', 'b.cue']
    second = app.ask('GET', f'/api/roms/{disc}').json()['files'][1]['id']
    assert app.ask('GET', f'/api/roms/files/{second}/content/b.cue').content == b'cue'
    assert app.ask('GET', f'/api/roms/{disc}/files/content/a.bin').content == b'track one'
    assert app.ask('GET', f'/api/roms/{disc}/content/x', params={'file_ids': second}).content == b'cue'
    assert app.ask('GET', f"/api/roms/{games['outside'].id}/content/elsewhere.sfc").status_code == 404


def test_a_battery_save_is_the_one_the_browser_uses(world, db_session):
    user, games = world
    app, racer = App(user), games['racer']
    assert app.ask('GET', '/api/saves', params={'rom_id': racer.id}).json() == []
    made = app.ask('POST', '/api/saves', params={'rom_id': racer.id, 'emulator': 'snes9x'},
                   files={'saveFile': ('Racer (USA).srm', b'one')})
    assert made.status_code == 200, made.text
    row = made.json()
    assert (row['file_name'], row['file_size_bytes']) == ('Racer (USA).srm', 3)
    kept = saves.list_saves(user.id, racer.uuid)
    assert [(item.slot_name, item.device_name) for item in kept] == [('cloud-sram', 'Vita')]
    assert app.ask('GET', row['download_path']).content == b'one'
    changed = app.ask('PUT', f"/api/saves/{row['id']}", files={'saveFile': ('x.srm', b'two')}).json()
    assert changed['id'] == row['id'] and changed['content_hash'] != row['content_hash']
    # Sending the same bytes again makes no new version.
    app.ask('PUT', f"/api/saves/{row['id']}", files={'saveFile': ('x.srm', b'two')})
    db_session.expire_all()
    assert saves.list_saves(user.id, racer.uuid)[0].revision == 2
    assert app.ask('POST', '/api/saves/delete', json={'saves': [row['id']]}).status_code == 403
    assert app.ask('POST', '/api/saves', params={'rom_id': racer.id}).status_code == 400
    too_big = {'saveFile': ('x.srm', b'x' * (saves.MAX_SAVE_BYTES + 1))}
    assert app.ask('POST', '/api/saves', params={'rom_id': racer.id}, files=too_big).status_code == 400
    stranger = App(_user(db_session))
    assert stranger.ask('GET', f"/api/saves/{row['id']}/content").status_code == 404


def test_collections_show_favorites_and_what_may_be_seen(world, db_session):
    user, games = world
    user.favorites.append(games['racer'])
    other = _user(db_session)
    for name, owner, public in (('Zz Mine', user, False), ('Zz Shared', other, True), ('Zz Hidden', other, False)):
        row = GameCollection(name=name, owner_user_id=owner.id, is_public=public)
        row.items = [GameCollectionItem(game_uuid=games['disc'].uuid, position=0)]
        db_session.add(row)
    db_session.commit()
    app = App(user)
    rows = {row['name']: row for row in app.ask('GET', '/api/collections').json()}
    assert rows['Favorites']['rom_ids'] == [games['racer'].id] and rows['Favorites']['is_favorite']
    assert {'Zz Mine', 'Zz Shared'} <= set(rows) and 'Zz Hidden' not in rows
    page = app.ask('GET', '/api/roms', params={'collection_id': rows['Zz Shared']['id']}).json()
    assert [row['name'] for row in page['items']] == ['Zz Disc']
    assert app.ask('GET', '/api/roms', params={'favorite': 'true'}).json()['total'] == 1
    assert app.ask('GET', '/api/collections/smart').json() == []


def test_a_member_makes_a_password_only_while_it_is_on(world, db_session, monkeypatch):
    user, _games = world
    client = JsonRoutesClient(build_harvest_member_routes, {'user': user, 'kid': _user(db_session, 'child')})
    made = client.request('POST', '/api/me/handheld-apps', as_user='user', json={'name': 'Miyoo'})
    assert made.status_code == 201 and App(user, made.json()['password']).ask('GET', '/api/platforms').status_code == 200
    assert client.request('POST', '/api/me/handheld-apps', as_user='kid', json={}).status_code == 403
    monkeypatch.setenv('ENABLE_HANDHELD_APPS', '')
    assert client.request('GET', '/api/me/handheld-apps', as_user='user').json()['enabled'] is False
    assert client.request('POST', '/api/me/handheld-apps', as_user='user', json={}).status_code == 403
