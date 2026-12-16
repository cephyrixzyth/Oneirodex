"""A member's own ratings and the tier list built from them."""
from unittest.mock import patch
from uuid import uuid4

import pytest

from oneirodex.models import Game, Library, User, user_game_status
from oneirodex.platform import LibraryPlatform
from oneirodex.utils import game_ratings


@pytest.fixture
def member(db_session):
    uid = str(uuid4())
    row = User(name=f'gr_{uid[:8]}', email=f'gr_{uid[:8]}@example.com', role='user',
               user_id=uid, state=True)
    row.set_password('password123')
    db_session.add(row)
    db_session.commit()
    return row


@pytest.fixture
def library(db_session):
    lib = Library(name=f'GR_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(lib)
    db_session.commit()
    return lib


def _game(db_session, library, name):
    game = Game(uuid=str(uuid4()), name=name, library_uuid=library.uuid)
    db_session.add(game)
    db_session.commit()
    return game


def test_tier_follows_rating():
    assert [game_ratings.tier_for(n) for n in (10, 9, 8, 7, 6, 5, 4, 3, 1)] == [
        'S', 'A', 'A', 'B', 'B', 'C', 'C', 'D', 'D']
    assert game_ratings.tier_for(None) is None
    assert game_ratings.rating_for_tier('a') == 9
    assert game_ratings.rating_for_tier('A', current=8) == 8
    assert game_ratings.rating_for_tier('B', current=9) == 7
    with pytest.raises(game_ratings.RatingError):
        game_ratings.rating_for_tier('Z')


def test_set_rating_saves_moves_and_clears(db_session, member, library):
    game = _game(db_session, library, 'Rated')
    assert game_ratings.set_rating(member.id, game.uuid, rating=8) == {'rating': 8, 'tier': 'A'}
    assert game_ratings.get_rating(member.id, game.uuid) == 8
    assert game_ratings.set_rating(member.id, game.uuid, tier='S') == {'rating': 10, 'tier': 'S'}
    with pytest.raises(game_ratings.RatingError):
        game_ratings.set_rating(member.id, game.uuid, rating=11)
    assert game_ratings.set_rating(member.id, game.uuid) == {'rating': None, 'tier': None}
    assert game_ratings.get_rating(member.id, game.uuid) is None


def test_tier_list_groups_rated_and_asks_for_finished(db_session, member, library):
    best = _game(db_session, library, 'Best')
    fine = _game(db_session, library, 'Fine')
    finished = _game(db_session, library, 'Finished, not rated')
    playing = _game(db_session, library, 'Still playing')
    game_ratings.set_rating(member.id, best.uuid, rating=10)
    game_ratings.set_rating(member.id, fine.uuid, rating=6)
    for game, status in ((best, 'completed'), (finished, 'beaten'), (playing, 'unfinished')):
        db_session.execute(user_game_status.insert().values(
            user_id=member.id, game_uuid=game.uuid, status=status))
    db_session.commit()

    with patch('oneirodex.utils.library_acl.user_can_access_game', return_value=True), \
            patch('oneirodex.utils.game_ratings._cover', return_value=None):
        data = game_ratings.tier_list(member)

    tiers = {row['tier']: [card['name'] for card in row['games']] for row in data['tiers']}
    assert tiers == {'S': ['Best'], 'A': [], 'B': ['Fine'], 'C': [], 'D': []}
    assert data['rated_count'] == 2
    assert [card['name'] for card in data['to_rate']] == ['Finished, not rated']
