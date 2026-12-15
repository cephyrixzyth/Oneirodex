"""Play heatmap and session notes (INSP-19)."""

from datetime import date, datetime, timezone
from uuid import uuid4

import pytest

from oneirodex.models import Game, Library, PlaySession, User
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils.play_habits import heatmap
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


def _member(db_session, prefix):
    uid = str(uuid4())
    row = User(name=f'{prefix}_{uid[:8]}', email=f'{prefix}_{uid[:8]}@example.com',
               role='user', user_id=uid, state=True)
    row.set_password('habits-test-password')
    db_session.add(row)
    db_session.flush()
    return row


@pytest.fixture
def played(db_session):
    lib = Library(name=f'HabitLib_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add(lib)
    db_session.flush()
    game = Game(uuid=str(uuid4()), name='Habit Game', library_uuid=lib.uuid)
    db_session.add(game)
    member = _member(db_session, 'player')
    other = _member(db_session, 'other')
    sessions = [
        PlaySession(user_id=member.id, game_uuid=game.uuid, status='ended', duration_seconds=600,
                    started_at=datetime(2026, 12, 13, 20, 0)),
        # 02:30 UTC on the 15th is the evening of the 14th at UTC-5.
        PlaySession(user_id=member.id, game_uuid=game.uuid, status='ended', duration_seconds=900,
                    started_at=datetime(2026, 12, 15, 2, 30)),
        PlaySession(user_id=other.id, game_uuid=game.uuid, status='ended', duration_seconds=999,
                    started_at=datetime(2026, 12, 14, 12, 0)),
    ]
    db_session.add_all(sessions)
    db_session.commit()
    return member, other, game, sessions


def test_heatmap_uses_the_local_day_and_counts_streaks(played):
    member, _other, _game, _sessions = played
    utc = heatmap(member, days=30, today=date(2026, 12, 15))
    assert utc['days'] == {'2026-12-13': 600, '2026-12-15': 900}
    assert utc['current_streak'] == 1
    local = heatmap(member, days=30, offset_minutes=-300, today=date(2026, 12, 14))
    assert local['days'] == {'2026-12-13': 600, '2026-12-14': 900}
    assert local['current_streak'] == 2 and local['longest_streak'] == 2


def test_notes_are_owner_only(played):
    member, other, _game, sessions = played
    client = JsonRoutesClient(build_harvest_member_routes, {'member': member, 'other': other})
    path = f'/api/playtime/sessions/{sessions[0].id}/note'
    assert client.request('PUT', path, as_user='other', json={'note': 'mine now'}).status_code == 404
    saved = client.request('PUT', path, as_user='member', json={'note': '  Beat the first boss  '})
    assert saved.status_code == 200 and saved.json()['session']['note'] == 'Beat the first boss'
    assert client.request('PUT', path, as_user='member', json={'note': 'x' * 1001}).status_code == 400
    recent = client.request('GET', '/api/playtime/recent', as_user='member').json()['sessions']
    assert [row['note'] for row in recent if row['id'] == sessions[0].id] == ['Beat the first boss']
    assert all(row['user_id'] == member.id for row in recent)
    heat = client.request('GET', '/api/playtime/heatmap?days=7', as_user='member')
    assert heat.status_code == 200 and 'days' in heat.json()


def test_streak_is_still_alive_before_todays_first_session(played):
    member, _other, _game, _sessions = played
    # Played on the 15th (UTC); on the 16th with nothing yet, the streak holds.
    next_day = heatmap(member, days=30, today=date(2026, 12, 16))
    assert next_day['current_streak'] == 1
    # A whole day without play ends it.
    assert heatmap(member, days=30, today=date(2026, 12, 17))['current_streak'] == 0
