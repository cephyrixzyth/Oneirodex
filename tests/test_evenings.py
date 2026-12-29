"""Tournaments, scores and runs, play-alongs, Up next, private games, guest mode and subscription lists."""
import asyncio
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import select

from oneirodex.models import (
    Game, GameRequest, Genre, GuestLock, Library, UserNotification, PlaySession, SubscriptionGame, User, UserFriendship,
    UserGameProgress, UserLibraryAccess,
)
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native import guest_mode
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import half_remembered, subscriptions, tournaments
from oneirodex.utils.activity_feed import list_recent_activity
from oneirodex.utils.discover_providers import _friends_playing
from oneirodex.utils.game_editions import preview_friends
from oneirodex.utils.presence import presence_for_user
from tests.fixtures.json_routes_client import SECRET, JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


@pytest.fixture
def world(db_session):
    users = {}
    for name, role in (('admin', 'admin'), ('sam', 'user'), ('jo', 'user'), ('kid', 'child')):
        uid = str(uuid4())
        row = User(name=f'{name}_{uid[:8]}', email=f'{uid[:8]}@example.com', role=role, user_id=uid, state=True)
        row.set_password('evenings-test-password')
        db_session.add(row)
        users[name] = row
    db_session.commit()
    return JsonRoutesClient(build_harvest_member_routes, users), users


@pytest.fixture
def library(db_session):
    row = Library(name=f'EV_{uuid4().hex[:6]}', platform=LibraryPlatform.SEGA_MD)
    db_session.add(row)
    db_session.commit()
    return row


@pytest.fixture
def game(db_session, library):
    return _game(db_session, library, 'Harbor Racers')


def _game(db_session, library, name, **fields):
    row = Game(uuid=str(uuid4()), name=name, library_uuid=library.uuid, **fields)
    db_session.add(row)
    db_session.commit()
    return row


def _friends(db_session, left, right):
    db_session.add(UserFriendship(user_id=left.id, friend_user_id=right.id, status='accepted'))
    db_session.commit()


def _shut_out(db_session, user):
    """Give ``user`` a list of libraries that does not hold any made here."""
    other = Library(name=f'EV_{uuid4().hex[:6]}', platform=LibraryPlatform.NES)
    db_session.add(other)
    db_session.flush()
    db_session.add(UserLibraryAccess(user_id=user.id, library_uuid=other.uuid))
    db_session.commit()


# -- tournaments -------------------------------------------------------------

def _play_out(kind, count, extra=False):
    results, losses = {}, [0] * count
    while True:
        matches = tournaments.bracket(kind, extra, count, results)
        ready = [m for m in matches if m['score'] is None and None not in m['sides'] and -1 not in m['sides']]
        if not ready:
            return matches, losses, len(results)
        match = ready[0]
        winner = min(match['sides'])
        losses[max(match['sides'])] += 1
        results[match['id']] = {'sides': match['sides'], 'score': [int(s == winner) for s in match['sides']],
                                'winner': winner}


@pytest.mark.parametrize('count', [2, 3, 5, 6, 8, 11, 16])
def test_a_knockout_is_played_out_and_the_best_two_meet_last(count):
    matches, losses, played = _play_out('knockout', count)
    assert (matches[-1]['winner'], played) == (0, count - 1)
    assert sorted(matches[-1]['sides']) == [0, 1]
    assert max(losses) == 1


@pytest.mark.parametrize('count', [3, 4, 5, 7, 8, 12])
def test_a_double_knockout_puts_nobody_out_before_their_second_loss(count):
    matches, losses, played = _play_out('double', count)
    assert matches[-1]['winner'] == 0
    assert played == 2 * count - 2
    assert losses[0] == 0 and all(lost == 2 for lost in losses[1:])


def test_a_league_lets_everybody_meet_and_adds_up_the_points():
    matches, _losses, played = _play_out('league', 5)
    assert played == 10
    assert len({tuple(sorted(match['sides'])) for match in matches}) == 10
    table = tournaments.standings(5, matches)
    assert [row['points'] for row in table] == [12, 9, 6, 3, 0]


def test_correcting_an_early_result_takes_back_what_followed(world, game):
    client, users = world
    made = client.request('POST', '/api/tournaments', as_user='sam', json={
        'title': 'Friday cup', 'kind': 'knockout', 'game_uuid': game.uuid,
        'entrants': [{'user_id': users['sam'].id}, {'name': 'Neighbour'}, {'user_id': users['jo'].id}, {'name': 'Max'}]})
    assert made.status_code == 201, made.text
    cup = made.json()['tournament']
    path = f"/api/tournaments/{cup['id']}"
    assert cup['stages'][0]['name'] == 'Semi-finals'
    first, second = cup['stages'][0]['matches']
    # Jo plays in it, so Jo may report.
    client.request('PUT', f"{path}/matches/{first['id']}", as_user='jo', json={'score': [3, 1]})
    client.request('PUT', f"{path}/matches/{second['id']}", as_user='sam', json={'score': [0, 2]})
    done = client.request('PUT', f'{path}/matches/w2-1', as_user='sam', json={'score': [5, 4]}).json()['tournament']
    assert done['finished'] and done['champion'] == users['sam'].name
    # It was the other way round after all: the final has other people in it.
    fixed = client.request('PUT', f"{path}/matches/{first['id']}", as_user='sam', json={'score': [1, 3]})
    fixed = fixed.json()['tournament']
    assert not fixed['finished'] and fixed['champion'] is None
    assert fixed['stages'][1]['matches'][0]['score'] is None


def test_a_level_match_needs_a_winner_and_outsiders_cannot_report(world):
    client, users = world
    cup = client.request('POST', '/api/tournaments', as_user='sam', json={
        'kind': 'knockout', 'entrants': [{'name': 'Red'}, {'name': 'Blue'}]}).json()['tournament']
    path = f"/api/tournaments/{cup['id']}/matches/w1-1"
    assert client.request('PUT', path, as_user='jo', json={'score': [1, 0]}).status_code == 400
    assert client.request('PUT', path, as_user='sam', json={'score': [1, 1]}).status_code == 400
    settled = client.request('PUT', path, as_user='sam', json={'score': [1, 1], 'winner': 1}).json()['tournament']
    assert settled['champion'] == 'Blue'
    assert client.request('DELETE', f"/api/tournaments/{cup['id']}", as_user='jo').status_code == 400
    assert client.request('DELETE', f"/api/tournaments/{cup['id']}", as_user='sam').status_code == 200


def test_a_tournament_hides_the_name_of_a_game_somebody_cannot_open(world, game, db_session):
    client, users = world
    _shut_out(db_session, users['kid'])
    client.request('POST', '/api/tournaments', as_user='sam', json={
        'kind': 'league', 'game_uuid': game.uuid, 'entrants': [{'name': 'Red'}, {'name': 'Blue'}]})
    assert client.request('GET', '/api/tournaments', as_user='sam').json()['tournaments'][0]['game']['name']
    assert client.request('GET', '/api/tournaments', as_user='kid').json()['tournaments'][0]['game'] is None


# -- scores and runs ----------------------------------------------------------

def test_boards_rank_everybody_once_and_tell_the_one_who_was_beaten(world, game, db_session):
    client, users = world
    path = f'/api/games/{game.uuid}/scores'
    client.request('POST', path, as_user='sam', json={'kind': 'time', 'board': 'Any%', 'value': 90_000})
    client.request('POST', path, as_user='sam', json={'kind': 'time', 'board': 'any%', 'value': 95_000})
    boards = client.request('POST', path, as_user='jo', json={
        'kind': 'time', 'board': 'ANY%', 'value': 80_000,
        'splits': [{'name': 'Docks', 'ms': 30_000}, {'name': 'Finish', 'ms': 80_000}]}).json()['boards']
    assert [(board['kind'], board['board']) for board in boards] == [('time', 'Any%')]
    assert [(row['name'], row['value']) for row in boards[0]['best']] == [
        (users['jo'].name, 80_000), (users['sam'].name, 90_000)]
    told = db_session.execute(select(UserNotification).filter_by(user_id=users['sam'].id, kind='score')).scalars().all()
    assert len(told) == 1 and 'Harbor Racers' in told[0].title
    recent = client.request('GET', '/api/scores', as_user='sam').json()['scores']
    assert [row['record'] for row in recent] == [True, False, False]


@pytest.mark.parametrize('body', [
    {'kind': 'time', 'value': 0}, {'kind': 'score', 'value': -1}, {'kind': 'score', 'value': 1.5},
    {'kind': 'luck', 'value': 3}, {'kind': 'time', 'value': 10, 'splits': [{'name': 'a', 'ms': 11}]},
])
def test_a_score_that_makes_no_sense_is_refused(world, game, body):
    client, _users = world
    assert client.request('POST', f'/api/games/{game.uuid}/scores', as_user='sam', json=body).status_code == 400


def test_a_challenge_run_is_kept_by_its_owner_and_seen_when_shared(world, game):
    client, _users = world
    path = f'/api/games/{game.uuid}/runs'
    run = client.request('POST', path, as_user='sam', json={
        'title': 'One life', 'rules': ['Nobody comes back', ' '],
        'members': [{'name': 'Bolt', 'place': 'Docks'}]}).json()['runs'][0]
    assert run['rules'] == ['Nobody comes back']
    assert client.request('GET', path, as_user='jo').json()['runs'] == []
    assert client.request('PUT', f"/api/runs/{run['id']}", as_user='jo', json={'deaths': 9}).status_code == 404
    changed = client.request('PUT', f"/api/runs/{run['id']}", as_user='sam', json={
        'deaths': 2, 'state': 'lost', 'shared': True}).json()['runs'][0]
    assert changed['ended_at'] and changed['members'][0]['name'] == 'Bolt'
    assert client.request('GET', path, as_user='jo').json()['runs'][0]['deaths'] == 2


# -- play-alongs --------------------------------------------------------------

def test_a_play_along_never_sends_what_somebody_has_not_reached(world, game):
    client, users = world
    made = client.request('POST', '/api/play-alongs', as_user='sam', json={
        'game_uuid': game.uuid, 'parts': ['Docks', 'Lighthouse'], 'guest_ids': [users['jo'].id]})
    along = made.json()['along']
    path = f"/api/play-alongs/{along['id']}"
    assert client.request('POST', f'{path}/comments', as_user='jo', json={'text': 'Hi'}).status_code == 400
    client.request('PUT', f'{path}/place', as_user='sam', json={'reached': 2})
    client.request('POST', f'{path}/comments', as_user='sam', json={'part': 2, 'text': 'The keeper did it'})
    client.request('POST', f'{path}/comments', as_user='sam', json={'part': 0, 'text': 'Welcome'})
    seen = client.request('PUT', f'{path}/place', as_user='jo', json={'reached': 1})
    assert 'keeper' not in seen.text
    assert [row['text'] for row in seen.json()['along']['comments']] == ['Welcome']
    assert seen.json()['along']['waiting'] == [{'part': 2, 'count': 1}]
    there = client.request('PUT', f'{path}/place', as_user='jo', json={'reached': 2}).json()['along']
    assert there['comments'][0]['text'] == 'The keeper did it' and not there['waiting']
    assert client.request('PUT', path, as_user='sam', json={'parts': ['Docks']}).status_code == 400
    longer = client.request('PUT', path, as_user='sam', json={'parts': ['Docks', 'Light', 'Sea']}).json()['along']
    assert longer['parts'] == ['Docks', 'Light', 'Sea']


def test_a_play_along_is_not_shown_to_somebody_who_cannot_open_the_game(world, game, db_session):
    client, users = world
    _shut_out(db_session, users['kid'])
    made = client.request('POST', '/api/play-alongs', as_user='sam', json={
        'game_uuid': game.uuid, 'parts': ['Docks'], 'guest_ids': [users['kid'].id]}).json()['along']
    assert client.request('GET', '/api/play-alongs', as_user='kid').json()['alongs'] == []
    assert client.request('GET', f"/api/play-alongs/{made['id']}", as_user='kid').status_code == 404
    assert not db_session.execute(select(UserNotification).filter_by(user_id=users['kid'].id)).scalars().all()


# -- up next, private games ----------------------------------------------------

def test_up_next_keeps_the_order_it_was_given(world, library, db_session):
    client, _users = world
    games = [_game(db_session, library, name) for name in ('One', 'Two', 'Three')]
    for row in games:
        client.request('PUT', f'/api/me/up-next/{row.uuid}', as_user='sam', json={})
    moved = client.request('PUT', '/api/me/up-next', as_user='sam', json={'games': [games[2].uuid, games[0].uuid]})
    assert [row['name'] for row in moved.json()['games']] == ['Three', 'One', 'Two']
    client.request('DELETE', f'/api/me/up-next/{games[0].uuid}', as_user='sam')
    first = _game(db_session, library, 'Zero')
    listed = client.request('PUT', f'/api/me/up-next/{first.uuid}', as_user='sam', json={'first': True})
    assert [row['name'] for row in listed.json()['games']] == ['Zero', 'Three', 'Two']
    assert client.request('GET', '/api/me/up-next', as_user='jo').json()['games'] == []


def test_a_private_game_is_told_to_nobody(world, library, game, db_session):
    client, users = world
    sam, jo = users['sam'], users['jo']
    _friends(db_session, sam, jo)
    now = datetime.now(timezone.utc)
    db_session.add(PlaySession(user_id=sam.id, game_uuid=game.uuid, status='active', client='browser',
                               started_at=now - timedelta(minutes=5), last_heartbeat_at=now))
    db_session.add(UserGameProgress(user_id=sam.id, game_uuid=game.uuid, total_seconds=600, last_played_at=now))
    db_session.commit()

    def seen_by(viewer):
        return [
            any(row['game_uuid'] == game.uuid for row in list_recent_activity(viewer=viewer)),
            presence_for_user(sam.id, viewer=viewer)['game_uuid'] == game.uuid,
            any(row.uuid == game.uuid for row in _friends_playing(jo, 10)),
            bool(preview_friends([game.uuid], jo)),
        ]

    client.request('POST', f'/api/games/{game.uuid}/scores', as_user='sam', json={'kind': 'score', 'value': 5})
    assert seen_by(jo) == [True] * 4
    assert client.request('PUT', f'/api/games/{game.uuid}/private', as_user='sam',
                          json={'private': True}).json()['private'] is True
    assert seen_by(jo) == [False] * 4
    assert seen_by(users['admin'])[:2] == [False, False]
    assert seen_by(sam)[:2] == [True, True]
    assert client.request('GET', f'/api/games/{game.uuid}/scores', as_user='jo').json()['boards'] == []
    assert client.request('GET', f'/api/games/{game.uuid}/scores', as_user='sam').json()['boards']
    assert client.request('GET', '/api/scores', as_user='jo').json()['scores'] == []
    assert [row['name'] for row in client.request('GET', '/api/me/private-games', as_user='sam').json()['games']] == [
        'Harbor Racers']


# -- guest mode ----------------------------------------------------------------

@pytest.mark.parametrize('method,path,ok', [
    ('GET', '/library', True), ('GET', '/api/games/abc', True), ('GET', '/api/downloadrom/abc', True),
    ('GET', '/arcade', True), ('GET', '/api/arcade/games', True), ('GET', '/api/arcade/parties', False), ('GET', '/api/arcade/files', False),
    ('GET', '/api/arcade/files/3/content', True), ('GET', '/api/arcade/layouts', False), ('GET', '/api/arcade/channels', False),
    ('GET', '/big-picture', True), ('DELETE', '/api/me/guest', True), ('GET', '/sw.js', True),
    ('GET', '/api/games/abc/notebook', False), ('GET', '/api/games_search', False), ('GET', '/admin/users', False),
    ('GET', '/api/chat/messages', False), ('GET', '/api/me/export.json', False), ('GET', '/api/tokens', False),
    ('POST', '/api/games/abc/saves/auto', False), ('POST', '/logout', False), ('PUT', '/api/me/room', False),
    ('POST', '/api/playtime/sessions', False), ('GET', '/api/downloads/games/abc', False),
    ('GET', '/settings_panel', False),
])
def test_a_guest_looks_and_plays_and_nothing_else(method, path, ok):
    assert guest_mode.allowed(method, path) is ok


def _session_after(response):
    value = response.headers['set-cookie'].split('session=', 1)[1].split(';', 1)[0]
    return [(b'cookie', f'theme=x; session={value}'.encode())], value


def test_guest_mode_holds_until_the_pin(world, db_session):
    client, _users = world
    config = {'SECRET_KEY': SECRET}
    assert guest_mode.lock_of([(b'cookie', f"session={client.cookies['sam']}".encode())], config) is None
    assert client.request('POST', '/api/me/guest', as_user='sam', json={'pin': '12'}).status_code == 400
    locked = client.request('POST', '/api/me/guest', as_user='sam', json={'pin': '4711'})
    assert locked.status_code == 200, locked.text
    headers, cookie = _session_after(locked)
    assert guest_mode.lock_of(headers, config)
    client.cookies['guest'] = cookie
    assert client.request('GET', '/api/me/guest', as_user='guest').json()['guest'] is True
    assert client.request('DELETE', '/api/me/guest', as_user='guest', json={'pin': '0000'}).status_code == 403
    left = client.request('DELETE', '/api/me/guest', as_user='guest', json={'pin': '4711'})
    assert left.status_code == 200
    assert guest_mode.lock_of(_session_after(left)[0], config) is None
    assert not db_session.execute(select(GuestLock)).scalars().all()


def test_guessing_the_pin_soon_has_to_wait_and_the_password_still_works_later(world, db_session):
    client, _users = world
    client.cookies['guest'] = _session_after(
        client.request('POST', '/api/me/guest', as_user='sam', json={'pin': '4711'}))[1]
    for _ in range(guest_mode.TRIES):
        assert client.request('DELETE', '/api/me/guest', as_user='guest', json={'pin': '9999'}).status_code == 403
    assert client.request('DELETE', '/api/me/guest', as_user='guest', json={'pin': '4711'}).status_code == 429
    lock = db_session.execute(select(GuestLock)).scalars().one()
    lock.wait_until = datetime.now(timezone.utc) - timedelta(seconds=1)
    db_session.commit()
    assert client.request('DELETE', '/api/me/guest', as_user='guest',
                          json={'password': 'evenings-test-password'}).status_code == 200


def test_a_child_cannot_turn_guest_mode_on(world):
    client, _users = world
    assert client.request('POST', '/api/me/guest', as_user='kid', json={'pin': '4711'}).status_code == 403


def test_a_refused_page_leads_back_and_a_refused_request_says_why():
    async def answer(path):
        sent = []

        async def send(message):
            sent.append(message)

        await guest_mode.refuse(send, path)
        return sent

    page, call = asyncio.run(answer('/admin/users')), asyncio.run(answer('/api/tokens'))
    assert page[0]['status'] == 303 and (b'location', b'/discover') in page[0]['headers']
    assert call[0]['status'] == 403 and b'guest_mode' in call[1]['body']


# -- subscriptions --------------------------------------------------------------

def _store(lists, titles):
    def get(url, params):
        if url == subscriptions.LIST_URL:
            ids = lists.get(params['id'])
            if ids is None:
                raise OSError('gone')
            return [{'siglId': params['id']}, *({'id': value} for value in ids)]
        return {'Products': [{'ProductId': value, 'LocalizedProperties': [{'ProductTitle': titles[value]}]}
                             for value in params['bigIds'].split(',')]}
    return get


def test_wishes_in_a_subscription_are_named(world, db_session, monkeypatch):
    client, users = world
    pc, leaving = subscriptions.LISTS['gamepass-pc'], subscriptions.LISTS['leaving-pc']
    titles = {'9NAAAAAAAAA1': 'Harbor Racers® (Game Preview)', '9NAAAAAAAAA2': 'Other Game'}
    read = subscriptions.refresh(get=_store({pc: list(titles), leaving: ['9NAAAAAAAAA1']}, titles))
    assert read == {'gamepass-pc': 2, 'leaving-pc': 1}
    # A list that cannot be read, or comes back empty, keeps what it had.
    subscriptions.refresh(get=_store({pc: []}, titles))
    assert len(db_session.execute(select(SubscriptionGame).filter_by(service='gamepass-pc')).all()) == 2
    wish = GameRequest(user_id=users['sam'].id, title='harbor racers')
    db_session.add_all([wish, GameRequest(user_id=users['sam'].id, title='Nothing')])
    db_session.commit()
    monkeypatch.delenv('ENABLE_SUBSCRIPTION_CHECK', raising=False)
    assert client.request('GET', '/api/me/subscriptions', as_user='sam').json()['enabled'] is False
    monkeypatch.setenv('ENABLE_SUBSCRIPTION_CHECK', 'true')
    found = client.request('GET', '/api/me/subscriptions', as_user='sam').json()
    assert found['included'] == {str(wish.id): [
        {'service': 'gamepass-pc', 'name': 'Game Pass for PC', 'leaving': True}]}


@pytest.mark.parametrize('shop,plain', [
    ('Forza Horizon 5 Standard Edition', 'forza horizon 5'), ('Halo: The Master Chief Collection', None),
    ('Grounded for Windows', 'grounded'), ('Xbox', 'xbox'), ('ARK: Survival Evolved (Xbox One Edition)', None),
])
def test_shop_words_do_not_hide_a_title(shop, plain):
    key = subscriptions.title_key(shop)
    assert key == plain if plain else 'edition' not in key and key


# -- what was that game? ---------------------------------------------------------

def test_half_remembered_words_are_read_as_clues():
    clues = half_remembered.read("Late '90s top-down racer on the PS1, tiny boats, two players")
    assert clues['era'][:2] == (1995, 1999)
    assert clues['systems'] == [LibraryPlatform.PSX]
    assert (clues['views'], clues['modes']) == (['bird view / isometric'], ['multiplayer'])
    assert {'tiny', 'boats'} <= set(clues['words'])


def test_the_game_that_fits_most_comes_first_with_reasons(world, library, db_session):
    client, users = world
    genre = db_session.execute(select(Genre).filter_by(name='Platform')).scalars().first() or Genre(name='Platform')
    hedgehog = _game(db_session, library, 'Spike Dash', summary='A blue hedgehog runs through loops.',
                     first_release_date=datetime(1991, 6, 23), genres=[genre])
    _game(db_session, library, 'Blue Manor', summary='A quiet house.', first_release_date=datetime(2015, 1, 1))
    found = client.request('GET', '/api/remember?q=90s platformer with a blue hedgehog on the mega drive',
                           as_user='sam').json()
    best = found['games'][0]
    assert best['uuid'] == hedgehog.uuid and best['fits'] == best['of'] == 5
    assert 'from the 90s' in best['why'] and 'mentions “hedgehog”' in best['why']
    assert client.request('GET', '/api/remember?q=the game', as_user='sam').status_code == 400
    _shut_out(db_session, users['kid'])
    hidden = client.request('GET', '/api/remember?q=blue hedgehog', as_user='kid').json()['games']
    assert hedgehog.uuid not in [row['uuid'] for row in hidden]


def test_a_guest_does_not_see_what_the_member_plays():
    feed = {'feed_token': 'x', 'zones': [], 'sections': [
        {'identifier': name, 'games': [{'uuid': 'g'}]}
        for name in ('continue_playing', 'latest_games', 'because_you_played:42')]}
    shown = guest_mode.for_guest(feed)
    assert [row['identifier'] for row in shown['sections']] == ['latest_games']
    assert all(zone['slug'] != 'for-you' for zone in shown['zones'])
    assert shown['feed_token'] == 'x'
