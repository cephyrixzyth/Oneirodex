"""Screens that cannot sign in, and browser games opened to friends with a link."""
import io
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from PIL import Image

from oneirodex.models import (
    ChallengeRun, Game, Library, ListFeed, PlayRoom, PlayRoomGuest, PlaySession, PrivateGame, User,
)
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import play_links
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

OFFER = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\nm=video 9'


@pytest.fixture
def world(db_session, monkeypatch):
    monkeypatch.setenv('ENABLE_PLAY_LINKS', 'true')

    def person(role='user'):
        uid = str(uuid4())
        row = User(name=f'scr_{uid[:8]}', email=f'{uid[:8]}@example.com', role=role, user_id=uid, state=True)
        row.set_password('screens-password')
        db_session.add(row)
        db_session.flush()
        return row

    people = {'host': person(), 'other': person(), 'kid': person('child')}
    library = Library(name=f'SC_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add(library)
    db_session.flush()
    game = Game(uuid=str(uuid4()), name='Harbour <Nights>', library_uuid=library.uuid, full_disk_path='/x', size=1)
    db_session.add(game)
    db_session.commit()
    return SimpleNamespace(client=JsonRoutesClient(build_harvest_member_routes, people), game=game, **people)


def _playing(world, db_session):
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    db_session.add(PlaySession(user_id=world.host.id, game_uuid=world.game.uuid, status='active', client='web',
                               started_at=now - timedelta(minutes=65), last_heartbeat_at=now))
    db_session.commit()


def test_a_screen_shows_the_game_and_never_a_private_one(world, db_session):
    client = world.client
    made = client.request('POST', '/api/me/screens', as_user='host', json={'kind': 'overlay'})
    assert made.status_code == 201, made.text
    address = f"/api/screens/{made.json()['token']}"
    assert client.request('GET', address).json()['game'] is None
    _playing(world, db_session)
    run = ChallengeRun(user_id=world.host.id, game_uuid=world.game.uuid, title='No hits', deaths=3)
    db_session.add(run)
    db_session.commit()
    shown = client.request('GET', address).json()['game']
    # A run nobody else may see stays off the screen too.
    assert (shown['name'], shown['system'], shown['run']) == (
        'Harbour <Nights>', 'Super Nintendo Entertainment System (SNES)', None)
    run.shared = True
    db_session.commit()
    assert client.request('GET', address).json()['game']['run'] == {'title': 'No hits', 'deaths': 3}
    db_session.add(PrivateGame(user_id=world.host.id, game_uuid=world.game.uuid))
    db_session.commit()
    assert client.request('GET', address).json()['playing'] is False


def test_screens_and_list_feeds_do_not_open_each_other(world, db_session):
    client = world.client
    screen = client.request('POST', '/api/me/screens', as_user='host', json={'kind': 'panel'}).json()
    feed = client.request('POST', '/api/me/feeds', as_user='host', json={'kind': 'favorites'}).json()
    assert client.request('GET', f"/api/feeds/{screen['token']}.json").status_code == 404
    assert client.request('GET', f"/api/screens/{feed['json_url'].rsplit('/', 1)[1][:-5]}").status_code == 404
    assert [row['kind'] for row in client.request('GET', '/api/me/feeds', as_user='host').json()['feeds']] == ['favorites']
    assert client.request('POST', '/api/me/screens', as_user='host', json={'kind': 'wishlist'}).status_code == 400
    assert client.request('POST', '/api/me/screens', as_user='kid', json={'kind': 'panel'}).status_code == 403
    assert client.request('DELETE', f"/api/me/feeds/{screen['screen']['id']}", as_user='host').status_code == 200
    assert client.request('GET', f"/api/screens/{screen['token']}").status_code == 404
    assert db_session.query(ListFeed).filter_by(user_id=world.host.id).count() == 1


@pytest.mark.parametrize('size', [(320, 240), (128, 64), (240, 400)])
def test_the_picture_fits_the_display(world, db_session, size):
    token = world.client.request('POST', '/api/me/screens', as_user='host', json={'kind': 'panel'}).json()['token']
    ask = f'/api/screens/{token}/picture.png?width={size[0]}&height={size[1]}'
    empty = world.client.request('GET', ask).content
    _playing(world, db_session)
    answer = world.client.request('GET', ask + '&ink=1')
    picture = Image.open(io.BytesIO(answer.content))
    assert (picture.size, picture.mode, answer.headers['content-type']) == (size, '1', 'image/png')
    assert answer.content != empty and picture.getextrema() == (0, 255)
    assert world.client.request('GET', ask.replace('.png', '.jpg')).headers['content-type'] == 'image/jpeg'
    assert world.client.request('GET', f'/api/screens/{token}/picture.gif').status_code == 400
    assert world.client.request('GET', f'/api/screens/{token}/picture.png?width=9999').status_code == 400


def _room(world):
    made = world.client.request('POST', f'/api/games/{world.game.uuid}/play-room', as_user='host', json={})
    assert made.status_code == 201, made.text
    return made.json()


def test_a_friend_comes_in_with_nothing_but_the_link(world, monkeypatch):
    monkeypatch.setenv('WEBRTC_ICE_SERVERS', 'stun:nas.lan:3478, turn:nas.lan:3478|me|pw, https://no')
    client, room = world.client, _room(world)
    assert room['ice_servers'] == [{'urls': 'stun:nas.lan:3478'},
                                   {'urls': 'turn:nas.lan:3478', 'username': 'me', 'credential': 'pw'}]
    link, mine = f"/api/play-links/{room['token']}", f"/api/me/play-rooms/{room['id']}"
    assert client.request('GET', link).json()['game'] == 'Harbour <Nights>'
    assert client.request('POST', f'{link}/guests', json={'name': 'Kai', 'offer': 'hello'}).status_code == 400
    seat = client.request('POST', f'{link}/guests', json={'name': ' Kai  B ', 'offer': OFFER}).json()
    place = f"{link}/guests/{seat['id']}"
    assert client.request('GET', place, headers={'X-Guest-Key': seat['key']}).json()['answer'] is None
    assert client.request('GET', place, headers={'X-Guest-Key': 'guess'}).status_code == 404
    waiting = client.request('GET', mine, as_user='host').json()['waiting']
    assert waiting == [{'id': seat['id'], 'name': 'Kai B', 'offer': OFFER}]
    assert client.request('GET', mine, as_user='other').status_code == 404
    say = {'answer': OFFER.replace('video', 'audio')}
    assert client.request('POST', f"{mine}/guests/{seat['id']}", as_user='other', json=say).status_code == 404
    assert client.request('POST', f"{mine}/guests/{seat['id']}", as_user='host', json=say).status_code == 200
    assert client.request('GET', place, headers={'X-Guest-Key': seat['key']}).json()['answer'] == say['answer']
    assert client.request('GET', mine, as_user='host').json()['waiting'] == []
    assert client.request('DELETE', mine, as_user='host').status_code == 200
    assert client.request('GET', link).status_code == 404


def test_a_link_ends_with_the_tab_and_only_so_many_wait(world, db_session):
    client, room = world.client, _room(world)
    link = f"/api/play-links/{room['token']}"
    for _turn in range(play_links.MAX_WAITING):
        assert client.request('POST', f'{link}/guests', json={'name': '', 'offer': OFFER}).status_code == 201
    assert client.request('POST', f'{link}/guests', json={'name': '', 'offer': OFFER}).status_code == 400
    db_session.query(PlayRoom).filter_by(id=room['id']).update({'seen_at': datetime.now(timezone.utc) - timedelta(minutes=5)})
    db_session.commit()
    assert client.request('GET', link).status_code == 404
    # The next room clears what was left.
    again = _room(world)
    assert db_session.query(PlayRoom).filter_by(user_id=world.host.id).one().id == again['id']
    assert db_session.query(PlayRoomGuest).filter_by(room_id=room['id']).count() == 0


def test_links_are_off_until_the_server_allows_them(world, monkeypatch):
    client, room = world.client, _room(world)
    ask = f'/api/games/{world.game.uuid}/play-room'
    assert client.request('POST', ask, as_user='kid', json={}).status_code == 403
    monkeypatch.setenv('ENABLE_PLAY_LINKS', '')
    assert client.request('GET', ask, as_user='host').json()['enabled'] is False
    assert client.request('POST', ask, as_user='host', json={}).status_code == 400
    assert client.request('GET', f"/api/play-links/{room['token']}").status_code == 404
