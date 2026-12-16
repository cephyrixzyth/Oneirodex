"""Year in review, worked out from play sessions."""
from datetime import datetime, timezone
from unittest.mock import patch
from uuid import uuid4

import pytest

from oneirodex.models import Game, Library, PlaySession, User, user_game_status
from oneirodex.platform import LibraryPlatform
from oneirodex.utils import game_ratings
from oneirodex.utils.year_review import build, share_svg


@pytest.fixture
def member(db_session):
    uid = str(uuid4())
    row = User(name=f'yr_{uid[:8]}', email=f'yr_{uid[:8]}@example.com', role='user',
               user_id=uid, state=True)
    row.set_password('password123')
    db_session.add(row)
    db_session.commit()
    return row


@pytest.fixture
def library(db_session):
    lib = Library(name=f'YR_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add(lib)
    db_session.commit()
    return lib


def _game(db_session, library, name):
    game = Game(uuid=str(uuid4()), name=name, library_uuid=library.uuid)
    db_session.add(game)
    db_session.commit()
    return game


def _session(db_session, user, game, when, seconds, client='web'):
    db_session.add(PlaySession(user_id=user.id, game_uuid=game.uuid, started_at=when,
                               last_heartbeat_at=when, ended_at=when, duration_seconds=seconds,
                               client=client, status='ended'))
    db_session.commit()


def test_year_in_review_adds_up_the_year(db_session, member, library):
    big = _game(db_session, library, 'Big game')
    small = _game(db_session, library, 'Small game')
    _session(db_session, member, small, datetime(2026, 1, 2, 20), 1800)
    _session(db_session, member, big, datetime(2026, 3, 3, 20), 7200)
    _session(db_session, member, big, datetime(2026, 3, 4, 20), 3600)
    _session(db_session, member, big, datetime(2026, 3, 5, 12), 36000, client='steam')
    _session(db_session, member, big, datetime(2025, 12, 30, 20), 9999)  # last year
    db_session.execute(user_game_status.insert().values(
        user_id=member.id, game_uuid=big.uuid, status='beaten', updated_at=datetime(2026, 3, 6)))
    db_session.commit()
    game_ratings.set_rating(member.id, big.uuid, rating=9)

    with patch('oneirodex.utils.library_acl.user_can_access_game', return_value=True), \
            patch('oneirodex.utils.year_review._cover', return_value=None):
        review = build(member, 2026, now=datetime(2026, 12, 16, tzinfo=timezone.utc))

    assert review['total_seconds'] == 1800 + 7200 + 3600 + 36000
    assert review['games_played'] == 2
    assert review['active_days'] == 4
    assert review['longest_streak'] == 3
    assert [game['name'] for game in review['top_games']] == ['Big game', 'Small game']
    assert review['busiest_month'] == 'March'
    # The Steam lump is play, but not one sitting.
    assert review['longest_session']['seconds'] == 7200
    assert review['first_game']['name'] == 'Small game'
    assert review['platforms'][0]['platform'] == LibraryPlatform.SNES.value
    assert [game['name'] for game in review['finished']] == ['Big game']
    assert review['top_rated']['rating'] == 9
    assert review['years'][:2] == [2026, 2025]
    svg = share_svg(review, member.name)
    assert '2026 in review' in svg and 'Big game' in svg


def test_offset_moves_a_late_session_into_the_old_year(db_session, member, library):
    game = _game(db_session, library, 'New year game')
    # 02:00 UTC on Jan 1 is 21:00 on Dec 31 in UTC-5.
    _session(db_session, member, game, datetime(2027, 1, 1, 2), 600)
    with patch('oneirodex.utils.library_acl.user_can_access_game', return_value=True), \
            patch('oneirodex.utils.year_review._cover', return_value=None):
        assert build(member, 2026, offset_minutes=-300)['total_seconds'] == 600
        assert build(member, 2027, offset_minutes=-300)['total_seconds'] == 0
        assert build(member, 2027)['total_seconds'] == 600


def test_empty_year_is_calm(db_session, member):
    review = build(member, 2026)
    assert review['total_seconds'] == 0
    assert review['top_games'] == [] and review['busiest_month'] is None
    assert 'No play yet' in share_svg(review, member.name)
