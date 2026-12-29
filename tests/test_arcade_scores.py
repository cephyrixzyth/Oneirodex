"""Scores and achievements of the game room, and the system file a PlayStation light gun needs."""
from uuid import uuid4

import pytest

from oneirodex.models import ArcadeScore, Game, Library, User, UserPreference
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import arcade_scores
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


@pytest.fixture
def world(db_session):
    tag = uuid4().hex[:6]
    users = {}
    for name in ('owner', 'other', 'quiet'):
        users[name] = User(name=f'{name}_{tag}', email=f'{name}_{tag}@example.com', role='user',
                           user_id=str(uuid4()), state=True)
        users[name].set_password('arcade-test-password')
    db_session.add_all(users.values())
    db_session.flush()
    db_session.add(UserPreference(user_id=users['quiet'].id, share_activity=False))
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, users)

    def call(method, path='/scores', body=None, user='owner'):
        return client.request(method, '/api/arcade' + path, as_user=user, json=body)
    return {'call': call, 'users': users, 'session': db_session, 'tag': tag}


def _game(answer, game):
    return next(row for row in answer.json()['games'] if row['id'] == game)


def test_the_best_round_stays_and_every_round_counts(world):
    call = world['call']
    first = call('POST', body={'game': 'bowling', 'score': 120, 'badges': ['strike']})
    assert first.status_code == 200, first.text
    assert (first.json()['record'], first.json()['fresh']) == (True, ['strike'])
    second = call('POST', body={'game': 'bowling', 'score': 90, 'badges': ['strike', 'turkey']})
    assert (second.json()['record'], second.json()['fresh']) == (False, ['turkey'])
    mine = _game(call('GET'), 'bowling')
    assert (mine['best'], mine['plays']) == (120, 2)
    assert [badge['id'] for badge in call('GET').json()['badges']] == ['strike', 'turkey']


def test_others_see_only_who_shares_what_they_play(world):
    call = world['call']
    for user, score in (('owner', 40), ('other', 55), ('quiet', 60)):
        assert call('POST', body={'game': 'darts', 'score': score}, user=user).status_code == 200
    names = {key: user.name for key, user in world['users'].items()}

    def seen(user):
        return [row['name'] for row in _game(call('GET', user=user), 'darts')['top'] if world['tag'] in row['name']]
    assert seen('owner') == [names['other'], names['owner']]
    assert seen('quiet') == [names['quiet'], names['other'], names['owner']]
    # Somebody else's achievements are not mine.
    assert call('GET').json()['badges'] == []


@pytest.mark.parametrize('body', [
    {'game': 'chess', 'score': 1}, {'game': 'bowling', 'score': 301}, {'game': 'bowling', 'score': -1},
    {'game': 'bowling', 'score': '12'}, {'game': 'bowling', 'score': True}, {'game': 'bowling'},
    {'game': 'bowling', 'score': 1, 'badges': 'strike'}, {'game': ['bowling'], 'score': 1},
])
def test_impossible_scores_are_refused(world, body):
    assert world['call']('POST', body=body).status_code == 400


def test_achievements_belong_to_their_game(world):
    call = world['call']
    answer = call('POST', body={'game': 'punch', 'score': 950, 'badges': ['iron-fist', 'strike', 'regular', 'x']})
    assert answer.json()['fresh'] == ['iron-fist']
    for game in arcade_scores.GAMES:
        answer = call('POST', body={'game': game, 'score': 1})
    assert answer.json()['fresh'] == ['all-rounder']
    world['session'].query(ArcadeScore).filter_by(
        user_id=world['users']['owner'].id, game='punch').update({'plays': 60})
    world['session'].commit()
    assert call('POST', body={'game': 'punch', 'score': 1}).json()['fresh'] == ['regular']


def test_a_playstation_gun_brings_the_system_file(world, tmp_path, monkeypatch):
    monkeypatch.setattr('oneirodex.utils.browser_player.available_engines', lambda: ('webretro', 'emulatorjs'))
    monkeypatch.setattr('oneirodex.utils.emulator_bios.bios_root', lambda: str(tmp_path))
    games = {}
    for key in ('PSX', 'NES'):
        library = Library(name=f'{key}_{world["tag"]}', platform=LibraryPlatform[key])
        world['session'].add(library)
        world['session'].flush()
        games[key] = Game(uuid=str(uuid4()), name=key, library_uuid=library.uuid, full_disk_path=str(tmp_path / key))
    world['session'].add_all(games.values())
    world['session'].commit()
    (tmp_path / 'scph5501.bin').write_bytes(b'mine')
    (tmp_path / 'secret.bin').write_bytes(b'other')
    call, base = world['call'], f'/games/{games["PSX"].uuid}'
    assert call('GET', base + '/launch').json()['files'] == {}
    files = call('GET', base + '/launch?gun=1').json()['files']
    assert files == {'/scph5501.bin': f'/api/arcade{base}/firmware/scph5501.bin'}
    assert call('GET', base + '/firmware/scph5501.bin').content == b'mine'
    assert call('GET', base + '/firmware/secret.bin').status_code == 404
    assert call('GET', f'/games/{games["NES"].uuid}/firmware/scph5501.bin').status_code == 404
    assert call('GET', f'/games/{games["NES"].uuid}/launch?gun=1').json()['files'] == {}
