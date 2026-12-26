"""Values the database cannot hold are refused as a bad request, not a crash."""
from __future__ import annotations

import logging
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text

from oneirodex import db
from oneirodex.models import User
from oneirodex.runtime_native.bounded_request_body import ASGIBodyLimitMiddleware
from oneirodex.runtime_native.json_routes import JsonRoutes
from oneirodex.runtime_native.unstorable_values import MESSAGE, json_has_nul
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


@pytest.fixture
def client(db_session):
    def out_of_range(ctx):
        with db.session.begin_nested():
            db.session.execute(text('SELECT CAST(:n AS bigint)::int'), {'n': 2 ** 40})

    def ordinary_bug(ctx):
        raise ValueError('not about storage')

    def build(flask_app, **wiring):
        routes = JsonRoutes(flask_app, **wiring)
        routes.add('/api/echo', ['POST'], lambda ctx: {'body': ctx.body})
        routes.add('/api/out-of-range', ['GET'], out_of_range)
        routes.add('/api/ordinary-bug', ['GET'], ordinary_bug)
        return routes

    uid = str(uuid4())
    user = User(name=f'nul_{uid[:8]}', email=f'nul_{uid[:8]}@example.com',
                role='user', user_id=uid, state=True)
    user.set_password('unstorable-password')
    db_session.add(user)
    db_session.commit()
    return JsonRoutesClient(build, {'member': user})


def test_json_has_nul_looks_inside_nested_values():
    assert json_has_nul({'a': [{'b': 'x\x00y'}]})
    assert json_has_nul({'a\x00': 1})
    assert not json_has_nul({'a': ['x', 1, None, True]})


def test_json_body_with_a_nul_is_a_bad_request(client):
    refused = client.request('POST', '/api/echo', as_user='member', json={'name': 'a\x00b'})
    assert refused.status_code == 400
    assert MESSAGE in refused.text
    assert client.request('POST', '/api/echo', as_user='member', json={'name': 'ab'}).status_code == 200


def test_number_out_of_range_is_a_bad_request(client):
    response = client.request('GET', '/api/out-of-range', as_user='member')
    assert response.status_code == 400
    assert MESSAGE in response.text


def test_other_value_errors_are_still_server_errors(client):
    assert client.request('GET', '/api/ordinary-bug', as_user='member').status_code == 500


def _limited_app():
    app = FastAPI()
    app.add_middleware(ASGIBodyLimitMiddleware, max_bytes=1024)

    @app.get('/items/{name}')
    def item(name: str):
        return {'name': name}

    return TestClient(app)


@pytest.mark.parametrize('url', ['/items/a%00b', '/items/a?q=%00'])
def test_nul_in_the_url_is_a_bad_request(url):
    response = _limited_app().get(url)
    assert response.status_code == 400
    assert MESSAGE in response.text


def test_ordinary_urls_pass():
    assert _limited_app().get('/items/a%20b?q=%2500').json() == {'name': 'a b'}


def test_native_handlers_outside_json_routes_answer_the_same_way():
    import asgi
    from flask import Flask

    app = FastAPI()

    @app.get('/api/nul')
    def nul():
        raise ValueError('A string literal cannot contain NUL (0x00) characters.')

    flask_app = Flask('unstorable')
    asgi._install_native_api_error_handlers(
        app, flask_app.config, logging.getLogger('unstorable-test'), routing_app=flask_app)
    assert TestClient(app, raise_server_exceptions=False).get('/api/nul').status_code == 400
