from __future__ import annotations

from contextlib import nullcontext
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient
from flask import Flask

from oneirodex.runtime_native.native_ports_admin import create_native_ports_admin_router
from oneirodex.runtime_native.session_compat import dump_session_cookie, generate_csrf_token

SECRET = 'native-ports-admin-secret'


class FakeData:
    def __init__(self):
        self.saved = []

    def read(self):
        return {'seed': [{'slug': 'zelda64recomp'}], 'custom': [], 'platforms': ['N64']}

    def save(self, items):
        if items and items[0].get('project_url', '').startswith('http:'):
            raise ValueError('The project link must be an https:// address.')
        self.saved.append(items)
        return items


def make_client(role='admin'):
    flask_app = Flask(__name__)
    flask_app.config.update(SECRET_KEY=SECRET, TESTING=True)
    flask_app.add_url_rule('/login', endpoint='login.login', view_func=lambda: 'login')
    actor = SimpleNamespace(id=7, user_id='u-7', name='op', role=role, is_active=True,
                            state=True, is_authenticated=True)
    manager = SimpleNamespace(
        login_view='login.login', blueprint_login_views={}, login_message='Please log in.',
        login_message_category='message', localize_callback=None, session_protection='basic',
    )
    data = FakeData()
    router = create_native_ports_admin_router(
        flask_app,
        find_user=lambda user_id: actor if user_id == 7 else None,
        find_token=lambda _prefix: None,
        commit_token_touch=lambda _token: None,
        load_user_id=lambda value: actor if value.split(':', 1)[0] == '7' else None,
        login_manager=manager,
        data_access=data,
        database_scope=lambda _app: nullcontext(),
    )
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)
    state = {'_user_id': '7:fp', '_fresh': True}
    token = generate_csrf_token(state, SECRET)
    client.cookies.set('session', dump_session_cookie(state, SECRET))
    return client, data, token


def test_admin_reads_release_and_household_ports():
    client, _data, _csrf = make_client()
    response = client.get('/api/admin/native-ports')
    assert response.status_code == 200
    assert response.json()['seed'] == [{'slug': 'zelda64recomp'}]
    assert response.headers['cache-control'] == 'no-store'


def test_member_cannot_read_or_save():
    client, data, csrf = make_client(role='user')
    assert client.get('/api/admin/native-ports').status_code == 403
    response = client.put('/api/admin/native-ports', json={'custom': []},
                          headers={'X-CSRFToken': csrf})
    assert response.status_code == 403
    assert data.saved == []


def test_save_needs_csrf_and_reports_validation_errors():
    client, data, csrf = make_client()
    assert client.put('/api/admin/native-ports', json={'custom': []}).status_code in {400, 403}
    assert data.saved == []
    bad = client.put('/api/admin/native-ports', headers={'X-CSRFToken': csrf},
                     json={'custom': [{'project_url': 'http://x'}]})
    assert bad.status_code == 400
    assert 'https://' in bad.json()['error']
    missing = client.put('/api/admin/native-ports', headers={'X-CSRFToken': csrf}, json={'x': 1})
    assert missing.status_code == 400
    ok = client.put('/api/admin/native-ports', headers={'X-CSRFToken': csrf},
                    json={'custom': [{'slug': 'a'}]})
    assert ok.status_code == 200 and ok.json()['custom'] == [{'slug': 'a'}]
    assert data.saved == [[{'slug': 'a'}]]
