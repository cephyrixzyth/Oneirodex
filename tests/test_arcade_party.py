"""Friends in one arcade: who may come in, what they get to see, and what a host can do."""
from datetime import timedelta
from uuid import uuid4

import pytest

from oneirodex.models import (
    ArcadeFile, ArcadeParty, ArcadeSeat, Game, Library, User, UserContentFilter, UserFriendship, UserLibraryAccess,
    UserNotification,
)
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import arcade_party
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


@pytest.fixture
def world(db_session, tmp_path):
    tag = uuid4().hex[:6]
    users = {}
    for name, role in (('host', 'user'), ('friend', 'user'), ('stranger', 'user'), ('kid', 'child')):
        users[name] = User(name=f'{name}_{tag}', email=f'{name}_{tag}@example.com', role=role,
                           user_id=str(uuid4()), state=True)
        users[name].set_password('arcade-test-password')
    db_session.add_all(users.values())
    db_session.flush()
    for name in ('friend', 'kid'):
        db_session.add(UserFriendship(user_id=users['host'].id, friend_user_id=users[name].id, status='accepted'))
    everyone = Library(name=f'NES {tag}', platform=LibraryPlatform.NES)
    db_session.add_all([everyone, UserContentFilter(user_id=users['kid'].id, filter_type='max_age', name='12')])
    db_session.flush()
    db_session.add(UserLibraryAccess(user_id=users['kid'].id, library_uuid=everyone.uuid))
    games = {}
    for key, years in (('open', 7), ('grown', 18)):
        games[key] = Game(uuid=str(uuid4()), name=f'{key} {tag}', library_uuid=everyone.uuid, age_rating_years=years,
                          full_disk_path=str(tmp_path / f'{key}.nes'))
    db_session.add_all(games.values())
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, users)

    def call(method, path='', body=None, user='host'):
        return client.request(method, '/api/arcade/parties' + path, as_user=user, json=body)

    def beat(party, seat, user='host', **more):
        return call('POST', f'/{party}/beat', {'seat': seat, **more}, user=user)
    return {'call': call, 'beat': beat, 'client': client, 'users': users, 'games': games, 'session': db_session,
            'tag': tag}


def _open(world, **body):
    answer = world['call']('POST', body={'open_to_friends': True, **body})
    assert answer.status_code == 201, answer.text
    return answer.json()


def _join(world, party, user='friend', **look):
    return world['call']('POST', f'/{party}/join', {'look': look}, user=user)


def test_friends_find_it_and_strangers_do_not(world):
    call = world['call']
    party = _open(world)['party']
    assert [row['id'] for row in call('GET', user='friend').json()['parties']] == [party]
    assert call('GET', user='stranger').json()['parties'] == []
    assert _join(world, party, 'stranger').status_code == 404
    seat = _join(world, party, color='mint', hat='crown').json()['seat']
    seen = world['beat'](party, seat, 'friend').json()
    assert [(row['host'], row['color'], row['hat']) for row in seen['seats']] == [
        (True, 'coral', 'none'), (False, 'mint', 'crown')]
    assert seen['party']['host'] is False


def test_only_who_was_asked_when_it_is_not_open(world):
    call, users = world['call'], world['users']
    party = _open(world, open_to_friends=False)['party']
    assert _join(world, party).status_code == 404
    # Asking somebody who is no friend does nothing.
    ids = [users['friend'].id, users['stranger'].id]
    assert call('PUT', f'/{party}', {'invite': ids}).status_code == 200
    told = world['session'].query(UserNotification).filter(UserNotification.user_id.in_(ids)).all()
    assert [(row.user_id, row.link) for row in told] == [(users['friend'].id, f'/arcade?party={party}')]
    assert _join(world, party).status_code == 201
    assert _join(world, party, 'stranger').status_code == 404


def test_notes_go_to_one_device_once(world):
    host = _open(world)
    guest = _join(world, host['party']).json()['seat']
    beat, party = world['beat'], host['party']
    note = {'kind': 'offer', 'sdp': 'v=0'}
    assert beat(party, host['seat'], notes=[{'to': guest, 'body': note}, {'to': 999_999, 'body': note}]).status_code == 200
    assert beat(party, guest, 'friend').json()['notes'] == [{'from': host['seat'], 'body': note}]
    assert beat(party, guest, 'friend').json()['notes'] == []
    # Nobody speaks for a device that is not theirs.
    assert beat(party, host['seat'], 'friend').status_code == 404
    assert beat(party, guest, 'friend', notes=[{'to': host['seat'], 'body': {'sdp': 'x' * 30_000}}]).status_code == 400


def test_a_host_silences_locks_and_removes(world):
    call, beat, friend = world['call'], world['beat'], world['users']['friend'].id
    host = _open(world)
    party = host['party']
    seat = _join(world, party).json()['seat']

    def seen():
        return next(row for row in beat(party, host['seat']).json()['seats'] if row['id'] == seat)
    assert seen()['voice'] is True
    assert call('PUT', f'/{party}', {'silence': friend}, user='friend').status_code == 404
    call('PUT', f'/{party}', {'silence': friend})
    assert (seen()['voice'], seen()['silenced']) == (False, True)
    call('PUT', f'/{party}', {'unsilence': friend, 'locked': True, 'resync': True})
    answer = beat(party, host['seat']).json()
    assert (seen()['voice'], answer['party']['locked'], answer['party']['turn']) == (True, True, 2)
    # The door is locked, also for a second device of somebody inside.
    assert _join(world, party).status_code == 400
    call('PUT', f'/{party}', {'remove': friend, 'locked': False})
    assert beat(party, seat, 'friend').status_code == 404
    assert _join(world, party).status_code == 404
    # Asked again, welcome again.
    call('PUT', f'/{party}', {'invite': [friend]})
    assert _join(world, party).status_code == 201


def test_six_devices_and_no_more(world):
    party = _open(world)['party']
    assert [_join(world, party).status_code for _ in range(6)] == [201] * 5 + [400]


def test_a_quiet_host_ends_the_party(world):
    host = _open(world)
    party = host['party']
    seat = _join(world, party).json()['seat']
    session = world['session']
    row = session.get(ArcadeSeat, host['seat'])
    row.seen_at = row.seen_at - timedelta(minutes=2)
    session.commit()
    assert world['call']('GET', user='friend').json()['parties'] == []
    assert world['beat'](party, seat, 'friend').status_code == 404
    session.expire_all()
    assert session.get(ArcadeParty, party) is None


def test_children_keep_to_their_own_games_and_the_voice_rule(world, monkeypatch):
    beat, games, call = world['beat'], world['games'], world['call']
    host = _open(world, place={'source': 'all', 'words': world['tag']})
    party = host['party']
    kid = _join(world, party, 'kid').json()
    assert kid['voice'] is False

    def rows(game):
        answer = beat(party, host['seat'], playing=games[game].uuid).json()['seats']
        return {row['id']: row for row in answer}
    assert rows('open')[kid['seat']]['may_watch'] is True
    assert rows('grown')[kid['seat']]['may_watch'] is False
    assert rows('grown')[kid['seat']]['voice'] is False
    # The halls look the same for everybody; a game that is not for them stays dark.
    path = f'/{party}/games?kind=all&q={world["tag"]}'
    assert [game and game['uuid'] for game in call('GET', path, user='kid').json()['games']] == [None, games['open'].uuid]
    monkeypatch.setattr('oneirodex.utils.livekit_rtc.children_allowed_in_lobby', lambda: True)
    assert rows('open')[kid['seat']]['voice'] is True


def test_guests_see_the_rooms_and_their_pictures_only_while_inside(world):
    client, users, session = world['client'], world['users'], world['session']
    room = client.request('POST', '/api/arcade/rooms', as_user='host', json={'name': 'Mine'}).json()['room']
    art = ArcadeFile(user_id=users['host'].id, kind='picture', title='Wall', file_name=uuid4().hex + '.webp',
                     media_type='image/webp', size_bytes=1)
    session.add(art)
    session.commit()
    host = _open(world)
    party = host['party']
    path = f'/{party}/rooms/{room["id"]}'
    assert world['call']('GET', path, user='friend').status_code == 404
    with pytest.raises(LookupError):
        from oneirodex.utils import arcade_files

        arcade_files.to_show(users['friend'], art.id)
    seat = _join(world, party).json()['seat']
    assert [row['id'] for row in world['call']('GET', f'/{party}/rooms', user='friend').json()['rooms']] == [room['id']]
    assert world['call']('GET', path, user='friend').json()['room']['name'] == 'Mine'
    assert arcade_files.to_show(users['friend'], art.id).id == art.id
    # Looking is not changing.
    assert client.request('DELETE', f'/api/arcade/files/{art.id}', as_user='friend').status_code == 404
    world['call']('POST', f'/{party}/leave', {'seat': seat}, user='friend')
    assert world['call']('GET', path, user='friend').status_code == 404


def test_helpers_for_friends_far_away(monkeypatch):
    monkeypatch.delenv('ARCADE_ICE_SERVERS', raising=False)
    assert arcade_party.ice_servers() == []
    monkeypatch.setenv('ARCADE_ICE_SERVERS', 'stun:a.example:3478, turn:b.example:3478|me|secret, http://c.example')
    assert arcade_party.ice_servers() == [
        {'urls': 'stun:a.example:3478'},
        {'urls': 'turn:b.example:3478', 'username': 'me', 'credential': 'secret'}]
