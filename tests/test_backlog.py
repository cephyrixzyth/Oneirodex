"""The member backlog page's data: never started, left behind, owned elsewhere."""
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from uuid import uuid4

import pytest

from oneirodex.models import Game, Library, User, UserGameProgress, UserOwnedTitle, user_game_status
from oneirodex.platform import LibraryPlatform
from oneirodex.utils.backlog import build


@pytest.fixture
def member(db_session):
    uid = str(uuid4())
    row = User(name=f'bl_{uid[:8]}', email=f'bl_{uid[:8]}@example.com', role='user',
               user_id=uid, state=True)
    row.set_password('password123')
    db_session.add(row)
    db_session.commit()
    return row


@pytest.fixture
def library(db_session):
    lib = Library(name=f'BL_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(lib)
    db_session.commit()
    return lib


def _game(db_session, library, name, hltb=None):
    game = Game(uuid=str(uuid4()), name=name, library_uuid=library.uuid, hltb_main_story=hltb)
    db_session.add(game)
    db_session.commit()
    return game


def _status(db_session, user, game, status, source=None):
    db_session.execute(user_game_status.insert().values(
        user_id=user.id, game_uuid=game.uuid, status=status, source=source,
    ))
    db_session.commit()


def test_backlog_sorts_shortest_first_and_adds_up_hours(db_session, member, library):
    long_game = _game(db_session, library, 'Long one', 60.0)
    short_game = _game(db_session, library, 'Short one', 4.5)
    unknown = _game(db_session, library, 'Unknown length')
    for game in (long_game, short_game, unknown):
        _status(db_session, member, game, 'unplayed', 'auto' if game is short_game else None)

    with patch('oneirodex.utils.library_acl.user_can_access_game', return_value=True), \
            patch('oneirodex.utils.backlog._cover', return_value=None):
        data = build(member)

    assert [card['name'] for card in data['never_started']] == ['Short one', 'Long one', 'Unknown length']
    assert data['never_started'][0]['status_source'] == 'auto'
    assert data['totals'] == {'never_started': 3, 'hours_to_clear': 64.5, 'hours_known_for': 2}


def test_left_behind_needs_little_play_and_a_long_gap(db_session, member, library):
    now = datetime(2026, 12, 16, tzinfo=timezone.utc)
    stale = _game(db_session, library, 'Stale')
    recent = _game(db_session, library, 'Recent')
    long_played = _game(db_session, library, 'Long played')
    for game, seconds, days_ago in ((stale, 1800, 200), (recent, 1800, 5), (long_played, 20000, 200)):
        _status(db_session, member, game, 'unfinished')
        db_session.add(UserGameProgress(user_id=member.id, game_uuid=game.uuid, total_seconds=seconds,
                                        session_count=1, last_played_at=now - timedelta(days=days_ago)))
    db_session.commit()

    with patch('oneirodex.utils.library_acl.user_can_access_game', return_value=True), \
            patch('oneirodex.utils.backlog._cover', return_value=None):
        data = build(member, now=now)

    assert [card['name'] for card in data['left_behind']] == ['Stale']


def test_owned_elsewhere_lists_unplayed_store_titles_outside_the_library(db_session, member):
    db_session.add_all([
        UserOwnedTitle(user_id=member.id, store='steam', external_app_id='1', name='Never played',
                       playtime_minutes=0),
        UserOwnedTitle(user_id=member.id, store='steam', external_app_id='2', name='Played',
                       playtime_minutes=30),
        UserOwnedTitle(user_id=member.id, store='gog', external_app_id='3', name='No data'),
    ])
    db_session.commit()

    data = build(member)

    assert data['owned_elsewhere'] == [{'store': 'steam', 'name': 'Never played', 'external_app_id': '1'}]


def test_backlog_hides_games_the_member_cannot_open(db_session, member, library):
    hidden = _game(db_session, library, 'Hidden')
    _status(db_session, member, hidden, 'unplayed')

    with patch('oneirodex.utils.library_acl.user_can_access_game', return_value=False):
        data = build(member)

    assert data['never_started'] == []
