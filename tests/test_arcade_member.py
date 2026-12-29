"""Arcade sets in the browser and the arcade room's game list."""

import zipfile
from pathlib import Path
from uuid import uuid4

import pytest

from oneirodex.models import Game, Library, User, UserLibraryAccess
from oneirodex.platform import LibraryPlatform, play_mode_for_platform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import arcade_sets
from oneirodex.utils.play_url import browse_play_fields
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

SHELLS = Path('oneirodex/static/vendor/emulatorjs')


def _set(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path, 'w') as archive:
        archive.writestr('program.bin', path.stem)
    return path


@pytest.fixture
def player(monkeypatch):
    monkeypatch.setattr('oneirodex.utils.browser_player.available_engines', lambda: ('webretro', 'emulatorjs'))


@pytest.fixture
def world(db_session, tmp_path, monkeypatch, player):
    firmware = tmp_path / 'firmware'
    monkeypatch.setattr('oneirodex.utils.emulator_bios.bios_root', lambda: str(firmware))
    tag = uuid4().hex[:6]
    libs = {key: Library(name=f'{key}_{tag}', platform=LibraryPlatform[key]) for key in ('ARCADE', 'NES', 'PS2')}
    db_session.add_all(libs.values())
    db_session.flush()
    users = {}
    for name, role in (('owner', 'user'), ('kid', 'child')):
        users[name] = User(name=f'{name}_{tag}', email=f'{name}_{tag}@example.com', role=role,
                           user_id=str(uuid4()), state=True)
        users[name].set_password('arcade-test-password')
    db_session.add_all(users.values())
    db_session.flush()
    db_session.add(UserLibraryAccess(user_id=users['kid'].id, library_uuid=libs['NES'].uuid))
    roms = tmp_path / 'games'
    _set(firmware / 'neogeo.zip')
    places = {
        'clone': ('ARCADE', _set(roms / 'arcade' / 'blockade2.zip')),
        'parent': ('ARCADE', _set(roms / 'arcade' / 'blockade.zip')),
        'nes': ('NES', roms / 'nes' / 'game.nes'),
        'ps2': ('PS2', roms / 'ps2' / 'game.iso'),
    }
    games = {}
    for name, (platform, path) in places.items():
        games[name] = Game(uuid=str(uuid4()), name=f'{tag} {name}', library_uuid=libs[platform].uuid,
                           full_disk_path=str(path))
    db_session.add_all(games.values())
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, users)
    client.flask_app.config['DATA_FOLDER_GAMES'] = str(roms)
    return client, games, tag, roms


def _get(client, path, user='owner', method='GET'):
    return client.request(method, path, as_user=user)


def test_the_list_holds_what_fits_a_cabinet(world):
    client, games, tag, _roms = world

    def names(user='owner', **query):
        text = '&'.join(f'{key}={value}' for key, value in {'q': tag, **query}.items())
        body = _get(client, '/api/arcade/games?' + text, user).json()
        return [row['uuid'] for row in body['games']], body

    everything, body = names()
    assert everything == [games['clone'].uuid, games['nes'].uuid, games['parent'].uuid]
    assert body['total'] == 3 and body['player_ready'] is True
    assert body['games'][0]['platform'] == 'ARCADE'
    assert names(kind='console')[0] == [games['nes'].uuid]
    assert names(kind='arcade', per_page=1)[1]['pages'] == 2
    assert names('kid')[0] == [games['nes'].uuid]
    assert _get(client, '/api/arcade/games?kind=odd').status_code == 400
    assert _get(client, '/api/arcade/games?page=0').status_code == 400


def test_a_clone_brings_its_parent_and_system_sets(world):
    client, games, _tag, roms = world
    body = _get(client, f'/api/arcade/games/{games["clone"].uuid}/launch').json()
    base = f'/api/arcade/games/{games["clone"].uuid}/sets/'
    assert body['core'] == 'fbneo' and body['core'] in body['cores']
    assert body['game_url'] == base + 'blockade2.zip'
    assert body['files'] == {'/blockade.zip': base + 'blockade.zip', '/neogeo.zip': base + 'neogeo.zip'}

    whole = _get(client, body['game_url'])
    assert whole.content == (roms / 'arcade' / 'blockade2.zip').read_bytes()
    head = _get(client, body['game_url'], method='HEAD')
    assert head.headers['content-length'] == str(len(whole.content))
    assert _get(client, body['files']['/neogeo.zip']).status_code == 200


def test_only_the_sets_of_the_game_are_served(world):
    client, games, _tag, roms = world
    _set(roms / 'arcade' / 'other.zip')
    base = f'/api/arcade/games/{games["clone"].uuid}/sets/'
    for name in ('other.zip', '..%2Fother.zip', 'pgm.zip'):
        assert _get(client, base + name).status_code == 404
    assert _get(client, base + 'blockade2.zip', 'kid').status_code == 404
    assert _get(client, f'/api/arcade/games/{games["nes"].uuid}/sets/game.nes').status_code == 400


def test_a_parent_hidden_from_the_member_is_not_handed_out(world, monkeypatch):
    client, games, _tag, _roms = world
    hidden = games['parent'].uuid
    monkeypatch.setattr('oneirodex.utils.library_acl.user_can_access_game',
                        lambda _user, game: game.uuid != hidden)
    body = _get(client, f'/api/arcade/games/{games["clone"].uuid}/launch').json()
    assert list(body['files']) == ['/neogeo.zip']


def test_console_games_and_refusals(world, monkeypatch):
    client, games, _tag, _roms = world
    nes = _get(client, f'/api/arcade/games/{games["nes"].uuid}/launch').json()
    assert nes['core'] == 'nes'
    assert nes['game_url'] == f'/api/downloadrom/{games["nes"].uuid}?player=emulatorjs'
    assert _get(client, f'/api/arcade/games/{games["ps2"].uuid}/launch').status_code == 400

    monkeypatch.setattr('oneirodex.utils.play_limits.refusal', lambda _state: 'Time is up')
    assert _get(client, f'/api/arcade/games/{games["nes"].uuid}/launch').status_code == 403
    assert _get(client, f'/api/arcade/games/{games["clone"].uuid}/sets/blockade2.zip').status_code == 403


def test_without_the_player_nothing_starts(world, monkeypatch):
    client, games, tag, _roms = world
    monkeypatch.setattr('oneirodex.utils.browser_player.available_engines', lambda: ('webretro',))
    assert _get(client, f'/api/arcade/games?q={tag}').json()['player_ready'] is False
    assert _get(client, f'/api/arcade/games/{games["clone"].uuid}/launch').status_code == 409
    assert play_mode_for_platform('ARCADE') == 'catalog'


def test_the_set_of_a_folder(tmp_path):
    folder = tmp_path / 'blockade2'
    _set(folder / 'neogeo.zip')
    parent = _set(folder / 'blockade.zip')
    clone = _set(folder / 'blockade2.zip')
    assert arcade_sets.game_set_path(str(folder)) == str(clone)
    clone.unlink()
    assert arcade_sets.game_set_path(str(folder)) == str(parent)
    (tmp_path / 'Blockade (World).zip').write_bytes(b'')
    assert arcade_sets.game_set_path(str(tmp_path / 'Blockade (World).zip')) is None
    assert arcade_sets.game_set_path(str(tmp_path / 'gone')) is None


def test_arcade_play_links_appear_with_the_player(app, world):
    _client, games, _tag, _roms = world
    with app.app_context():
        fields = browse_play_fields(games['clone'])
        assert fields['play_mode'] == 'browser'
        assert fields['play_url'].startswith('/static/vendor/emulatorjs/play.html?guid=')
        assert 'core=arcade' in fields['play_url']
        assert play_mode_for_platform('SWITCH') == 'catalog'


def test_the_cabinet_page_stays_on_this_server():
    text = (SHELLS / 'cabinet.html').read_text(encoding='utf-8')
    assert "EJS_pathtodata = '/static/vendor/emulatorjs/data/'" in text
    assert 'EJS_threads = false' in text
    assert 'cdn.emulatorjs.org' not in text
    # The frame collector has to be there before anything can ask for a frame.
    assert text.index('window.requestAnimationFrame =') < text.index('od_play_session.js')


def test_a_7z_set_is_not_offered_in_the_browser(app, world):
    _client, games, _tag, _roms = world
    with app.app_context():
        games['clone'].full_disk_path = games['clone'].full_disk_path.replace('.zip', '.7z')
        fields = browse_play_fields(games['clone'])
        assert fields['play_blocker'] == 'unsupported_archive' and not fields['play_url']
