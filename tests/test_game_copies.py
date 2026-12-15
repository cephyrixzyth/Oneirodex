"""Member-private copy records (INSP-18)."""

from uuid import uuid4

import pytest

from oneirodex.models import Game, Library, User
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


def _member(db_session, prefix, role='user'):
    uid = str(uuid4())
    row = User(name=f'{prefix}_{uid[:8]}', email=f'{prefix}_{uid[:8]}@example.com',
               role=role, user_id=uid, state=True)
    row.set_password('copies-test-password')
    db_session.add(row)
    db_session.flush()
    return row


@pytest.fixture
def setup(db_session):
    lib = Library(name=f'CopyLib_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add(lib)
    db_session.flush()
    game = Game(uuid=str(uuid4()), name='Shelf Game', library_uuid=lib.uuid)
    db_session.add(game)
    owner = _member(db_session, 'owner')
    other = _member(db_session, 'other')
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, {'owner': owner, 'other': other})
    return client, game


def test_copy_lifecycle_is_private_to_its_member(setup):
    client, game = setup
    base = f'/api/games/{game.uuid}/copies'
    created = client.request('POST', base, as_user='owner', json={
        'condition': 'good', 'completeness': 'cib', 'price_paid': '24.5', 'currency': 'usd',
        'acquired_on': '2026-11-01', 'location': 'Shelf B', 'lent_to': 'Sam', 'notes': 'Manual creased',
    })
    assert created.status_code == 201, created.text
    copy = created.json()['copy']
    assert copy['price_paid'] == '24.50' and copy['currency'] == 'USD' and copy['kind'] == 'physical'

    assert client.request('GET', base, as_user='other').json()['copies'] == []
    assert client.request('PUT', f'{base}/{copy["id"]}', as_user='other', json={'lent_to': None}).status_code == 404

    updated = client.request('PUT', f'{base}/{copy["id"]}', as_user='owner', json={'lent_to': None})
    assert updated.json()['copy']['lent_to'] is None
    assert updated.json()['copy']['location'] == 'Shelf B'

    shelf = client.request('GET', '/api/me/copies', as_user='owner').json()
    assert shelf['count'] == 1 and shelf['copies'][0]['game_name'] == 'Shelf Game'
    assert shelf['lent_out'] == []

    assert client.request('DELETE', f'{base}/{copy["id"]}', as_user='owner').status_code == 200
    assert client.request('GET', base, as_user='owner').json()['copies'] == []


@pytest.mark.parametrize('body', [
    {'condition': 'pristine'}, {'completeness': 'half'}, {'price_paid': 'cheap'},
    {'price_paid': '-1'}, {'currency': 'dollars'}, {'acquired_on': 'last week'},
    {'notes': 'x' * 2001}, {'kind': 'rental'},
])
def test_bad_fields_are_refused(setup, body):
    client, game = setup
    response = client.request('POST', f'/api/games/{game.uuid}/copies', as_user='owner', json=body)
    assert response.status_code == 400


def test_signed_out_and_unknown_games(setup):
    client, game = setup
    assert client.request('GET', f'/api/games/{game.uuid}/copies').status_code == 302
    assert client.request('GET', f'/api/games/{uuid4()}/copies', as_user='owner').status_code == 404
