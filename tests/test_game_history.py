"""Game history timeline: library events plus only the asking member's own."""

from datetime import date, datetime, timezone
from uuid import uuid4

import pytest

from oneirodex.models import (
    DownloadRequest, Game, GameUpdate, Library, PlaySession, User, UserGameCopy,
)
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


def _member(db_session, prefix):
    uid = str(uuid4())
    row = User(name=f'{prefix}_{uid[:8]}', email=f'{prefix}_{uid[:8]}@example.com',
               role='user', user_id=uid, state=True)
    row.set_password('history-test-password')
    db_session.add(row)
    db_session.flush()
    return row


@pytest.fixture
def setup(db_session):
    lib = Library(name=f'HistLib_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add(lib)
    db_session.flush()
    game = Game(uuid=str(uuid4()), name='Timeline Game', library_uuid=lib.uuid,
                first_release_date=datetime(1998, 11, 21),
                date_created=datetime(2025, 1, 5, tzinfo=timezone.utc))
    db_session.add(game)
    db_session.flush()
    me = _member(db_session, 'histme')
    other = _member(db_session, 'histother')
    db_session.add_all([
        GameUpdate(game_uuid=game.uuid, file_path='/lib/updates/v1.1.zip',
                   created_at=datetime(2025, 3, 1, tzinfo=timezone.utc)),
        DownloadRequest(user_id=me.id, game_uuid=game.uuid, status='available',
                        request_time=datetime(2025, 2, 1, tzinfo=timezone.utc)),
        DownloadRequest(user_id=other.id, game_uuid=game.uuid, status='available',
                        request_time=datetime(2025, 2, 2, tzinfo=timezone.utc)),
        PlaySession(user_id=me.id, game_uuid=game.uuid, status='ended', duration_seconds=3900,
                    started_at=datetime(2025, 4, 1, 20, tzinfo=timezone.utc), note='water temple'),
        PlaySession(user_id=other.id, game_uuid=game.uuid, status='ended', duration_seconds=60,
                    started_at=datetime(2025, 4, 2, tzinfo=timezone.utc)),
        UserGameCopy(user_id=me.id, game_uuid=game.uuid, kind='physical', condition='good',
                     acquired_on=date(2024, 12, 24), lent_to='Sam', lent_on=date(2025, 5, 1)),
    ])
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, {'me': me, 'other': other})
    return client, game


def test_timeline_merges_library_and_own_events(setup):
    client, game = setup
    res = client.request('GET', f'/api/games/{game.uuid}/history', as_user='me')
    assert res.status_code == 200, res.text
    events = res.json()['events']
    kinds = [event['kind'] for event in events]
    assert kinds == ['lent', 'play', 'update', 'download', 'added', 'copy', 'released']
    play = events[1]
    assert play['title'] == 'You played for 1 h 5 min' and play['detail'] == 'water temple'
    assert play['mine'] is True
    assert events[2]['detail'] == 'v1.1.zip' and events[2]['mine'] is False
    assert events[0]['title'] == 'You lent it to Sam'


def test_other_members_see_only_their_own_activity(setup):
    client, game = setup
    events = client.request('GET', f'/api/games/{game.uuid}/history', as_user='other').json()['events']
    mine = [event for event in events if event['mine']]
    assert [event['kind'] for event in mine] == ['play', 'download']
    assert all('water temple' != event['detail'] for event in events)
    assert client.request('GET', f'/api/games/{uuid4()}/history', as_user='me').status_code == 404
