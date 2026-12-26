"""What should I play, and what the play history adds up to."""

import random
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

from oneirodex.models import Game, Library, PlaySession, User, UserGameProgress, UserPreference, user_game_status
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import retroachievements
from oneirodex.utils.play_insights import build, rarest_unlock
from oneirodex.utils.play_next import pick
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

NOW = datetime(2026, 6, 15, 20, 0, tzinfo=timezone.utc)


@pytest.fixture
def world(db_session):
    lib = Library(name=f'PN_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    uid = str(uuid4())
    user = User(name=f'pn_{uid[:8]}', email=f'pn_{uid[:8]}@example.com', role='user', user_id=uid, state=True)
    user.set_password('play-next-test-password')
    db_session.add_all([lib, user])
    db_session.flush()

    def game(name, **extra):
        row = Game(uuid=str(uuid4()), name=name, library_uuid=lib.uuid, **extra)
        db_session.add(row)
        db_session.flush()
        return row

    def played(row, seconds, *, started=NOW - timedelta(days=2), client='web'):
        started = started.replace(tzinfo=None)
        db_session.add(PlaySession(
            user_id=user.id, game_uuid=row.uuid, started_at=started, duration_seconds=seconds,
            last_heartbeat_at=started, ended_at=started + timedelta(seconds=seconds), client=client, status='ended'))
        db_session.flush()

    def progress(row, hours, *, days_ago=2):
        db_session.add(UserGameProgress(
            user_id=user.id, game_uuid=row.uuid, total_seconds=int(hours * 3600), session_count=1,
            last_played_at=(NOW - timedelta(days=days_ago)).replace(tzinfo=None)))
        db_session.flush()

    def status(row, value):
        db_session.execute(user_game_status.insert().values(user_id=user.id, game_uuid=row.uuid, status=value))

    return user, game, played, progress, status


def _pick(user, time, **extra):
    return {row['name']: row['reason'] for row in pick(user, time, rng=random.Random(1), now=NOW, **extra)}


def test_a_short_break_offers_games_usually_played_briefly(world):
    user, game, played, _progress, _status = world
    brief, lengthy, twice = game('Brief'), game('Lengthy'), game('Twice')
    for _ in range(3):
        played(brief, 720)
        played(lengthy, 7200)
        # A store reports a day in one lump, so it is not a sitting.
        played(twice, 600, client='steam')
    assert _pick(user, 'short') == {'Brief': 'You usually play this for about 12 minutes.'}


def test_an_evening_offers_endings_and_games_under_way(world):
    user, game, _played, progress, status = world
    nearly, going, tiny = game('Nearly', hltb_main_story=10), game('Going', hltb_main_story=30), game(
        'Tiny', hltb_main_story=2)
    done, nope = game('Done', hltb_main_story=2), game('Nope', hltb_main_story=2)
    game('Unknown')
    progress(nearly, 9)
    progress(going, 5)
    status(done, 'beaten')
    status(nope, 'wont_play')
    assert _pick(user, 'evening') == {
        'Nearly': 'You are about 1 hour from the end of the story.',
        'Going': 'You are 5 hours in, and the story takes about 30 hours.',
        'Tiny': 'You can see the whole story in about 2 hours.',
    }
    assert 'Tiny' not in _pick(user, 'evening', exclude=[tiny.uuid])


def test_a_long_day_offers_long_stories(world):
    user, game, _played, progress, _status = world
    game('Epic', hltb_main_story=60)
    half = game('Half', hltb_main_story=20)
    game('Quick', hltb_main_story=3)
    progress(half, 8, days_ago=200)
    assert _pick(user, 'long') == {
        'Epic': 'About 60 hours of story, and you have not started it.',
        'Half': 'About 12 hours of story still to go.',
    }


def test_the_route_refuses_an_unknown_time(world, db_session):
    user = world[0]
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, {'owner': user})
    assert client.request('GET', '/api/me/play-next?time=forever', as_user='owner').status_code == 400
    assert client.request('GET', '/api/me/play-next?time=long', as_user='owner').json()['games'] == []
    assert client.request('GET', '/api/playtime/insights', as_user='owner').status_code == 200
    assert client.request('GET', '/api/playtime/rarest-unlock', as_user='owner').json()['unlock'] is None


def test_insights_follow_the_members_own_clock(world):
    user, game, played, progress, _status = world
    old = game('Old', first_release_date=datetime(1994, 1, 1))
    new = game('New', first_release_date=datetime(2021, 1, 1))
    played(old, 5400, started=datetime(2026, 6, 10, 23, 30, tzinfo=timezone.utc))
    played(old, 600, started=datetime(2026, 6, 12, 10, 0, tzinfo=timezone.utc))
    # The biggest single row, but a store total: it makes the longest day, not the longest sitting.
    played(new, 20000, started=datetime(2026, 6, 13, 0, 0, tzinfo=timezone.utc), client='psn')
    progress(old, 2)
    progress(new, 5)
    result = build(user, offset_minutes=120)
    # 23:30 UTC is 01:30 the next morning here; it runs to 03:00.
    assert result['hours'][1:4] == [1800, 3600, 0]
    assert result['hours'][12] == 600
    assert sum(result['hours']) == 6000
    assert result['longest_sitting'] == {'uuid': old.uuid, 'name': 'Old', 'seconds': 5400, 'date': '2026-06-11'}
    assert result['longest_day'] == {
        'date': '2026-06-13', 'seconds': 20000, 'top_game': {'uuid': new.uuid, 'name': 'New'}}
    assert result['most_returned'] == {'uuid': old.uuid, 'name': 'Old', 'sessions': 2}
    assert result['eras'] == [{'decade': 1990, 'seconds': 7200}, {'decade': 2020, 'seconds': 18000}]


def test_the_rarest_unlock_is_the_one_fewest_players_have(world, db_session, monkeypatch):
    user, game, _played, progress, _status = world
    row = game('Set', ra_game_id=77, ra_achievements=3)
    obscure = game('Obscure', ra_game_id=78, ra_achievements=1)
    progress(row, 1)
    progress(obscure, 1)
    assert rarest_unlock(user) is None
    db_session.add(UserPreference(user_id=user.id, ra_username='someone'))
    db_session.flush()
    db_session.refresh(user)

    def unlock(number, awarded, earned):
        return {'ID': number, 'Title': f'T{number}', 'NumAwarded': awarded,
                'DateEarned': '2026-01-01' if earned else None}

    sets = {
        77: {'NumDistinctPlayers': 1000, 'Achievements': {
            '1': unlock(1, 900, True), '2': unlock(2, 50, True), '3': unlock(3, 1, False)}},
        # Two people have tried this one, so half of them is not rare or common.
        78: {'NumDistinctPlayers': 2, 'Achievements': {'4': unlock(4, 0, True)}},
    }
    monkeypatch.setattr(retroachievements, 'configured', lambda: True)
    monkeypatch.setattr(retroachievements, '_api_get', lambda _endpoint, params: sets[params['g']])
    retroachievements.clear_progress_cache()
    found = rarest_unlock(user)
    retroachievements.clear_progress_cache()
    assert (found['title'], found['share'], found['game']['name']) == ('T2', 0.05, 'Set')
