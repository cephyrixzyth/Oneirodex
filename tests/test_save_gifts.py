"""Giving a copy of a save state to a friend."""

import io
from uuid import uuid4

import pytest
from sqlalchemy import select
from werkzeug.datastructures import FileStorage

from oneirodex.models import Game, Library, User, UserFriendship, UserNotification
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import emulator_saves as saves
from oneirodex.utils.library_acl import set_user_library_allowlist
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


def _user(db_session, name):
    uid = str(uuid4())
    row = User(name=f'{name}_{uid[:8]}', email=f'{uid[:8]}@example.com', role='user', user_id=uid, state=True)
    row.set_password('save-gift-test-password')
    db_session.add(row)
    db_session.flush()
    return row


def _put(user, game, slot, payload, filename='x.state'):
    saves.store_save(user_id=user.id, game_uuid=game.uuid, slot_name=slot,
                     file_storage=FileStorage(stream=io.BytesIO(payload), filename=filename))


@pytest.fixture
def world(db_session, tmp_path, monkeypatch):
    monkeypatch.setattr(saves, '_saves_root', lambda: str(tmp_path))
    monkeypatch.setattr(saves, 'save_sync_enabled', lambda: True)
    lib = Library(name=f'SG_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add(lib)
    db_session.flush()
    giver, friend, stranger = (_user(db_session, n) for n in ('giver', 'friend', 'stranger'))
    game = Game(uuid=str(uuid4()), name='Alpha', library_uuid=lib.uuid)
    db_session.add_all([game, UserFriendship(user_id=friend.id, friend_user_id=giver.id, status='accepted')])
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, {'giver': giver})
    return client, giver, friend, stranger, game


def _give(client, game, slot, user_id):
    return client.request('POST', f'/api/games/{game.uuid}/saves/{slot}/share', json={'user_id': user_id}, as_user='giver')


def test_a_friend_gets_their_own_copy(world, db_session):
    client, giver, friend, _stranger, game = world
    _put(giver, game, 'qs-boss', b'before the boss')
    first, second = (_give(client, game, 'qs-boss', friend.id) for _ in range(2))
    assert (first.status_code, second.status_code) == (201, 201), first.text
    assert first.json()['slot_name'] != second.json()['slot_name']
    rows = saves.list_saves(friend.id, game.uuid)
    assert [saves.read_save_bytes(row) for row in rows] == [b'before the boss'] * 2
    assert all(saves.is_state_slot(row) and len(row.slot_name) <= 64 for row in rows)
    assert [saves.read_save_bytes(row) for row in saves.list_saves(giver.id, game.uuid)] == [b'before the boss']
    note = db_session.execute(select(UserNotification).where(UserNotification.user_id == friend.id)).scalars().first()
    assert note.kind == 'save_gift'


def test_refusals_leave_nothing_behind(world, db_session):
    client, giver, friend, stranger, game = world
    _put(giver, game, 'qs-boss', b'state')
    _put(giver, game, saves.CLOUD_SRAM_SLOT, b'battery', filename='x.srm')
    assert _give(client, game, 'qs-boss', stranger.id).status_code == 404
    assert _give(client, game, 'qs-boss', giver.id).status_code == 404
    assert _give(client, game, 'qs-none', friend.id).status_code == 404
    assert _give(client, game, saves.CLOUD_SRAM_SLOT, friend.id).status_code == 400
    assert _give(client, game, 'qs-boss', str(friend.id)).status_code == 400
    assert saves.list_saves(friend.id, game.uuid) == []
    assert saves.list_saves(stranger.id, game.uuid) == []


def test_a_friend_who_cannot_see_the_game_or_is_full(world, db_session):
    client, giver, friend, _stranger, game = world
    _put(giver, game, 'qs-boss', b'state')
    for number in range(saves.MAX_SLOTS_PER_GAME):
        _put(friend, game, f'qs-{number}', b'mine')
    full = _give(client, game, 'qs-boss', friend.id)
    assert full.status_code == 400 and 'no room' in full.text
    other = Library(name=f'SG_{uuid4().hex[:6]}', platform=LibraryPlatform.NES)
    db_session.add(other)
    db_session.commit()
    friend.role = 'child'
    set_user_library_allowlist(friend.id, [other.uuid])
    db_session.commit()
    hidden = _give(client, game, 'qs-boss', friend.id)
    assert hidden.status_code == 400 and 'cannot see' in hidden.text
