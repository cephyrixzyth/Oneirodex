from __future__ import annotations

import hashlib
from pathlib import Path
from datetime import timedelta
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient
from flask import Flask

from oneirodex.runtime_native import client_reads
from oneirodex.runtime_native.client_reads import create_client_reads_router
from oneirodex.runtime_native.session_compat import dump_session_cookie, generate_csrf_token


SECRET = 'native-client-reads-secret'
RAW_TOKEN = 'gt_abcd1234_ClientSecret_987654321'


class FakeToken:
    token_prefix = 'abcd1234'
    user_id = 27
    revoked_at = None
    last_used_at = None
    expires_at = None

    def __init__(self, scopes):
        self.scopes = list(scopes)
        self.token_hash = hashlib.sha256(b'ClientSecret_987654321').hexdigest()

    def is_expired(self, now=None):
        return False

    def has_scope(self, scope):
        return 'admin' in self.scopes or scope in self.scopes


class FakeData:
    def __init__(self):
        self.capability_calls = []
        self.lifecycle_calls = []
        self.heartbeat_calls = []
        self.command_calls = []

    def capabilities(self, device_kind, token, _user):
        self.capability_calls.append((device_kind, token))
        return {'device_kind': device_kind or 'companion', 'allows': ['browse'], 'denies': []}

    def lifecycle(self, user_id, device_id=None):
        self.lifecycle_calls.append(('read', user_id) + ((device_id,) if device_id else ()))
        return {'records': [{'game_uuid': 'game-1', 'state': 'installed'}]}

    def save_lifecycle(self, user_id, records, *, replace=False, device_id=None):
        self.lifecycle_calls.append(
            ('write', user_id, records, replace) + ((device_id,) if device_id else ()))
        return {'records': [{'game_uuid': row['game_uuid'], 'state': row['state']} for row in records]}

    def heartbeat(
        self, user_id, device_id, device_kind, device_name, client_version,
        user_agent, token, _user,
    ):
        self.heartbeat_calls.append((
            user_id, device_id, device_kind, device_name, client_version,
            user_agent, token,
        ))
        return {'device_id': device_id, 'commands': []}

    def find_game(self, game_uuid):
        return SimpleNamespace(
            uuid=game_uuid, full_disk_path=str(Path(__file__).resolve().parent),
        ) if game_uuid == 'game-1' else None

    def can_access_game(self, _user, _game):
        return True

    def queue_game_names(self, _user, game_uuids):
        return {uuid: 'Fixture Game' for uuid in game_uuids if uuid == 'game-1'}

    def find_version(self, _game, kind, version_uuid):
        return SimpleNamespace(extra_kind='translation_patch') if (
            kind == 'extra' and version_uuid == 'patch-1'
        ) else None

    def enqueue(self, user_id, game_uuid, action, **kwargs):
        self.command_calls.append((user_id, game_uuid, action, kwargs))
        return {'id': 'command-1', 'action': action}

    def claim(self, user_id, *, limit=None):
        self.command_calls.append(('claim', user_id, limit))
        return [{'id': 'command-1'}]

    def acknowledge(self, user_id, ids):
        self.command_calls.append(('ack', user_id, ids))
        return len(ids)

    def negative_acknowledge(self, user_id, ids):
        self.command_calls.append(('nack', user_id, ids))
        return len(ids)


def make_client(*, scopes=('read:library', 'write:download'), database_scope=None):
    user = SimpleNamespace(
        id=27, user_id='account-uuid-27', role='user', state=True, is_active=True
    )
    token = FakeToken(scopes)
    data = FakeData()
    flask_app = Flask(__name__)
    flask_app.config.update(
        SECRET_KEY=SECRET,
        TESTING=True,
        SECRET_KEY_FALLBACKS=[],
        SESSION_COOKIE_NAME='session',
        REMEMBER_COOKIE_NAME='remember_token',
        PERMANENT_SESSION_LIFETIME=timedelta(days=31),
        SESSION_PROTECTION=None,
        SESSION_REFRESH_EACH_REQUEST=True,
        WTF_CSRF_ENABLED=True,
    )
    flask_app.add_url_rule('/login', endpoint='login.login', view_func=lambda: 'login')
    login_manager = SimpleNamespace(
        login_view='login.login', blueprint_login_views={}, login_message=None,
        login_message_category='message', session_protection=None,
    )
    router = create_client_reads_router(
        flask_app,
        find_user=lambda user_id: user if user_id == user.id else None,
        find_token=lambda prefix: token if prefix == token.token_prefix else None,
        commit_token_touch=lambda _token: None,
        load_user_id=lambda value: user if value.split(':', 1)[0] == '27' else None,
        login_manager=login_manager,
        data_access=data,
        database_scope=database_scope,
    )
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app, follow_redirects=False)
    client.data = data
    client.user = user
    client.token = token
    return client


def browser_cookie(user_id=27):
    return dump_session_cookie({'_user_id': str(user_id), '_fresh': True}, SECRET)


def browser_headers():
    session = {'_user_id': '27', '_fresh': True}
    csrf = generate_csrf_token(session, SECRET)
    return {
        'Cookie': 'session=' + dump_session_cookie(session, SECRET),
        'X-CSRFToken': csrf,
    }


def _queue_members(app, session, monkeypatch, tmp_path):
    """Real rows for members 27 and 28, and a client whose requests use the test app."""
    from oneirodex.models import User
    from oneirodex.utils import client_commands

    monkeypatch.setattr(client_commands, '_library_root', lambda: str(tmp_path))
    for user_id in (27, 28):
        member = User(id=user_id, name=f'queue{user_id}', email=f'queue{user_id}@example.com',
                      role='user', user_id=f'queue-member-{user_id}', state=True)
        member.set_password('password123')
        session.add(member)
    session.commit()
    return make_client(database_scope=lambda _app: app.app_context())


def test_queue_lists_owner_work_without_leasing_and_cancels_pending(
        app, no_savepoint_db, tmp_path, monkeypatch):
    from oneirodex.utils import client_commands

    client = _queue_members(app, no_savepoint_db, monkeypatch, tmp_path)
    own = client_commands.enqueue_client_command(27, 'game-1', 'install')
    other = client_commands.enqueue_client_command(28, 'game-1', 'install')
    headers = {'Authorization': f'Bearer {RAW_TOKEN}'}

    listing = client.get('/api/client/queue', headers=headers)
    assert listing.status_code == 200
    rows = listing.json()['commands']
    assert [row['id'] for row in rows] == [own['id']]
    assert rows[0]['status'] == 'pending'
    assert rows[0]['game_name'] == 'Fixture Game'
    assert 'game_uuid' not in rows[0] and 'lease_id' not in rows[0]
    assert client.delete(f"/api/client/queue/{other['id']}", headers=headers).status_code == 404
    assert client.delete(f"/api/client/queue/{own['id']}", headers=headers).status_code == 200
    assert client_commands.list_command_status(27) == []


def test_queue_retries_and_dismisses_failed_commands(app, no_savepoint_db, tmp_path, monkeypatch):
    from oneirodex.utils import client_commands

    client = _queue_members(app, no_savepoint_db, monkeypatch, tmp_path)
    command = client_commands.enqueue_client_command(27, 'game-1', 'install', target_device_id='pc-1')
    claimed = client_commands.claim_pending_commands(27, device_id='pc-1')
    assert client_commands.finish_leased_command(
        27, command['id'], 'pc-1', claimed[0]['lease_id'], 'error') == 1
    headers = {'Authorization': f'Bearer {RAW_TOKEN}'}

    row = client.get('/api/client/queue', headers=headers).json()['commands'][0]
    assert row['status'] == 'failed' and row['result'] == 'error' and row['attempts'] == 1
    assert client.post('/api/client/queue/missing/retry', headers=headers).status_code == 404
    assert client.post(f"/api/client/queue/{command['id']}/retry", headers=headers).status_code == 200
    row = client_commands.list_command_status(27)[0]
    assert row['status'] == 'pending' and row['attempts'] == 0 and row['result'] is None
    assert row['target_device_id'] == 'pc-1'
    # A pending command cannot be "retried"; only failed ones.
    assert client.post(f"/api/client/queue/{command['id']}/retry", headers=headers).status_code == 404
    again = client_commands.claim_pending_commands(27, device_id='pc-1')
    assert [item['id'] for item in again] == [command['id']]
    client_commands.finish_leased_command(27, command['id'], 'pc-1', again[0]['lease_id'], 'error')
    assert client.delete(f"/api/client/queue/{command['id']}", headers=headers).status_code == 200
    assert client_commands.list_command_status(27) == []


def test_capabilities_requires_login_and_uses_first_device_kind_value():
    client = make_client()
    response = client.get('/api/client/capabilities?device_kind=thin&device_kind=browser')
    assert response.status_code == 302

    client.cookies.set('session', browser_cookie())
    response = client.get('/api/client/capabilities?device_kind=thin&device_kind=browser')
    assert response.status_code == 200
    assert response.json() == {'device_kind': 'thin', 'allows': ['browse'], 'denies': []}
    assert client.data.capability_calls == [('thin', None)]


def test_lifecycle_read_preserves_read_library_scope():
    client = make_client(scopes=('write:download',))
    response = client.get(
        '/api/client/lifecycle', headers={'Authorization': f'Bearer {RAW_TOKEN}'}
    )
    assert response.status_code == 403
    assert response.json()['error'] == 'Missing scope: read:library'

    client = make_client(scopes=('read:library',))
    response = client.get(
        '/api/client/lifecycle', headers={'Authorization': f'Bearer {RAW_TOKEN}'}
    )
    assert response.status_code == 200
    assert response.json() == {'records': [{'game_uuid': 'game-1', 'state': 'installed'}]}
    assert client.data.lifecycle_calls == [('read', 27)]


def test_companion_identity_is_scope_gated_and_returns_only_stable_account_id():
    client = make_client(scopes=('write:download',))
    response = client.get(
        '/api/client/identity', headers={'Authorization': f'Bearer {RAW_TOKEN}'}
    )
    assert response.status_code == 403
    assert response.json()['error'] == 'Missing scope: read:library'

    client = make_client(scopes=('read:library',))
    response = client.get(
        '/api/client/identity', headers={'Authorization': f'Bearer {RAW_TOKEN}'}
    )
    assert response.status_code == 200
    assert response.json()['account_id'] == 'account-uuid-27'
    assert 'email' not in response.json() and 'username' not in response.json()


def test_lifecycle_write_is_bearer_only_and_preserves_scope_gate():
    session_client = make_client()
    session_client.cookies.set('session', browser_cookie())
    session = session_client.post('/api/client/lifecycle', json={'records': []})
    assert session.status_code == 403
    assert session.json()['error'] == 'Companion API token required'
    assert session_client.data.lifecycle_calls == []

    no_write = make_client(scopes=('read:library',))
    denied = no_write.post(
        '/api/client/lifecycle',
        headers={'Authorization': f'Bearer {RAW_TOKEN}'},
        json={'records': []},
    )
    assert denied.status_code == 403
    assert 'Missing scope' in denied.json()['error']

    writer = make_client(scopes=('write:download',))
    saved = writer.post(
        '/api/client/lifecycle',
        headers={'Authorization': f'Bearer {RAW_TOKEN}'},
        json={'records': [{'game_uuid': 'game-2', 'state': 'installed'}], 'replace': True},
    )
    assert saved.status_code == 200
    assert saved.json()['count'] == 1
    assert writer.data.lifecycle_calls == [
        ('write', 27, [{'game_uuid': 'game-2', 'state': 'installed'}], True)
    ]


def test_lifecycle_validation_runs_before_bearer_only_denial():
    client = make_client()
    client.cookies.set('session', browser_cookie())
    response = client.post('/api/client/lifecycle', json={})
    assert response.status_code == 422
    assert response.json()['error'] == 'Invalid request.'


def test_lifecycle_scalar_body_preserves_root_validation_error():
    client = make_client()
    response = client.post(
        '/api/client/lifecycle',
        headers={'Authorization': f'Bearer {RAW_TOKEN}'},
        json=['bad'],
    )
    assert response.status_code == 422
    assert response.json()['detail'] == {
        '__root__': 'Input should be a valid dictionary or instance of ClientLifecycleBody'
    }
    assert client.data.lifecycle_calls == []


def test_lifecycle_write_caps_json_before_schema_validation(monkeypatch):
    monkeypatch.setattr(client_reads, '_MAX_LIFECYCLE_BODY_BYTES', 8)
    client = make_client(scopes=('read:library',))

    response = client.post(
        '/api/client/lifecycle',
        headers={'Authorization': f'Bearer {RAW_TOKEN}', 'Content-Type': 'application/json'},
        content=b'{"records":[]}',
    )

    assert response.status_code == 413
    assert response.json()['error_code'] == 'payload_too_large'
    assert client.data.lifecycle_calls == []


def test_heartbeat_caps_json_body_before_presence_write(monkeypatch):
    monkeypatch.setattr(client_reads, '_MAX_HEARTBEAT_BODY_BYTES', 8)
    client = make_client(scopes=('write:presence',))

    response = client.post(
        '/api/client/heartbeat',
        headers={'Authorization': f'Bearer {RAW_TOKEN}', 'Content-Type': 'application/json'},
        content=b'{"device_id":"too-long"}',
    )

    assert response.status_code == 413
    assert response.json()['error_code'] == 'payload_too_large'
    assert client.data.heartbeat_calls == []


def test_head_lifecycle_has_empty_body_and_security_headers():
    client = make_client(scopes=('read:library',))
    response = client.head(
        '/api/client/lifecycle', headers={'Authorization': f'Bearer {RAW_TOKEN}'}
    )
    assert response.status_code == 200
    assert response.content == b''
    assert response.headers['x-content-type-options'] == 'nosniff'


def test_heartbeat_requires_csrf_for_session_and_accepts_valid_browser_write():
    client = make_client()
    client.cookies.set('session', browser_cookie())
    rejected = client.post('/api/client/heartbeat', json={'device_id': 'desktop'})
    assert rejected.status_code == 400
    assert rejected.json()['error'] == 'The CSRF token is missing.'
    assert client.data.heartbeat_calls == []

    session = {'_user_id': '27', '_fresh': True}
    csrf = generate_csrf_token(session, SECRET)
    client.cookies.set('session', dump_session_cookie(session, SECRET))
    accepted = client.post(
        '/api/client/heartbeat',
        json={
            'device_id': ' desktop ',
            'device_kind': 'thin',
            'device_name': 'Laptop',
            'client_version': '1.2.3',
        },
        headers={'X-CSRFToken': csrf},
    )
    assert accepted.status_code == 200
    assert accepted.json() == {'device_id': 'desktop', 'commands': []}
    assert client.data.heartbeat_calls[0][:6] == (
        27, 'desktop', 'thin', 'Laptop', '1.2.3', 'testclient',
    )


def test_heartbeat_requires_presence_scope_and_bearer_bypasses_csrf():
    reader = make_client(scopes=('read:library', 'write:download'))
    denied = reader.post(
        '/api/client/heartbeat', headers={'Authorization': f'Bearer {RAW_TOKEN}'},
        json={'device_id': 'desktop'},
    )
    assert denied.status_code == 403
    assert denied.json()['error'] == 'Missing scope: write:presence'
    assert reader.data.heartbeat_calls == []

    writer = make_client(scopes=('write:presence',))
    response = writer.post(
        '/api/client/heartbeat', headers={'Authorization': f'Bearer {RAW_TOKEN}'},
        json={'device_id': 'desktop'},
    )
    assert response.status_code == 200
    assert response.json()['device_id'] == 'desktop'
    assert writer.data.heartbeat_calls[0][0:3] == (27, 'desktop', None)
    assert writer.data.heartbeat_calls[0][-1] is writer.token


def test_desktop_companion_preset_can_send_native_heartbeat():
    from oneirodex.utils.api_tokens import TOKEN_SCOPE_PRESETS

    client = make_client(scopes=TOKEN_SCOPE_PRESETS['companion']['scopes'])
    response = client.post(
        '/api/client/heartbeat', headers={'Authorization': f'Bearer {RAW_TOKEN}'},
        json={'device_id': 'desktop', 'device_kind': 'companion'},
    )

    assert response.status_code == 200
    assert response.json()['device_id'] == 'desktop'
    assert client.data.heartbeat_calls[0][0:3] == (27, 'desktop', 'companion')


def test_heartbeat_only_parses_json_media_types():
    client = make_client(scopes=('write:presence',))
    headers = {'Authorization': f'Bearer {RAW_TOKEN}'}
    ignored = client.post(
        '/api/client/heartbeat',
        content='{"device_id":"ignored-text-body","device_kind":"thin"}',
        headers={**headers, 'Content-Type': 'text/plain'},
    )
    form = client.post(
        '/api/client/heartbeat',
        content='{"device_id":"ignored-form-body","device_kind":"thin"}',
        headers={**headers, 'Content-Type': 'application/x-www-form-urlencoded'},
    )
    accepted = client.post(
        '/api/client/heartbeat',
        content='{"device_id":"vendor-json-device","device_kind":"thin"}',
        headers={**headers, 'Content-Type': 'application/vnd.oneirodex+json'},
    )

    assert ignored.status_code == form.status_code == accepted.status_code == 200
    assert client.data.heartbeat_calls[0][1] != 'ignored-text-body'
    assert client.data.heartbeat_calls[1][1] != 'ignored-form-body'
    assert client.data.heartbeat_calls[0][2] is None
    assert client.data.heartbeat_calls[1][2] is None
    assert accepted.json()['device_id'] == 'vendor-json-device'
    assert client.data.heartbeat_calls[2][2] == 'thin'


def test_heartbeat_keeps_resilient_malformed_and_non_object_json_handling():
    client = make_client(scopes=('write:presence',))
    headers = {
        'Authorization': f'Bearer {RAW_TOKEN}',
        'Content-Type': 'application/json',
    }
    malformed = client.post('/api/client/heartbeat', content='{', headers=headers)
    non_object = client.post('/api/client/heartbeat', content='[]', headers=headers)

    assert malformed.status_code == non_object.status_code == 200
    assert malformed.json()['device_id']
    assert non_object.json()['device_id']
    assert client.data.heartbeat_calls[0][2] is None
    assert client.data.heartbeat_calls[1][2] is None


def bearer_headers(client, *, scopes=None):
    session = {}
    csrf = generate_csrf_token(session, SECRET)
    client.cookies.set('session', dump_session_cookie(session, SECRET))
    return {'Authorization': f'Bearer {RAW_TOKEN}', 'X-CSRFToken': csrf}


def test_command_poll_requires_bearer_read_scope_and_caps_limit():
    browser = make_client()
    browser.cookies.set('session', browser_cookie())
    denied = browser.get('/api/client/commands')
    assert denied.status_code == 403
    assert denied.json()['error'] == 'Companion API token required'

    client = make_client(scopes=('read:library', 'write:download'))
    response = client.get(
        '/api/client/commands?device_kind=companion&limit=999',
        headers={'Authorization': f'Bearer {RAW_TOKEN}'},
    )
    assert response.status_code == 200
    assert response.json() == {'commands': [{'id': 'command-1'}]}
    assert client.data.command_calls == [('claim', 27, 25)]


def test_downgraded_child_token_cannot_poll_companion_commands():
    client = make_client(scopes=('read:library', 'write:download'))
    client.user.role = 'child'
    response = client.get(
        '/api/client/commands?device_kind=companion',
        headers={'Authorization': f'Bearer {RAW_TOKEN}'},
    )
    assert response.status_code == 200
    assert response.json() == {'commands': []}
    assert client.data.command_calls == []


def test_command_queue_preserves_csrf_scope_acl_and_path_action_contracts():
    client = make_client(scopes=('read:library',))
    headers = bearer_headers(client)
    denied = client.post(
        '/api/client/commands', headers=headers,
        json={'game_uuid': 'game-1', 'action': 'download'},
    )
    assert denied.status_code == 403
    assert denied.json()['detail'] == {'required_scope': 'write:download'}
    assert client.data.command_calls == []

    browser = make_client()
    denied_unmatched = browser.post(
        '/api/client/commands', headers=browser_headers(),
        json={'action': 'open_path', 'path': str(Path(__file__).resolve())},
    )
    assert denied_unmatched.status_code == 403
    assert browser.data.command_calls == []

    response = browser.post(
        '/api/client/commands', headers=browser_headers(),
        json={
            'game_uuid': 'game-1', 'action': 'open_path',
            'path': str(Path(__file__).resolve()), 'select': True,
        },
    )
    assert response.status_code == 201
    assert response.json()['command']['id'] == 'command-1'
    assert browser.data.command_calls == [(
        27, 'game-1', 'open_path', {'path': str(Path(__file__).resolve()), 'select': True},
    )]

    outside_game = browser.post(
        '/api/client/commands', headers=browser_headers(),
        json={
            'game_uuid': 'game-1', 'action': 'open_path',
            'path': str(Path(__file__).resolve().parent.parent),
        },
    )
    assert outside_game.status_code == 403
    assert len(browser.data.command_calls) == 1


def test_command_queue_checks_game_and_translation_patch_version():
    client = make_client(scopes=('write:download',))
    headers = bearer_headers(client)
    missing_game = client.post(
        '/api/client/commands', headers=headers,
        json={'game_uuid': 'missing', 'action': 'install'},
    )
    assert missing_game.status_code == 404

    success = client.post(
        '/api/client/commands', headers=headers,
        json={
            'game_uuid': 'game-1', 'action': 'apply_patch',
            'kind': 'extra', 'version_uuid': 'patch-1',
        },
    )
    assert success.status_code == 201
    assert client.data.command_calls[-1] == (
        27, 'game-1', 'apply_patch', {'kind': 'extra', 'version_uuid': 'patch-1'},
    )


def test_command_and_ack_body_caps_prevent_mutations(monkeypatch):
    monkeypatch.setattr(client_reads, '_MAX_COMMAND_BODY_BYTES', 8)
    client = make_client(scopes=('write:download', 'write:library'))
    headers = {
        **bearer_headers(client), 'Content-Type': 'application/json',
    }

    command = client.post('/api/client/commands', headers=headers, content=b'{"action":"download"}')
    ack = client.post('/api/client/commands/ack', headers=headers, content=b'{"ids":["x"]}')

    assert command.status_code == ack.status_code == 413
    assert command.json()['error_code'] == ack.json()['error_code'] == 'payload_too_large'
    assert client.data.command_calls == []


def test_ack_and_nack_require_lifecycle_scope_and_return_legacy_counts():
    client = make_client(scopes=('read:library',))
    session_client = make_client()
    session_client.cookies.set('session', browser_cookie())
    denied = session_client.post('/api/client/commands/ack', json={'ids': ['one']})
    assert denied.status_code == 403
    assert denied.json()['error'] == 'Companion API token required'

    headers = {'Authorization': f'Bearer {RAW_TOKEN}'}
    denied_ack = client.post(
        '/api/client/commands/ack',
        headers=headers,
        json={'ids': ['one', 2]},
    )
    denied_nack = client.post(
        '/api/client/commands/nack',
        headers=headers,
        json={'ids': ['three']},
    )
    assert denied_ack.status_code == 403
    assert denied_ack.json()['detail']['required_scope'] == 'write:download or write:library'
    assert denied_nack.status_code == 403
    assert client.data.command_calls == []

    client = make_client(scopes=('write:download',))
    headers = {'Authorization': f'Bearer {RAW_TOKEN}'}
    response = client.post(
        '/api/client/commands/ack', headers=headers, json={'ids': ['one', 2]},
    )
    assert response.status_code == 200
    assert response.json()['removed'] == 2
    response = client.post(
        '/api/client/commands/nack',
        headers=headers,
        json={'ids': ['three']},
    )
    assert response.status_code == 200
    assert response.json()['released'] == 1
    assert client.data.command_calls == [
        ('ack', 27, ['one', '2']), ('nack', 27, ['three'])
    ]


def test_lifecycle_routes_pass_the_reporting_device():
    client = make_client(scopes=('read:library', 'write:download'))
    headers = {'Authorization': f'Bearer {RAW_TOKEN}'}
    assert client.get('/api/client/lifecycle?device_id=den-pc', headers=headers).status_code == 200
    saved = client.post(
        '/api/client/lifecycle', headers=headers,
        json={'records': [{'game_uuid': 'game-2', 'state': 'installed'}], 'device_id': 'den-pc'},
    )
    assert saved.status_code == 200
    assert client.data.lifecycle_calls == [
        ('read', 27, 'den-pc'),
        ('write', 27, [{'game_uuid': 'game-2', 'state': 'installed'}], False, 'den-pc'),
    ]
    too_long = client.get('/api/client/lifecycle?device_id=' + 'x' * 200, headers=headers)
    assert too_long.status_code == 400
