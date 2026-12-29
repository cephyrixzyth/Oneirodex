"""A member's own arcade: rooms, cabinets that place themselves, own files and the cabinet check."""

import zipfile
from io import BytesIO
from uuid import uuid4

import pytest

from oneirodex.models import ArcadeFile, ArcadeRoom, Game, Library, User
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import arcade_files, arcade_rooms
from oneirodex.utils.static_files import library_access
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


@pytest.fixture
def world(db_session, tmp_path, monkeypatch):
    monkeypatch.setattr('oneirodex.utils.browser_player.available_engines', lambda: ('webretro', 'emulatorjs'))
    monkeypatch.setattr('oneirodex.utils.security.get_allowed_base_directories', lambda *_a, **_k: [str(tmp_path)])
    monkeypatch.setattr('oneirodex.utils.emulator_bios.bios_root', lambda: str(tmp_path / 'firmware'))
    monkeypatch.setattr(arcade_files, '_folder', lambda: tmp_path / 'arcade')
    tag = uuid4().hex[:6]
    libs = {key: Library(name=f'{key}_{tag}', platform=LibraryPlatform[key]) for key in ('ARCADE', 'NES', 'PS2')}
    db_session.add_all(libs.values())
    users = {}
    for name in ('owner', 'other'):
        users[name] = User(name=f'{name}_{tag}', email=f'{name}_{tag}@example.com', role='user',
                           user_id=str(uuid4()), state=True)
        users[name].set_password('arcade-test-password')
    db_session.add_all(users.values())
    db_session.flush()
    games = {}
    for name, platform, file in (('Alpha', 'ARCADE', 'alpha.zip'), ('Beta', 'ARCADE', 'Beta (US).zip'),
                                 ('Gamma', 'NES', 'gamma.nes'), ('Delta', 'PS2', 'delta.iso')):
        path = tmp_path / platform / file
        path.parent.mkdir(exist_ok=True)
        with zipfile.ZipFile(path, 'w') as archive:
            archive.writestr('program.bin', name)
        games[name] = Game(uuid=str(uuid4()), name=f'{name} {tag}', library_uuid=libs[platform].uuid,
                           full_disk_path=str(path))
    db_session.add_all(games.values())
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, users)

    def call(method, path, body=None, user='owner', **kwargs):
        return client.request(method, '/api/arcade' + path, as_user=user, json=body, **kwargs)
    return {'call': call, 'games': games, 'libs': libs, 'users': users, 'folder': tmp_path}


def _room(world, **body):
    answer = world['call']('POST', '/rooms', body)
    assert answer.status_code == 201, answer.text
    return answer.json()['room']


def _png():
    from PIL import Image

    out = BytesIO()
    Image.new('RGBA', (3000, 40), (255, 0, 0, 0)).save(out, 'PNG')
    return out.getvalue()


def test_a_cabinet_keeps_what_was_chosen_for_it(world):
    call, games = world['call'], world['games']
    room = _room(world, name='Back room', look='ocean')
    picture = call('POST', '/files?name=my_side.png', content=_png()).json()['file']
    assert (picture['kind'], picture['title']) == ('picture', 'my side')
    cabinet = {'spot': 3, 'number': 42, 'shape': 'cocktail', 'style': 'burst', 'color': '#FF8800', 'finish': 'wood',
               'glass': 'none', 'marquee': 'bulbs', 'picture': 'mask', 'panel': 'two', 'four_way': True,
               'buttons': [0, 8, -1, 9, 10, 11], 'side': picture['id'], 'nonsense': 1,
               'games': [{'uuid': games['Alpha'].uuid, 'core': 'mame2003'}, {'uuid': games['Gamma'].uuid}]}
    saved = call('PUT', f"/rooms/{room['id']}", {'revision': room['revision'], 'cabinets': [cabinet]})
    assert saved.status_code == 200, saved.text
    kept = saved.json()['room']['cabinets'][0]
    assert [game['core'] for game in kept.pop('games')] == ['mame2003', '']
    assert kept == {key: value for key, value in {**cabinet, 'color': '#ff8800'}.items()
                    if key not in ('games', 'nonsense')}
    # A second device that still has the old room does not undo this.
    late = call('PUT', f"/rooms/{room['id']}", {'revision': room['revision'], 'cabinets': []})
    assert late.status_code == 409
    assert len(call('GET', f"/rooms/{room['id']}").json()['room']['cabinets']) == 1
    # The rooms and files of one member are not there for another.
    assert call('GET', f"/rooms/{room['id']}", user='other').status_code == 404
    assert call('GET', f"/files/{picture['id']}/content", user='other').status_code == 404
    assert call('GET', '/rooms', user='other').json()['rooms'] == []


@pytest.mark.parametrize('change', [
    {'spot': 24}, {'spot': True}, {'shape': 'pyramid'}, {'color': 'red'}, {'number': 0}, {'side': 999_999_999_999},
    {'games': []}, {'games': [{'uuid': 'nope'}]}, {'games': 'DELTA'}, {'buttons': [99] * 6}, {'buttons': [0]},
])
def test_nonsense_is_refused(world, change):
    room = _room(world)
    if change.get('games') == 'DELTA':
        change = {'games': [{'uuid': world['games']['Delta'].uuid}]}
    cabinet = {'spot': 0, 'games': [{'uuid': world['games']['Alpha'].uuid}], **change}
    answer = world['call']('PUT', f"/rooms/{room['id']}", {'revision': 1, 'cabinets': [cabinet]})
    assert answer.status_code == 400, answer.text


def test_two_cabinets_do_not_share_a_spot(world):
    room = _room(world)
    cabinet = {'spot': 0, 'games': [{'uuid': world['games']['Alpha'].uuid}]}
    assert world['call']('PUT', f"/rooms/{room['id']}",
                         {'revision': 1, 'cabinets': [cabinet, cabinet]}).status_code == 400


def test_new_games_get_a_cabinet_and_removed_ones_stay_away(world, db_session, monkeypatch):
    call, games = world['call'], world['games']
    mine = {game.uuid for game in games.values()}
    room = _room(world, name='Classics', fill='arcade')

    def spots(room_id):
        cabinets = call('GET', f'/rooms/{room_id}').json()['room']['cabinets']
        return {cabinet['games'][0]['uuid']: cabinet['spot'] for cabinet in cabinets
                if cabinet['games'][0]['uuid'] in mine}
    placed = spots(room['id'])
    assert set(placed) == {games['Alpha'].uuid, games['Beta'].uuid}
    now = call('GET', f"/rooms/{room['id']}").json()['room']
    left = [cabinet for cabinet in now['cabinets'] if cabinet['games'][0]['uuid'] != games['Alpha'].uuid]
    call('PUT', f"/rooms/{room['id']}", {'revision': now['revision'], 'cabinets': left})
    monkeypatch.setattr(arcade_rooms, 'SPOTS', len(left))
    new = Game(uuid=str(uuid4()), name='Epsilon', library_uuid=world['libs']['ARCADE'].uuid,
               full_disk_path=str(world['folder'] / 'ARCADE' / 'epsilon.zip'))
    db_session.add(new)
    db_session.commit()
    rooms = call('GET', '/rooms').json()['rooms']
    # The first room is full, so the next one was built behind it.
    assert [item['name'] for item in rooms] == ['Classics', 'Classics 2']
    everywhere = [cabinet['games'][0]['uuid'] for item in rooms
                  for cabinet in call('GET', f"/rooms/{item['id']}").json()['room']['cabinets']]
    assert new.uuid in everywhere and games['Alpha'].uuid not in everywhere
    assert len(everywhere) == len(set(everywhere))


def test_rooms_move_along_their_floor(world):
    call = world['call']
    first, second = _room(world, name='One'), _room(world, name='Two')
    up = _room(world, name='Upstairs', floor=2)
    names = [room['name'] for room in call('POST', f"/rooms/{second['id']}/move", {'step': -1}).json()['rooms']]
    assert names == ['Two', 'One', 'Upstairs']
    assert call('POST', f"/rooms/{up['id']}/move", {'step': 5}).status_code == 400
    assert call('DELETE', f"/rooms/{first['id']}").status_code == 200
    assert len(call('GET', '/rooms').json()['rooms']) == 2


def test_own_files(world, db_session):
    call = world['call']
    small = call('POST', '/files?name=bezel.png', content=_png()).json()['file']
    served = call('GET', f"/files/{small['id']}/content")
    assert served.headers['content-type'] == 'image/webp' and served.headers['x-content-type-options'] == 'nosniff'
    from PIL import Image
    with Image.open(BytesIO(served.content)) as picture:
        assert picture.width == 1024 and picture.mode == 'RGBA'
    clip = call('POST', '/files?name=clip.mp4', content=b'\0\0\0\x18ftypmp42' + b'\0' * 100).json()['file']
    part = call('GET', f"/files/{clip['id']}/content", headers={'Range': 'bytes=4-7'})
    assert (part.status_code, part.content) == (206, b'ftyp')
    assert call('POST', '/files?name=page.html', content=b'<html><script>').status_code == 400
    assert call('POST', '/files?name=broken.png', content=b'\x89PNG\r\n\x1a\nbroken').status_code == 400
    room = _room(world)
    assert call('PUT', f"/rooms/{room['id']}", {'revision': 1, 'music_id': clip['id']}).status_code == 400
    # A clip is not a picture for the side of a cabinet.
    cabinet = {'spot': 0, 'games': [{'uuid': world['games']['Alpha'].uuid}], 'side': clip['id']}
    assert call('PUT', f"/rooms/{room['id']}", {'revision': 1, 'cabinets': [cabinet]}).status_code == 400
    path = arcade_files.path_of(db_session.get(ArcadeFile, clip['id']))
    assert path.is_file()
    assert call('DELETE', f"/files/{clip['id']}").status_code == 200
    assert not path.exists()
    assert library_access('/static/library/arcade/' + path.name) == 'private'


def test_the_check_says_what_is_wrong(world):
    def states(name):
        answer = world['call']('GET', f"/games/{world['games'][name].uuid}/check").json()
        return [(line['state'], line['title']) for line in answer['checks']]
    assert ('good', 'The set opens and holds 1 files') in states('Alpha')
    assert ('bad', 'The set does not have its own short name') in states('Beta')
    (world['folder'] / 'ARCADE' / 'alpha.zip').write_bytes(b'PK broken')
    assert ('bad', 'The set cannot be opened') in states('Alpha')
    (world['folder'] / 'ARCADE' / 'alpha.zip').unlink()
    assert ('bad', 'The game file is missing on the server') in states('Alpha')
    (world['folder'] / 'NES' / 'gamma.nes').unlink()
    assert ('bad', 'The game file is missing on the server') in states('Gamma')


def test_a_quiet_cabinet_shows_pictures_or_nothing(world):
    answer = world['call']('GET', f"/games/{world['games']['Alpha'].uuid}/attract").json()
    assert answer['clip'] is None and answer['pictures'] == []


def test_a_member_who_leaves_takes_the_arcade_along(world, db_session):
    _room(world)
    world['call']('POST', '/files?name=a.png', content=_png())
    db_session.delete(world['users']['owner'])
    db_session.commit()
    assert db_session.query(ArcadeRoom).count() == 0
    assert db_session.query(ArcadeFile).count() == 0


def test_a_den_starts_furnished_and_keeps_where_things_lie(world):
    call, games = world['call'], world['games']
    room = _room(world, name='Den', kind='den', fill='all')
    assert (room['kind'], room['look'], room['fill'], room['cabinets']) == ('den', 'home', '', [])
    kinds = [thing['kind'] for thing in room['things']]
    assert {'tube_tv', 'console', 'shelf', 'couch', 'bin'} <= set(kinds)
    # What a new den holds passes the same check as what is sent.
    picture = call('POST', '/files?name=label.png', content=_png()).json()['file']
    things = [*room['things'], {'id': 'cart1', 'kind': 'media', 'at': [1, 0.5, -1], 'turn': [0, 0.7, 0, 0.7],
                                'game': {'uuid': games['Gamma'].uuid}, 'file': picture['id'], 'frozen': True}]
    saved = call('PUT', f"/rooms/{room['id']}", {'revision': room['revision'], 'things': things,
                                                 'paper': {'wall': picture['id'], 'floor': 999_999}})
    assert saved.status_code == 200, saved.text
    after = saved.json()['room']
    cart = after['things'][-1]
    assert cart['game']['name'] == games['Gamma'].name
    assert (cart['turn'], cart['frozen'], cart['file']) == ([0, 0.7071, 0, 0.7071], True, picture['id'])
    assert after['paper'] == {'wall': picture['id']}


@pytest.mark.parametrize('change', [
    {'kind': 'tank'}, {'at': [0, 0]}, {'at': [0, 99, 0]}, {'at': [0, True, 0]}, {'turn': [0, 0, 0, 0]}, {'id': 'A b'},
    {'platform': 'PS2'}, {'platform': ''}, {'volume': 3}, {'color': 'red'}, {'game': {'uuid': 'nope'}},
])
def test_a_den_refuses_nonsense(world, change):
    room = _room(world, kind='den')
    thing = {'id': 'c1', 'kind': 'console', 'at': [0, 0, 0], 'platform': 'NES', **change}
    answer = world['call']('PUT', f"/rooms/{room['id']}", {'revision': 1, 'things': [thing]})
    assert answer.status_code == 400, answer.text


def test_a_room_can_be_kept_and_built_again(world):
    call, games = world['call'], world['games']
    room = _room(world, name='Den', kind='den')
    path = f"/rooms/{room['id']}"
    one = [{'id': 'cart1', 'kind': 'media', 'at': [1, 0, 0], 'game': {'uuid': games['Gamma'].uuid}}]
    room = call('PUT', path, {'revision': 1, 'things': one}).json()['room']
    kept = call('POST', '/layouts', {'room_id': room['id'], 'name': 'One cart',
                                     'picture': 'data:image/webp;base64,AAAA'}).json()['layout']
    assert call('POST', '/layouts', {'room_id': room['id'], 'picture': 'javascript:1'}).status_code == 400
    room = call('PUT', path, {'revision': room['revision'], 'things': []}).json()['room']
    layout = f"/layouts/{kept['id']}"
    assert call('POST', layout, {'room_id': room['id'], 'revision': 1}).status_code == 409
    back = call('POST', layout, {'room_id': room['id'], 'revision': room['revision']}).json()['room']
    assert [thing['id'] for thing in back['things']] == ['cart1']
    new = call('POST', layout, {}).json()['room']
    assert new['id'] != room['id'] and new['name'] == 'One cart' and len(new['things']) == 1
    # Kept rooms belong to one member.
    assert call('GET', '/layouts', user='other').json()['layouts'] == []
    assert call('POST', layout, {}, user='other').status_code == 404
    assert call('DELETE', layout, user='other').status_code == 404
    assert call('DELETE', layout).status_code == 200


def test_systems_and_games_of_one_system(world):
    call, games = world['call'], world['games']
    systems = {item['platform']: item for item in call('GET', '/systems').json()['systems']}
    assert systems['NES']['games'] >= 1 and systems['GB']['handheld'] and 'PS2' not in systems
    found = call('GET', '/games?platform=NES&per_page=48').json()['games']
    assert games['Gamma'].uuid in [game['uuid'] for game in found]
    assert {game['platform'] for game in found} == {'NES'}
    assert call('GET', '/games?platform=TOASTER').status_code == 400
