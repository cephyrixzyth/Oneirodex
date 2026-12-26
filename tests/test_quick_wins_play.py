"""Hand-logged play, the tracker feed, the week summary, release calendars and metrics."""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import select

from oneirodex.models import Game, Library, ListFeed, PlaySession, User, UserGameProgress
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import list_feeds
from oneirodex.utils.dashboard_widget import render_prometheus
from oneirodex.utils.play_habits import week_summary
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

NOW = datetime.now(timezone.utc)


def _user(db_session, role='user'):
    uid = str(uuid4())
    row = User(name=f'pl_{uid[:8]}', email=f'pl_{uid[:8]}@example.com', role=role, user_id=uid, state=True)
    row.set_password('play-log-test-password')
    db_session.add(row)
    db_session.flush()
    return row


@pytest.fixture
def world(db_session):
    lib = Library(name=f'PL_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add(lib)
    db_session.flush()
    owner, other = _user(db_session), _user(db_session)
    games = [Game(uuid=str(uuid4()), name=name, library_uuid=lib.uuid) for name in ('Alpha', 'Beta')]
    db_session.add_all(games)
    db_session.commit()
    return JsonRoutesClient(build_harvest_member_routes, {'owner': owner, 'other': other}), owner, games


def _session(db_session, user, game, ended, seconds, client='web', status='ended'):
    ended = ended.replace(tzinfo=None)
    row = PlaySession(user_id=user.id, game_uuid=game.uuid, started_at=ended - timedelta(seconds=seconds),
                      last_heartbeat_at=ended, ended_at=ended, duration_seconds=seconds,
                      client=client, status=status)
    db_session.add(row)
    db_session.commit()
    return row


def _progress(db_session, user, game):
    db_session.expire_all()
    return db_session.execute(select(UserGameProgress).where(
        UserGameProgress.user_id == user.id, UserGameProgress.game_uuid == game.uuid)).scalar_one()


def test_log_counts_and_can_be_taken_back(world, db_session):
    client, owner, games = world
    first = client.request('POST', '/api/playtime/log', json={'game_uuid': games[0].uuid, 'minutes': 30}, as_user='owner')
    assert first.status_code == 201, first.text
    assert first.json()['session']['client'] == 'manual'
    old = client.request('POST', '/api/playtime/log', as_user='owner', json={
        'game_uuid': games[0].uuid, 'minutes': 60, 'note': 'on the real console',
        'started_at': (NOW - timedelta(days=3)).isoformat()})
    assert old.status_code == 201, old.text
    row = _progress(db_session, owner, games[0])
    assert (row.total_seconds, row.session_count) == (5400, 2)
    # The older session did not pull "last played" back.
    assert row.last_played_at > (NOW - timedelta(hours=1)).replace(tzinfo=None)

    gone = client.request('DELETE', f"/api/playtime/log/{first.json()['session']['id']}", as_user='owner')
    assert gone.status_code == 200, gone.text
    row = _progress(db_session, owner, games[0])
    assert (row.total_seconds, row.session_count) == (3600, 1)
    assert row.last_played_at < (NOW - timedelta(days=2)).replace(tzinfo=None)


@pytest.mark.parametrize('body', [
    {'minutes': 0}, {'minutes': 1441}, {'minutes': 'ten'}, {'minutes': True},
    {'minutes': 10, 'started_at': 'yesterday'}, {'minutes': 10, 'started_at': 5},
    {'minutes': 30, 'started_at': (NOW + timedelta(hours=2)).isoformat()},
])
def test_log_refuses_impossible_play(world, db_session, body):
    client, owner, games = world
    response = client.request('POST', '/api/playtime/log', json={'game_uuid': games[0].uuid, **body}, as_user='owner')
    assert response.status_code == 400, response.text
    assert db_session.execute(select(PlaySession).where(PlaySession.user_id == owner.id)).first() is None


def test_only_own_manual_sessions_can_go(world, db_session):
    client, owner, games = world
    timed = _session(db_session, owner, games[0], NOW, 600)
    assert client.request('DELETE', f'/api/playtime/log/{timed.id}', as_user='owner').status_code == 400
    assert client.request('DELETE', f'/api/playtime/log/{timed.id}', as_user='other').status_code == 404


def test_feed_pages_without_gaps_or_repeats(world, db_session):
    client, owner, games = world
    same = NOW - timedelta(hours=2)
    rows = [_session(db_session, owner, games[i % 2], same if i < 3 else same + timedelta(minutes=i), 60)
            for i in range(5)]
    _session(db_session, owner, games[0], NOW, 60, status='active')
    seen, cursor = [], ''
    for _ in range(4):
        page = client.request('GET', f'/api/playtime/feed?limit=2&cursor={cursor}', as_user='owner').json()
        seen += [item['id'] for item in page['sessions']]
        cursor = page['next_cursor']
    assert seen == [row.id for row in rows]
    assert page['sessions'] == [] and page['has_more'] is False
    assert client.request('GET', '/api/playtime/feed', as_user='other').json()['sessions'] == []
    since = (same + timedelta(minutes=1)).strftime('%Y-%m-%dT%H:%M:%SZ')
    assert len(client.request('GET', f'/api/playtime/feed?since={since}', as_user='owner').json()['sessions']) == 2
    for bad in ('cursor=x', 'cursor=2026_9999999999999', 'since=soon', 'limit=many'):
        assert client.request('GET', f'/api/playtime/feed?{bad}', as_user='owner').status_code == 400


def test_week_against_the_usual_week(world, db_session):
    _client, owner, games = world
    assert week_summary(owner) == {'seconds': 0, 'games': 0, 'usual_seconds': None, 'top_game': None}
    _session(db_session, owner, games[0], NOW - timedelta(days=1), 3600)
    _session(db_session, owner, games[1], NOW - timedelta(days=2), 600)
    assert week_summary(owner)['usual_seconds'] is None
    # Two earlier weeks, two hours in one of them: an hour is usual.
    _session(db_session, owner, games[0], NOW - timedelta(days=17), 7200)
    summary = week_summary(owner)
    assert (summary['seconds'], summary['games'], summary['usual_seconds']) == (4200, 2, 3600)
    assert summary['top_game']['name'] == 'Alpha'


def test_release_calendar_subscription(world, db_session, monkeypatch):
    client, _owner, _games = world
    monkeypatch.setattr(list_feeds, '_release_cache', None)
    calls = []

    def fake(**kwargs):
        calls.append(kwargs)
        return [{'igdb_id': 7, 'name': 'Swords, Shields; ' + 'ü' * 60, 'first_release_date': '2027-01-31'},
                {'igdb_id': 8, 'name': 'No date', 'first_release_date': None}]

    monkeypatch.setattr('oneirodex.utils.release_calendar.fetch_release_calendar', fake)
    made = client.request('POST', '/api/me/feeds', json={'kind': 'releases'}, as_user='owner')
    assert made.status_code == 201, made.text
    path = '/api/feeds/' + made.json()['ics_url'].rsplit('/', 1)[1]
    response = client.request('GET', path)
    assert response.status_code == 200
    assert response.headers['content-type'].startswith('text/calendar')
    lines = response.text.split('\r\n')
    assert all(len(line.encode()) <= 75 for line in lines)
    text = response.text.replace('\r\n ', '')
    assert 'DTSTART;VALUE=DATE:20270131\r\nDTEND;VALUE=DATE:20270201' in text
    assert 'SUMMARY:Swords\\, Shields\\; ' + 'ü' * 60 in text
    assert text.count('BEGIN:VEVENT') == 1
    assert 'out 2027-01-31' in client.request('GET', path.replace('.ics', '.rss')).text
    assert len(calls) == 1


def test_release_calendar_never_answers_empty_when_the_source_fails(world, db_session, monkeypatch):
    client, _owner, _games = world
    monkeypatch.setattr(list_feeds, '_release_cache', None)

    def down(*, status, **_kwargs):
        status['reason'] = 'igdb_not_configured'
        return []

    monkeypatch.setattr('oneirodex.utils.release_calendar.fetch_release_calendar', down)
    made = client.request('POST', '/api/me/feeds', json={'kind': 'releases'}, as_user='owner').json()
    assert client.request('GET', '/api/feeds/' + made['ics_url'].rsplit('/', 1)[1]).status_code == 503


def test_other_feeds_have_no_calendar(world, db_session):
    client, _owner, _games = world
    made = client.request('POST', '/api/me/feeds', json={'kind': 'favorites'}, as_user='owner').json()
    assert 'ics_url' not in made
    token = made['rss_url'].rsplit('/', 1)[1].removesuffix('.rss')
    assert client.request('GET', f'/api/feeds/{token}.ics').status_code == 404
    assert db_session.execute(select(ListFeed)).first()


def test_metrics_text(world, db_session):
    client, _owner, _games = world
    response = client.request('GET', '/api/metrics', as_user='owner')
    assert response.status_code == 200
    assert response.headers['content-type'].startswith('text/plain')
    assert '# TYPE oneirodex_games gauge\noneirodex_games ' in response.text
    assert 'oneirodex_members' not in response.text  # admin number
    assert client.request('GET', '/api/metrics').status_code == 302
    assert 'oneirodex_scan_running 1\n' in render_prometheus({'scan_running': True})
