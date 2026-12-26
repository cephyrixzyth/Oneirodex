"""Drive a JsonRoutes feature router with real users and session cookies."""
from __future__ import annotations

import asyncio

import httpx
from fastapi import FastAPI
from flask import Flask
from flask_login import LoginManager

from tests.fixtures.native_auth import login_identity_for
from oneirodex.runtime_native.session_compat import dump_session_cookie

SECRET = 'json-routes-test-secret'


class JsonRoutesClient:
    def __init__(self, build, users: dict):
        flask_app = Flask('json-routes-test')
        flask_app.config.update(SECRET_KEY=SECRET, SESSION_PROTECTION='none',
                                SECURITY_HEADERS_ENABLED=True, WTF_CSRF_ENABLED=False)
        self.flask_app = flask_app
        by_id = {user.id: user for user in users.values()}
        manager = LoginManager(flask_app)
        manager.login_view = 'login.login'
        manager.user_loader(lambda identity: by_id.get(int(identity.split(':', 1)[0])))
        flask_app.add_url_rule('/login', endpoint='login.login', view_func=lambda: 'login')
        self.app = FastAPI()
        build(flask_app, find_user=by_id.get, find_token=lambda _prefix: None,
              commit_token_touch=lambda _token: None,
              load_user_id=lambda identity: manager.user_callback(identity),
              login_manager=manager).mount(self.app)
        self.cookies = {
            name: dump_session_cookie({'_user_id': login_identity_for(user.id, fingerprint=user.session_fingerprint()), '_fresh': True}, SECRET)
            for name, user in users.items()
        }

    def request(self, method, path, *, as_user=None, json=None, content=None, headers=None):
        async def perform():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app),
                                         base_url='http://testserver') as client:
                if as_user:
                    client.cookies.set('session', self.cookies[as_user])
                if content is not None:
                    return await client.request(method, path, content=content, headers=headers)
                return await client.request(method, path, json=json, headers=headers)

        return asyncio.run(perform())
