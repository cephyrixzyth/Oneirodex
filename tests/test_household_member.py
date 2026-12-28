"""Play-time limits, game nights, picking a game together, request rules and phone alerts."""

import base64
import json
import random
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from sqlalchemy import select

from oneirodex.models import (
    Game, GameMode, GameNight, GamePlayerCount, GameRequest, Library, PlayLimit, PlaySession, PlayTimeRequest,
    PushSubscription, User, UserFriendship, UserLibraryAccess, UserNotification,
)
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import game_nights, play_limits, player_counts, request_rules, together, web_push
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

PARIS = ZoneInfo('Europe/Paris')


def _user(db_session, role='user'):
    uid = str(uuid4())
    row = User(name=f'hh_{uid[:8]}', email=f'hh_{uid[:8]}@example.com', role=role, user_id=uid, state=True)
    row.set_password('household-member-test-password')
    db_session.add(row)
    db_session.flush()
    return row


@pytest.fixture
def world(db_session):
    users = {'parent': _user(db_session, 'admin'), 'kid': _user(db_session, 'child'), 'host': _user(db_session),
             'friend': _user(db_session), 'keeper': _user(db_session, 'librarian')}
    db_session.commit()
    return JsonRoutesClient(build_harvest_member_routes, users), users


def _game(db_session, name, modes=(), library=None, **fields):
    if library is None:
        library = Library(name=f'HH_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
        db_session.add(library)
        db_session.flush()
    row = Game(uuid=str(uuid4()), name=name, library_uuid=library.uuid, **fields)
    for mode in modes:
        found = db_session.execute(select(GameMode).filter_by(name=mode)).scalars().first()
        row.game_modes.append(found or GameMode(name=mode))
        db_session.flush()
    db_session.add(row)
    db_session.flush()
    return row


def _notices(db_session, user):
    return [row.title for row in db_session.execute(
        select(UserNotification).filter_by(user_id=user.id).order_by(UserNotification.id)).scalars()]


def _session(db_session, user, game, start, minutes, **fields):
    start = start.astimezone(timezone.utc)
    end = start + timedelta(minutes=minutes)
    row = PlaySession(user_id=user.id, game_uuid=game.uuid, started_at=start, last_heartbeat_at=end, ended_at=end,
                      duration_seconds=minutes * 60, status='ended', client=fields.pop('client', 'webretro'))
    db_session.add(row)
    db_session.flush()
    return row


# -- play-time limits ---------------------------------------------------------

def _limit(db_session, kid, **fields):
    row = PlayLimit(user_id=kid.id, timezone='Europe/Paris', **fields)
    db_session.add(row)
    db_session.flush()
    return row


def test_a_day_counts_overlapping_play_once_and_leaves_out_hand_logged_time(world, db_session):
    _client, users = world
    kid, game = users['kid'], _game(db_session, 'Zelda')
    _limit(db_session, kid, weekday_minutes=60, weekend_minutes=120)
    noon = datetime(2026, 3, 4, 12, tzinfo=PARIS)  # a Wednesday
    _session(db_session, kid, game, noon, 30)
    _session(db_session, kid, game, noon + timedelta(minutes=20), 20)
    _session(db_session, kid, game, noon, 200, client='manual')
    # Started before midnight: only the part after it is today's.
    _session(db_session, kid, game, datetime(2026, 3, 3, 23, 50, tzinfo=PARIS), 15)

    state = play_limits.status(kid, noon + timedelta(hours=3))
    assert (state['used_seconds'], state['seconds_left'], state['allowed']) == (45 * 60, 15 * 60, True)
    saturday = play_limits.status(kid, datetime(2026, 3, 7, 12, tzinfo=PARIS))
    assert (saturday['allowance_minutes'], saturday['seconds_left']) == (120, 7200)
    assert play_limits.status(users['host'], noon) is None


@pytest.mark.parametrize('hour,minute,allowed,left', [
    (20, 30, True, 30 * 60), (21, 0, False, 0), (3, 0, False, 0), (7, 0, True, 14 * 3600),
])
def test_bedtime_runs_over_midnight(world, db_session, hour, minute, allowed, left):
    _client, users = world
    _limit(db_session, users['kid'], bedtime_start='21:00', bedtime_end='07:00')
    state = play_limits.status(users['kid'], datetime(2026, 3, 4, hour, minute, tzinfo=PARIS))
    assert (state['allowed'], state['seconds_left'], state['reason']) == (allowed, left, 'bedtime')


def test_extra_time_adds_to_the_day_and_holds_off_bedtime(world, db_session):
    _client, users = world
    kid = users['kid']
    _limit(db_session, kid, weekday_minutes=0, bedtime_start='21:00', bedtime_end='07:00')
    at = datetime(2026, 3, 4, 20, 50, tzinfo=PARIS)
    assert play_limits.status(kid, at)['allowed'] is False
    db_session.add(PlayTimeRequest(user_id=kid.id, minutes=30, status='granted', decided_at=at))
    db_session.flush()
    assert play_limits.status(kid, at)['seconds_left'] == 30 * 60
    assert play_limits.status(kid, at + timedelta(minutes=20))['seconds_left'] == 10 * 60
    assert play_limits.status(kid, at + timedelta(minutes=30))['allowed'] is False


def test_only_an_admin_sets_limits_and_answers_and_the_child_can_ask(world, db_session):
    client, users = world
    kid = users['kid']
    path = f'/api/family/{kid.id}/limits'
    fields = {'weekday_minutes': 0, 'weekend_minutes': 0, 'timezone': 'Europe/Paris'}
    for who in ('kid', 'host', 'keeper'):
        assert client.request('PUT', path, as_user=who, json=fields).status_code == 403
    for wrong in ({'weekday_minutes': -1}, {'weekday_minutes': True}, {'bedtime_start': '21:00'},
                  {'bedtime_start': '25:00', 'bedtime_end': '07:00'}, {'timezone': 'Mars/Base'}):
        assert client.request('PUT', path, as_user='parent', json={**fields, **wrong}).status_code == 400
    assert client.request('PUT', f"/api/family/{users['host'].id}/limits", as_user='parent',
                          json=fields).status_code == 404
    saved = client.request('PUT', path, as_user='parent', json=fields)
    assert saved.status_code == 200 and saved.json()['today']['allowed'] is False

    asked = client.request('POST', '/api/me/play-time', as_user='kid', json={'minutes': 15, 'note': 'Last level'})
    assert asked.status_code == 201 and asked.json()['play_time']['asked'] is True
    assert client.request('POST', '/api/me/play-time', as_user='kid', json={'minutes': 15}).status_code == 400
    assert f'{kid.name} asks for 15 more minutes' in _notices(db_session, users['parent'])
    row = client.request('GET', '/api/family?timezone=Europe/Paris', as_user='parent').json()['children']
    request = next(child for child in row if child['id'] == kid.id)['request']
    assert request['note'] == 'Last level'
    answer = f"/api/family/requests/{request['id']}"
    assert client.request('POST', answer, as_user='kid', json={'grant': True}).status_code == 403
    assert client.request('POST', answer, as_user='parent', json={'grant': True, 'minutes': 10}).status_code == 200
    assert client.request('POST', answer, as_user='parent', json={'grant': False}).status_code == 400
    assert client.request('GET', '/api/me/play-time', as_user='kid').json()['play_time']['seconds_left'] == 600
    assert 'You got 10 more minutes' in _notices(db_session, kid)

    # Emptying every field takes the limit away.
    assert client.request('PUT', path, as_user='parent', json={'timezone': 'UTC'}).json()['limits'] is None
    assert client.request('GET', '/api/me/play-time', as_user='kid').json()['play_time'] is None


def test_browser_play_is_refused_when_time_is_up_and_companion_play_is_still_counted(world, db_session):
    from oneirodex.utils.playtime import start_session

    _client, users = world
    kid, game = users['kid'], _game(db_session, 'Zelda')
    db_session.add(UserLibraryAccess(user_id=kid.id, library_uuid=game.library_uuid))
    _limit(db_session, kid, weekday_minutes=0, weekend_minutes=0)
    db_session.commit()
    with pytest.raises(play_limits.OutOfTime) as caught:
        start_session(kid.id, game.uuid, 'webretro')
    assert caught.value.state['allowed'] is False
    assert start_session(kid.id, game.uuid, 'desktop').status == 'active'


def test_the_weekly_summary_goes_out_once(world, db_session):
    _client, users = world
    kid, game = users['kid'], _game(db_session, 'Zelda')
    _limit(db_session, kid, weekday_minutes=60)
    _session(db_session, kid, game, datetime(2026, 3, 4, 12, tzinfo=PARIS), 75)
    db_session.commit()
    monday = datetime(2026, 3, 9, 9, tzinfo=PARIS)
    assert play_limits.send_weekly_summaries(monday - timedelta(hours=2)) == 0
    assert play_limits.send_weekly_summaries(monday) == 1
    assert play_limits.send_weekly_summaries(monday) == 0
    assert f'{kid.name} played 1 h 15 min last week' in _notices(db_session, users['parent'])


# -- game nights --------------------------------------------------------------

def _start(days=2):
    return (datetime.now(timezone.utc) + timedelta(days=days)).replace(microsecond=0)


def _night(client, users, **fields):
    body = {'title': 'Friday games', 'starts_at': _start().isoformat(), 'timezone': 'Europe/Paris',
            'guest_ids': [users['friend'].id, users['kid'].id], **fields}
    return client.request('POST', '/api/game-nights', as_user='host', json=body)


def test_a_night_from_invitation_to_choice(world, db_session):
    client, users = world
    shared, hidden = _game(db_session, 'Bomberman'), _game(db_session, 'Doom')
    db_session.add(UserLibraryAccess(user_id=users['kid'].id, library_uuid=shared.library_uuid))
    db_session.commit()
    made = _night(client, users, game_uuids=[shared.uuid, hidden.uuid])
    assert made.status_code == 201, made.text
    night = made.json()['night']
    path = f"/api/game-nights/{night['id']}"
    assert night['my_answer'] == 'yes' and [game['votes'] for game in night['games']] == [[users['host'].name]] * 2
    assert _notices(db_session, users['friend']) == [f"{users['host'].name} invites you: Friday games"]

    # Nobody else sees it, and a child is not told the name of a game they cannot open.
    assert client.request('GET', path, as_user='keeper').status_code == 404
    kid_sees = client.request('GET', path, as_user='kid').json()['night']
    assert [game['name'] for game in kid_sees['games']] == ['Bomberman'] and kid_sees['hidden_games'] == 1
    assert client.request('PUT', f'{path}/games/{hidden.uuid}', as_user='kid', json={'vote': True}).status_code == 404

    assert client.request('PUT', f'{path}/games/{shared.uuid}', as_user='kid', json={'vote': True}).status_code == 200
    answered = client.request('PUT', f'{path}/answer', as_user='friend', json={'answer': 'no'})
    assert answered.json()['night']['my_answer'] == 'no'
    assert client.request('PUT', f'{path}/answer', as_user='friend', json={'answer': 'perhaps'}).status_code == 400
    assert client.request('PUT', f'{path}/choice', as_user='kid', json={'game_uuid': shared.uuid}).status_code == 400
    chosen = client.request('PUT', f'{path}/choice', as_user='host', json={'game_uuid': shared.uuid}).json()['night']
    assert chosen['games'][0]['chosen'] and len(chosen['games'][0]['votes']) == 2
    assert client.request('DELETE', f'{path}/games/{shared.uuid}', as_user='kid').status_code == 400

    # A new time tells those still coming; the guest who said no is left alone.
    moved = client.request('PUT', path, as_user='host', json={'starts_at': _start(3).isoformat()})
    assert moved.status_code == 200
    assert 'Friday games changed' in _notices(db_session, users['kid'])
    assert 'Friday games changed' not in _notices(db_session, users['friend'])
    assert client.request('DELETE', path, as_user='kid').status_code == 400
    assert client.request('DELETE', path, as_user='host').json()['night']['cancelled'] is True
    assert client.request('PUT', f'{path}/answer', as_user='friend', json={'answer': 'yes'}).status_code == 400


def test_who_can_be_invited_and_what_a_night_needs(world, db_session):
    client, users = world
    db_session.add(UserFriendship(user_id=users['friend'].id, friend_user_id=users['host'].id, status='blocked'))
    db_session.commit()
    names = [row['name'] for row in client.request('GET', '/api/household/people', as_user='host').json()['people']]
    assert users['kid'].name in names and users['friend'].name not in names and users['host'].name not in names
    assert _night(client, users).status_code == 400
    for wrong in ({'starts_at': '2020-01-01T10:00:00Z'}, {'starts_at': '2027-01-01T10:00:00'}, {'timezone': ''},
                  {'remind_minutes': 7}, {'game_uuids': ['nope']}):
        assert _night(client, users, guest_ids=[], **wrong).status_code in (400, 404), wrong
    assert db_session.execute(select(GameNight)).first() is None
    assert client.request('POST', '/api/game-nights', as_user='kid', json={}).status_code == 403


def test_one_reminder_before_a_night(world, db_session):
    client, users = world
    made = _night(client, users, guest_ids=[users['friend'].id], remind_minutes=60, location='Living room').json()['night']
    starts = datetime.fromisoformat(made['starts_at'])
    assert game_nights.send_reminders(starts - timedelta(minutes=61)) == 0
    assert game_nights.send_reminders(starts - timedelta(minutes=59)) == 1
    assert game_nights.send_reminders(starts - timedelta(minutes=58)) == 0
    assert _notices(db_session, users['host']) == ['Coming up: Friday games']


def test_a_calendar_app_gets_the_nights(world, db_session):
    client, users = world
    _night(client, users, title='Quiz; night', notes='Bring\nsnacks')
    made = client.request('POST', '/api/me/feeds', as_user='friend', json={'kind': 'nights'}).json()
    text = client.request('GET', made['ics_url'].split('testserver')[1]).text
    assert f'DTSTART:{_start():%Y%m%dT}' in text and 'SUMMARY:Quiz\\; night' in text
    assert f"DESCRIPTION:Host: {users['host'].name}\\nBring\\nsnacks" in text and 'STATUS:CONFIRMED' in text


# -- what can we play together? -----------------------------------------------

def test_games_fit_the_number_of_people_and_what_everyone_may_open(world, db_session, monkeypatch):
    _client, users = world
    library = Library(name='HH together', platform=LibraryPlatform.SNES)
    db_session.add(library)
    db_session.flush()
    db_session.add(UserLibraryAccess(user_id=users['kid'].id, library_uuid=library.uuid))
    base = 910000000
    party = _game(db_session, 'Party', ['Multiplayer', 'Split screen'], library, igdb_id=base + 1)
    duel = _game(db_session, 'Duel', ['Multiplayer', 'Split screen'], library, igdb_id=base + 2)
    _game(db_session, 'Alone', ['Single player'], library, igdb_id=base + 3)
    _game(db_session, 'Elsewhere', ['Multiplayer', 'Split screen'], igdb_id=base + 4)
    unknown = _game(db_session, 'Unknown', ['Co-operative'], library)
    asked = []

    def igdb(_url, query):
        asked.append(query)
        return [{'game': base + 1, 'offlinemax': 4}, {'game': base + 1, 'onlinemax': 8},
                {'game': base + 2, 'splitscreen': True}]

    monkeypatch.setattr('oneirodex.utils.igdb_api.make_igdb_api_request', igdb)
    people = [users['host'], users['friend'], users['kid']]
    found = {item['uuid']: item['why'] for item in together.suggest(people, 'any', 'any', rng=random.Random(1))
             if item['uuid'] in (party.uuid, duel.uuid, unknown.uuid)}
    assert found == {party.uuid: 'Multiplayer, up to 4 on one screen and up to 8 online',
                     unknown.uuid: 'Co-op; how many can play is not known'}
    couch = [item['uuid'] for item in together.suggest(people[:2], 'couch', 'any')]
    assert party.uuid in couch and duel.uuid in couch and unknown.uuid not in couch
    # What IGDB said is kept.
    assert len(asked) == 2 and str(base + 1) not in asked[1]
    assert db_session.get(GamePlayerCount, base + 2).offline_max == 2
    monkeypatch.setattr('oneirodex.utils.igdb_api.make_igdb_api_request', lambda *_a: {'error': 'not configured'})
    assert player_counts.look_up([base + 9]) == 0


def test_everyone_swipes_until_they_agree(world, db_session, monkeypatch):
    client, users = world
    monkeypatch.setattr(player_counts, 'look_up', lambda _ids: 0)
    games = [_game(db_session, name, ['Co-operative']) for name in ('One', 'Two')]
    db_session.commit()
    monkeypatch.setattr(together, 'suggest', lambda *_a, **_k: [{'uuid': game.uuid, 'why': 'Co-op'} for game in games])
    assert client.request('POST', '/api/together', as_user='host', json={'member_ids': []}).status_code == 400
    made = client.request('POST', '/api/together', as_user='host', json={'member_ids': [users['friend'].id]})
    assert made.status_code == 201, made.text
    path = f"/api/together/{made.json()['round']['id']}"
    assert client.request('GET', path, as_user='keeper').status_code == 404

    def swipe(who, game, liked, **more):
        return client.request('POST', path, as_user=who, json={'game_uuid': game.uuid, 'liked': liked, **more})

    swipe('host', games[0], True)
    assert swipe('friend', games[0], False).json()['round']['agreed'] == []
    # A phone passed around: whoever started answers for the others, nobody else can.
    assert swipe('friend', games[1], True, user_id=users['host'].id).status_code == 400
    swipe('host', games[1], True)
    view = swipe('host', games[1], True, user_id=users['friend'].id).json()['round']
    assert view['agreed'] == [games[1].uuid] and view['finished'] is True
    assert swipe('friend', games[1], False).json()['round']['closest'] == [game.uuid for game in games]
    listed = client.request('GET', '/api/together', as_user='friend').json()['rounds']
    assert [row['id'] for row in listed] == [made.json()['round']['id']]


# -- request rules ------------------------------------------------------------

def test_rules_approve_at_once_and_stop_at_the_weekly_limit(world, db_session):
    from oneirodex.runtime_native.wishlist import WishlistData

    client, users = world
    host, friend, data = users['host'], users['friend'], WishlistData()
    path = '/api/admin/request-rules'
    assert client.request('GET', path, as_user='keeper').status_code == 403
    rules = {'approve_members': [friend.id], 'approve_systems': ['SNES'], 'weekly_limit': 2}
    for wrong in ({'weekly_limit': 0}, {'approve_systems': ['NOPE']}, {'approve_members': 'all'}):
        assert client.request('PUT', path, as_user='parent', json={**rules, **wrong}).status_code == 400
    saved = client.request('PUT', path, as_user='parent', json=rules).json()
    assert saved['rules'] == rules
    assert users['kid'].id not in [member['id'] for member in saved['members']]

    assert data.create(friend, 'Chrono Trigger', None)[0]['status'] == 'approved'
    assert data.create(host, 'EarthBound', None, 'SNES')[0]['status'] == 'approved'
    assert data.create(host, 'Halo', None, 'NOPE')[2][0] == 400
    assert data.create(host, 'Halo', None, 'XBOX')[0]['status'] == 'pending'
    assert data.create(host, 'Doom', None)[2][0] == 429
    # Asking again for something already waiting is not a new request.
    assert data.create(host, 'Halo', None)[1] == 200
    options = client.request('GET', '/api/requests/options', as_user='host').json()
    assert (options['allowance']['left'], options['allowance']['limit']) == (0, 2)
    assert request_rules.allowance(users['keeper']) is None

    old = db_session.execute(select(GameRequest).filter_by(user_id=host.id, title='EarthBound')).scalars().one()
    old.created_at = datetime.now(timezone.utc) - timedelta(days=8)
    db_session.commit()
    assert data.create(host, 'Doom', None)[1] == 201


# -- phone alerts -------------------------------------------------------------

def test_encryption_matches_the_example_in_the_standard():
    """RFC 8291, section 5."""
    number = int.from_bytes(web_push._unb64('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), 'big')
    sent = web_push.encrypt(
        b'When I grow up, I want to be a watermelon',
        'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
        'BTBZMqHH6r4Tts7J_aSIgg', salt=web_push._unb64('DGv6ra1nlYgDCS1FRnbzlw'),
        sender=ec.derive_private_key(number, ec.SECP256R1()))
    assert web_push._b64(sent) == (
        'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A'
        '_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')


def _browser(endpoint='https://push.example.com/abc'):
    key = ec.generate_private_key(ec.SECP256R1())
    return {'endpoint': endpoint, 'device': 'Phone', 'keys': {
        'p256dh': web_push._b64(web_push._point(key.public_key())), 'auth': web_push._b64(b'0' * 16)}}


def test_a_device_turns_alerts_on_gets_one_and_is_forgotten_when_it_leaves(world, db_session, monkeypatch):
    client, users = world
    monkeypatch.setattr('oneirodex.utils.security.validate_user_outbound_http_url', lambda url: ('10.0.0' not in url, ''))
    started = client.request('GET', '/api/me/push', as_user='host').json()
    assert len(web_push._unb64(started['public_key'])) == 65 and started['devices'] == []
    assert client.request('GET', '/api/me/push', as_user='kid').json()['public_key'] == started['public_key']
    good = _browser()
    for wrong in ({'endpoint': 'http://push.example.com/a'}, {'endpoint': 'https://10.0.0.1/a'}, {'keys': {}},
                  {'keys': {**good['keys'], 'auth': 'AAAA'}}, {'keys': {**good['keys'], 'p256dh': 'AAAA'}}):
        assert client.request('POST', '/api/me/push', as_user='host', json={**good, **wrong}).status_code == 400
    device = client.request('POST', '/api/me/push', as_user='host', json=good).json()['device']

    posted, answers = [], [201, 410]
    monkeypatch.setattr(web_push, '_post', lambda endpoint, body, headers: posted.append(
        (endpoint, body, headers)) or answers.pop(0))
    from oneirodex.utils.notifications import notify_user

    notify_user(users['host'].id, kind='info', title='Hello', body='There', link='/chat')
    endpoint, body, headers = posted[0]
    assert endpoint == good['endpoint'] and b'Hello' not in body and headers['Content-Encoding'] == 'aes128gcm'
    claims = headers['Authorization'].split('t=')[1].split('.')[1]
    claims = json.loads(base64.urlsafe_b64decode(claims + '=' * (-len(claims) % 4)))
    assert claims['aud'] == 'https://push.example.com' and 'example.com' not in claims['sub']

    # Someone else's device cannot be removed, and a browser that left is dropped.
    assert client.request('DELETE', f"/api/me/push/{device['id']}", as_user='kid').status_code == 404
    assert client.request('POST', '/api/me/push/test', as_user='host', json={}).status_code == 503
    assert db_session.execute(select(PushSubscription)).first() is None

    # The same browser with another member signed in belongs to them.
    client.request('POST', '/api/me/push', as_user='host', json=good)
    mine = client.request('POST', '/api/me/push', as_user='friend', json=good).json()['device']
    assert client.request('GET', '/api/me/push', as_user='host').json()['devices'] == []
    assert client.request('DELETE', f"/api/me/push/{mine['id']}", as_user='friend').status_code == 200
