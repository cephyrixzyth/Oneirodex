"""Per-route refusal options on the shared JSON route class."""
from __future__ import annotations

from uuid import uuid4

import pytest

from oneirodex.models import User
from oneirodex.runtime_native.json_routes import (
    ROUTE_DEFAULTS, JsonRoutes, refuse_json, refuse_to_login,
)
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


def _user(db_session, role):
    uid = str(uuid4())
    row = User(name=f'{role}_{uid[:8]}', email=f'{role}_{uid[:8]}@example.com',
               role=role, user_id=uid, state=True)
    row.set_password('route-options-password')
    db_session.add(row)
    db_session.flush()
    return row


@pytest.fixture
def client(db_session):
    seen = []

    def build(flask_app, **wiring):
        routes = JsonRoutes(flask_app, **wiring, defaults={'errors': 'propagate'})
        routes.add('/api/plain', ['GET', 'POST'], lambda ctx: {'role': ctx.user.role})
        routes.add('/api/bare', ['GET'], lambda ctx: {'role': ctx.user.role},
                   envelope=False, no_store=False)
        routes.add('/api/admin-words', ['GET'], lambda ctx: {}, role='admin',
                   below_role=refuse_json('Admin required', status=403))
        routes.add('/admin/page-style', ['GET'], lambda ctx: {}, role='admin',
                   below_role=refuse_to_login(message='Admins only.', include_next=False))
        routes.add('/api/role-first', ['GET'], lambda ctx: {}, role='admin',
                   signed_out=refuse_json('Sign in required', 'unauthorized', status=401),
                   checks=('signed_in', 'role', 'csrf', 'scope'))
        routes.add('/api/late-body', ['POST'], lambda ctx: seen.append(ctx.body) or {},
                   role='admin', body_after_checks=True, raw_body=True)
        return routes

    users = {'member': _user(db_session, 'user'), 'admin': _user(db_session, 'admin')}
    db_session.commit()
    client = JsonRoutesClient(build, users)
    client.seen = seen
    return client


def test_defaults_are_unchanged(client):
    assert client.request('GET', '/api/plain').status_code == 302
    response = client.request('GET', '/api/plain', as_user='member')
    assert response.json()['role'] == 'user'
    assert response.headers['cache-control'] == 'no-store'


def test_bare_payload_and_cache_header_left_alone(client):
    response = client.request('GET', '/api/bare', as_user='member')
    assert response.json() == {'role': 'user'}
    assert 'cache-control' not in response.headers


def test_below_role_answers_in_the_route_own_words(client):
    response = client.request('GET', '/api/admin-words', as_user='member')
    assert response.status_code == 403
    assert 'Admin required' in response.text
    assert client.request('GET', '/api/admin-words', as_user='admin').status_code == 200


def test_below_role_can_send_a_page_caller_to_sign_in(client):
    response = client.request('GET', '/admin/page-style', as_user='member')
    assert response.status_code == 302
    assert response.headers['location'].endswith('/login')


def test_signed_out_refusal_and_check_order(client):
    response = client.request('GET', '/api/role-first')
    assert response.status_code == 401
    assert 'Sign in required' in response.text


def test_body_is_not_read_for_a_refused_caller(client):
    assert client.request('POST', '/api/late-body', as_user='member',
                          content=b'payload').status_code == 403
    assert client.seen == []
    assert client.request('POST', '/api/late-body', as_user='admin',
                          content=b'payload').status_code == 200
    assert client.seen == [b'payload']


def test_unknown_option_and_bad_order_are_rejected():
    routes = JsonRoutes(None, find_user=None, find_token=None, commit_token_touch=None)
    with pytest.raises(TypeError):
        routes.add('/x', ['GET'], lambda ctx: {}, rol='admin')
    with pytest.raises(ValueError):
        routes.add('/x', ['GET'], lambda ctx: {}, checks=('csrf', 'role'))
    with pytest.raises(TypeError):
        JsonRoutes(None, find_user=None, find_token=None, commit_token_touch=None,
                   defaults={'nope': 1})
    assert set(ROUTE_DEFAULTS['checks']) == {'csrf', 'signed_in', 'role', 'scope'}
