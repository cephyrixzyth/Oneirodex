"""Gamepad-to-keyboard profiles (INSP-25)."""

from uuid import uuid4

import pytest

from oneirodex.models import Game, Library, User
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


@pytest.fixture
def setup(db_session):
    lib = Library(name=f'PadLib_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(lib)
    db_session.flush()
    game = Game(uuid=str(uuid4()), name='Keyboard Game', library_uuid=lib.uuid)
    db_session.add(game)
    users = {}
    for name in ('me', 'other'):
        uid = str(uuid4())
        user = User(name=f'pad_{uid[:8]}', email=f'pad_{uid[:8]}@example.com', role='user',
                    user_id=uid, state=True)
        user.set_password('pad-test-password')
        db_session.add(user)
        users[name] = user
    db_session.commit()
    return JsonRoutesClient(build_harvest_member_routes, users), game


def test_profile_round_trip_and_isolation(setup):
    client, game = setup
    url = f'/api/games/{game.uuid}/controller_profile'
    empty = client.request('GET', url, as_user='me').json()
    assert empty['profile'] is None
    assert 'dpad_up' in empty['controls'] and 'Space' in empty['keys']

    saved = client.request('PUT', url, as_user='me',
                           json={'mapping': {'a': 'Space', 'start': 'Enter', 'dpad_up': 'Up', 'b': ''}})
    assert saved.status_code == 200
    assert saved.json()['profile']['mapping'] == {'a': 'Space', 'start': 'Enter', 'dpad_up': 'Up'}
    assert client.request('GET', url, as_user='other').json()['profile'] is None

    bad = client.request('PUT', url, as_user='me', json={'mapping': {'a': 'rm -rf'}})
    assert bad.status_code == 400
    bad = client.request('PUT', url, as_user='me', json={'mapping': {'turbo': 'A'}})
    assert bad.status_code == 400

    assert client.request('DELETE', url, as_user='me').json()['profile'] is None
    assert client.request('GET', url, as_user='me').json()['profile'] is None
