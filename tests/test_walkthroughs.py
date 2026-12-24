"""First-load walkthroughs: offered once per account."""

from uuid import uuid4

import pytest

from oneirodex.models import User
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

URL = '/api/me/walkthroughs'


@pytest.fixture
def client(db_session):
    users = {}
    for role in ('child', 'user', 'admin'):
        uid = str(uuid4())
        users[role] = User(name=f'{role}_{uid[:8]}', email=f'{role}_{uid[:8]}@example.com',
                           role=role, user_id=uid, state=True)
        users[role].set_password('walkthrough-test-password')
    db_session.add_all(users.values())
    db_session.commit()
    return JsonRoutesClient(build_harvest_member_routes, users)


@pytest.mark.parametrize('role', ['child', 'user'])
def test_member_is_offered_the_tour_until_it_is_done(client, role):
    assert client.request('GET', URL, as_user=role).json()['done'] == {'member': False}
    saved = client.request('PUT', URL, as_user=role, json={'done': 'member'})
    assert saved.status_code == 200 and saved.json()['done'] == {'member': True}
    assert client.request('GET', URL, as_user=role).json()['done'] == {'member': True}
    # The admin tour is not theirs to finish.
    assert client.request('PUT', URL, as_user=role, json={'done': 'admin'}).status_code == 400


def test_admin_has_two_separate_tours(client):
    client.request('PUT', URL, as_user='admin', json={'done': 'admin'})
    assert client.request('GET', URL, as_user='admin').json()['done'] == {'member': False, 'admin': True}
    client.request('PUT', URL, as_user='admin', json={'done': 'member'})
    client.request('PUT', URL, as_user='admin', json={'done': 'member'})
    assert client.request('GET', URL, as_user='admin').json()['done'] == {'member': True, 'admin': True}


@pytest.mark.parametrize('body', [{}, {'done': 'other'}, {'done': ['member']}, []])
def test_unknown_walkthrough_is_refused(client, body):
    assert client.request('PUT', URL, as_user='user', json=body).status_code == 400
