"""Steam "now playing" in friends' presence."""
from unittest.mock import patch
from uuid import uuid4

import pytest

from oneirodex.models import Game, Library, StoreAccount, User, UserOwnedTitle, UserPreference
from oneirodex.platform import LibraryPlatform
from oneirodex.utils import steam_presence


@pytest.fixture(autouse=True)
def _fresh_cache():
    steam_presence.clear_cache()
    with patch('oneirodex.utils.store_ownership_common.get_steam_web_api_key', return_value='k'):
        yield
    steam_presence.clear_cache()


def _member(db_session, steam_id=None, share=True):
    uid = str(uuid4())
    row = User(name=f'sp_{uid[:8]}', email=f'sp_{uid[:8]}@example.com', role='user',
               user_id=uid, state=True)
    row.set_password('password123')
    db_session.add(row)
    db_session.commit()
    if steam_id:
        db_session.add(StoreAccount(user_id=row.id, store='steam', external_account_id=steam_id))
    if not share:
        db_session.add(UserPreference(user_id=row.id, share_activity=False))
    db_session.commit()
    return row


def test_friend_playing_on_steam_shows_with_library_link(db_session):
    lib = Library(name=f'SP_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(lib)
    db_session.commit()
    game = Game(uuid=str(uuid4()), name='Library copy', library_uuid=lib.uuid)
    db_session.add(game)
    db_session.commit()
    friend = _member(db_session, steam_id='76561190000000001')
    db_session.add(UserOwnedTitle(user_id=friend.id, store='steam', external_app_id='620',
                                  name='Portal 2', matched_game_uuid=game.uuid))
    db_session.commit()
    calls = []

    def fake_fetch(ids, key):
        calls.append(list(ids))
        return {'76561190000000001': {'app_id': '620', 'name': 'Portal 2'}}

    rows = [{'user_id': friend.id, 'status': 'online', 'game_uuid': None, 'game_name': None}]
    with patch('oneirodex.utils.library_acl.user_can_access_game', return_value=True):
        steam_presence.apply_to_presence(rows, fetch=fake_fetch, now=100.0)
    assert rows[0] == {'user_id': friend.id, 'status': 'in-game', 'game_uuid': game.uuid,
                       'game_name': 'Portal 2', 'via': 'steam'}
    # Cached for a minute: a second look does not ask Steam again.
    steam_presence.steam_now_playing([friend.id], fetch=fake_fetch, now=130.0)
    assert len(calls) == 1
    steam_presence.steam_now_playing([friend.id], fetch=fake_fetch, now=200.0)
    assert len(calls) == 2


def test_hidden_or_unlinked_members_are_never_asked(db_session):
    private = _member(db_session, steam_id='76561190000000002', share=False)
    unlinked = _member(db_session)
    calls = []
    result = steam_presence.steam_now_playing(
        [private.id, unlinked.id], fetch=lambda ids, key: calls.append(ids) or {}, now=1.0)
    assert result == {} and calls == []


def test_oneirodex_play_wins_and_steam_errors_are_quiet(db_session):
    friend = _member(db_session, steam_id='76561190000000003')
    rows = [{'user_id': friend.id, 'status': 'in-game', 'game_uuid': 'x', 'game_name': 'Here'}]

    def broken(ids, key):
        raise RuntimeError('boom')

    steam_presence.apply_to_presence(rows, fetch=broken, now=1.0)
    assert rows[0]['game_name'] == 'Here'
    other = [{'user_id': friend.id, 'status': 'offline'}]
    steam_presence.apply_to_presence(other, fetch=broken, now=1.0)
    assert other[0]['status'] == 'offline'
