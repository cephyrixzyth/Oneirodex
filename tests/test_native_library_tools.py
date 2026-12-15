from __future__ import annotations

import asyncio
from types import SimpleNamespace

import httpx
import pytest
from fastapi import FastAPI
from flask import Flask

from tests.fixtures.native_auth import login_identity_for, persistent_login_store
from flask_login import LoginManager

from oneirodex.runtime_native.library_tools import create_library_tools_router
from oneirodex.runtime_native.library_tools_mutations import create_library_tools_mutations_router
from oneirodex.runtime_native.library_tools import LibraryToolsData
from oneirodex.runtime_native.library_tools_manual_identify import ManualIdentifyListData
from oneirodex.runtime_native.session_compat import dump_session_cookie
from asgi import _install_native_api_error_handlers


class FakeToolsData:
    def __init__(self):
        self.library_row = SimpleNamespace(uuid='lib-1', name='Library', scan_depth=2)
        self.games = [SimpleNamespace(uuid='game-1', name='Game', full_disk_path='/safe/Game')]
        self.calls = []

    def allowed_bases(self, _app):
        return ['/safe']

    def library(self, _app, uid):
        return self.library_row if uid == 'lib-1' else None

    def allowed_extensions(self, _app):
        return ['.iso']

    def resolve_scan_path(self, _app, folder, root):
        self.calls.append(('resolve', folder, root))
        return '/safe/scan', None

    def safe_path(self, _app, path):
        return (str(path).startswith('/safe'), 'outside allowed roots')

    def readable_directory(self, path):
        return path.startswith('/safe')

    def scan_mode(self, _app, path, requested):
        return 'folders' if requested == 'folders' else 'files'

    def games_in_folder(self, _app, path, library):
        self.calls.append(('folders', path, library.uuid))
        return [{'name': 'Game', 'full_path': '/safe/Game'}]

    def games_in_files(self, _app, path, extensions):
        self.calls.append(('files', path, tuple(extensions)))
        return [{'name': 'Disc', 'full_path': '/safe/disc.iso'}]

    def propose_leaf_libraries(self, root):
        self.calls.append(('propose', root))
        return [{'path': '/safe/Console/Game', 'suggested_name': 'Game'}]

    def import_preview(self, payload, *, csv_format, allowed_bases):
        self.calls.append(('import', payload, csv_format, tuple(allowed_bases)))
        return {'status': 'success', 'auto_create': False, 'candidates': [], 'errors': [],
                'count': 0, 'error_count': 0, 'create_hint': 'manual'}

    def libraries_and_games(self, _app):
        return [(self.library_row, self.games)]

    def proposal_path(self, path):
        return path + '/oneirodex.proposal.json' if path == '/safe/Game' else None

    def read_proposal(self, path):
        self.calls.append(('read_proposal', path))
        return {'igdb_id': 44}

    def iter_game_folders(self, root):
        self.calls.append(('walk', root))
        return ['/safe/Game', '/outside/escape']

    def doctor_dry_run(self, roots, *, template, limit):
        self.calls.append(('doctor', roots, template, limit))
        return [{'path': '/safe/Game', 'proposed_name': 'Game'}]

    def disk_health(self, _app, library_uuid):
        self.calls.append(('disk_health', library_uuid))
        return {'identical': [], 'loose_files': [], 'missing_paths': [], 'counts': {}, 'read_only': True}


@pytest.fixture
def runtime():
    flask_app = Flask('library-tools-test')
    flask_app.config.update(
        SECRET_KEY='library-tools-test-secret', SESSION_PROTECTION='none',
        SECURITY_HEADERS_ENABLED=True, WTF_CSRF_ENABLED=False,
    )
    users = {
        'admin': SimpleNamespace(id=7, role='admin', state=True, is_active=True,
                                 is_authenticated=True, session_fingerprint=lambda: '0123456789abcdef'),
        'member': SimpleNamespace(id=8, role='user', state=True, is_active=True,
                                  is_authenticated=True, session_fingerprint=lambda: '0123456789abcdef'),
    }
    manager = LoginManager(flask_app)
    manager.login_view = 'login.login'
    manager.user_loader(lambda identity: next(
        (user for user in users.values() if identity.split(':', 1)[0] == str(user.id)), None,
    ))
    flask_app.add_url_rule('/login', endpoint='login.login', view_func=lambda: 'login')
    flask_app.add_url_rule('/api/options-mixed', endpoint='options_mixed',
                           view_func=lambda: 'ok', methods=['GET', 'POST'])
    fake = FakeToolsData()
    app = FastAPI()
    app.include_router(create_library_tools_router(
        flask_app, find_user=lambda uid: next((u for u in users.values() if u.id == uid), None),
        find_token=lambda _prefix: None, commit_token_touch=lambda _token: None,
        load_user_id=lambda identity: manager.user_callback(identity),
        login_manager=manager, data_access=fake,
    ))
    app.include_router(create_library_tools_mutations_router(
        flask_app, find_user=lambda uid: next((u for u in users.values() if u.id == uid), None),
        find_token=lambda _prefix: None, commit_token_touch=lambda _token: None,
        load_user_id=lambda identity: manager.user_callback(identity),
        login_manager=manager, data_access=fake,
    ))
    app.state.legacy_flask_app = flask_app
    app.add_api_route('/api/options-mixed', lambda: 'ok', methods=['GET', 'POST'])
    app.state.legacy_options_allow = flask_app.test_client().options(
        '/api/options-mixed'
    ).headers['Allow']
    _install_native_api_error_handlers(app, flask_app, flask_app.logger, routing_app=flask_app)
    cookies = {name: dump_session_cookie(
        {'_user_id': login_identity_for(user.id), '_fresh': True}, 'library-tools-test-secret'
    ) for name, user in users.items()}
    return app, fake, cookies


def _request(app, path, *, cookie=None, method='GET', json=None, headers=None, content=None):
    async def perform():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url='http://testserver',
        ) as client:
            if cookie:
                client.cookies.set('session', cookie)
            return await client.request(method, path, json=json, content=content,
                                        headers=headers or {}, follow_redirects=False)
    return asyncio.run(perform())


def test_admin_read_routes_preserve_contracts_and_safe_paths(runtime):
    app, data, cookies = runtime
    preview = _request(app, '/api/library_tools/manual_identify/preview?library_uuid=lib-1&scan_mode=folders',
                       cookie=cookies['admin'])
    propose = _request(app, '/api/library_tools/propose_leaf_libraries?root=%2Fsafe',
                       cookie=cookies['admin'])
    proposals = _request(app, '/api/library_tools/proposals', cookie=cookies['admin'])
    scan = _request(app, '/api/library_tools/proposals/scan_roots', cookie=cookies['admin'],
                    method='POST', json={'roots': ['/safe']})
    scan_options = _request(app, '/api/library_tools/proposals/scan_roots', method='OPTIONS')
    doctor = _request(app, '/api/library_tools/doctor/dry_run', cookie=cookies['admin'],
                      method='POST', json={'roots': ['/safe'], 'limit': 8})

    assert preview.status_code == propose.status_code == proposals.status_code == 200
    assert preview.json()['read_only'] is True
    assert preview.json()['games'][0]['name'] == 'Game'
    assert propose.json()['auto_create'] is False
    assert proposals.json()['proposals'][0]['proposal']['igdb_id'] == 44
    assert scan.json()['proposals'] == [{'path': '/safe/Game', 'proposal': {'igdb_id': 44}}]
    assert scan_options.status_code == 200
    assert scan_options.headers['content-type'] == 'text/html; charset=utf-8'
    assert scan_options.headers['allow'] == 'OPTIONS, POST'
    assert scan_options.headers['content-length'] == '0'
    assert scan_options.content == b''
    assert doctor.json()['count'] == 1
    assert ('walk', '/safe') in data.calls
    assert ('doctor', ['/safe'], '{title}', 8) in data.calls


def test_automatic_options_preserves_flask_method_order(runtime):
    app, _data, _cookies = runtime
    response = _request(app, '/api/options-mixed', method='OPTIONS')

    assert response.status_code == 200
    assert response.headers['allow'] == app.state.legacy_options_allow
    assert response.content == b''


def test_auto_options_combines_methods_from_split_native_routers():
    from fastapi import FastAPI
    from starlette.requests import Request
    from oneirodex.runtime_native.response_compat import flask_auto_options_response

    get_app = FastAPI()
    post_app = FastAPI()

    @get_app.get('/shared')
    async def read_shared():
        return {}

    @post_app.post('/shared')
    async def write_shared():
        return {}

    request = Request({
        'type': 'http', 'method': 'OPTIONS', 'path': '/shared',
        'raw_path': b'/shared', 'query_string': b'', 'headers': [],
        'scheme': 'http', 'server': ('testserver', 80),
        'client': ('testclient', 50000),
    })
    response = flask_auto_options_response(
        {}, request, route_app=[get_app, post_app],
    )

    assert response is not None
    assert response.status_code == 200
    assert set(response.headers['allow'].split(', ')) == {
        'OPTIONS', 'HEAD', 'GET', 'POST',
    }


def test_auto_options_ignores_member_shell_catchall_for_non_page_paths():
    from fastapi import FastAPI
    from starlette.requests import Request
    from oneirodex.runtime_native.response_compat import flask_auto_options_response

    delete_app = FastAPI()
    member_shell_app = FastAPI()

    @delete_app.delete('/api/resource/{resource_id}')
    async def delete_resource(resource_id: str):
        return {}

    @member_shell_app.get('/{member_path:path}')
    async def member_shell(member_path: str):
        return {}

    def options(path):
        request = Request({
            'type': 'http', 'method': 'OPTIONS', 'path': path,
            'raw_path': path.encode(), 'query_string': b'', 'headers': [],
            'scheme': 'http', 'server': ('testserver', 80),
            'client': ('testclient', 50000),
        })
        return flask_auto_options_response(
            {}, request, route_app=[delete_app, member_shell_app],
        )

    delete_response = options('/api/resource/1')
    member_response = options('/discover')

    assert delete_response is not None
    assert set(delete_response.headers['allow'].split(', ')) == {'DELETE', 'OPTIONS'}
    assert member_response is not None
    assert set(member_response.headers['allow'].split(', ')) == {'GET', 'HEAD', 'OPTIONS'}


def test_auto_options_combines_static_and_dynamic_sibling_methods():
    from fastapi import FastAPI
    from starlette.requests import Request
    from oneirodex.runtime_native.response_compat import flask_auto_options_response

    static_app = FastAPI()
    dynamic_app = FastAPI()

    @static_app.get('/api/ownership/connections')
    async def list_connections():
        return {}

    @dynamic_app.post('/api/ownership/{store:str}')
    async def connect_store(store: str):
        return {}

    @dynamic_app.delete('/api/ownership/{store:str}')
    async def disconnect_store(store: str):
        return {}

    request = Request({
        'type': 'http', 'method': 'OPTIONS', 'path': '/api/ownership/connections',
        'raw_path': b'/api/ownership/connections', 'query_string': b'', 'headers': [],
        'scheme': 'http', 'server': ('testserver', 80),
        'client': ('testclient', 50000),
    })
    response = flask_auto_options_response({}, request, route_app=[static_app, dynamic_app])

    assert response is not None
    assert set(response.headers['allow'].split(', ')) == {
        'GET', 'HEAD', 'OPTIONS', 'POST', 'DELETE',
    }


def test_explicit_options_match_does_not_treat_mount_as_handler():
    from fastapi import FastAPI
    from asgi import LazyASGIApp

    child = FastAPI()

    @child.delete('/delete-only')
    async def delete_only():
        return {}

    @child.options('/custom-options')
    async def custom_options():
        return {}

    parent = FastAPI()
    parent.mount('/api', child)

    def scope(path):
        return {
            'type': 'http', 'method': 'OPTIONS', 'path': path,
            'raw_path': path.encode(), 'root_path': '',
            'query_string': b'', 'headers': [],
        }

    assert not LazyASGIApp._matches_native_options_route(
        parent, scope('/api/delete-only'),
    )
    assert LazyASGIApp._matches_native_options_route(
        parent, scope('/api/custom-options'),
    )


def test_propose_leaf_options_lists_its_methods(runtime):
    app, _data, _cookies = runtime
    native = _request(app, '/api/library_tools/propose_leaf_libraries', method='OPTIONS')

    assert native.status_code == 200
    assert set(native.headers['allow'].split(', ')) == {'HEAD', 'GET', 'OPTIONS', 'POST'}
    assert native.headers['content-length'] == '0'
    assert native.content == b''


def test_propose_leaf_malformed_json_keeps_structured_client_error(runtime):
    app, data, cookies = runtime
    response = _request(
        app, '/api/library_tools/propose_leaf_libraries', cookie=cookies['admin'],
        method='POST', content=b'{', headers={'Content-Type': 'application/json'},
    )

    assert response.status_code == 400
    assert response.json()['error_code'] == 'bad_request'
    assert response.json()['error'] == 'root path required'
    assert not any(call[0] == 'propose' for call in data.calls)


def test_admin_required_and_out_of_root_path_rejected_before_adapter_work(runtime):
    app, data, cookies = runtime
    denied = _request(app, '/api/library_tools/propose_leaf_libraries?root=%2Fsafe',
                      cookie=cookies['member'])
    unsafe = _request(app, '/api/library_tools/proposals/scan_roots', cookie=cookies['admin'],
                      method='POST', json={'roots': ['/outside']})

    assert denied.status_code == 403
    assert unsafe.status_code == 200
    assert unsafe.json()['proposals'] == []
    assert not any(call[0] == 'walk' for call in data.calls)
    assert not any(call[0] == 'propose' for call in data.calls)


def test_proposal_scan_roots_matches_legacy_body_validation(runtime):
    app, data, cookies = runtime
    malformed = _request(
        app, '/api/library_tools/proposals/scan_roots', cookie=cookies['admin'],
        method='POST', content=b'{', headers={'Content-Type': 'application/json'},
    )
    wrong_type = _request(
        app, '/api/library_tools/proposals/scan_roots', cookie=cookies['admin'],
        method='POST', json={'roots': 'not-a-list'},
    )
    extra = _request(
        app, '/api/library_tools/proposals/scan_roots', cookie=cookies['admin'],
        method='POST', json={'roots': [], 'unexpected': True},
    )

    for response, field in ((malformed, '__root__'), (wrong_type, 'roots'),
                            (extra, 'unexpected')):
        assert response.status_code == 422
        assert response.json()['error'] == 'Invalid request.'
        assert response.json()['error_code'] == 'unprocessable'
        assert field in response.json()['detail']
    assert not any(call[0] == 'walk' for call in data.calls)

    empty = _request(
        app, '/api/library_tools/proposals/scan_roots', cookie=cookies['admin'],
        method='POST', json={},
    )
    assert empty.status_code == 200
    assert empty.json()['proposals'] == []


@pytest.mark.parametrize('identity', [None, 'member'])
@pytest.mark.parametrize('path', [
    '/api/library_tools/doctor/dry_run',
    '/api/library_tools/doctor/write_proposals',
    '/api/library_tools/doctor/apply_renames',
])
def test_library_doctor_refuses_signed_out_and_members(runtime, identity, path):
    app, data, cookies = runtime
    cookie = cookies[identity] if identity else None
    native = _request(
        app, path, cookie=cookie, method='POST',
        json={'roots': ['/safe'], 'rows': []},
    )

    if identity:
        assert native.status_code == 403
        assert native.json()['error_code'] == 'forbidden'
    else:
        assert native.status_code == 302
        assert native.headers['location'].startswith('/login')


def test_import_preview_json_and_multipart_use_injected_parser(runtime):
    app, data, cookies = runtime
    json_result = _request(app, '/api/library_tools/import_leaf_libraries/preview',
                           cookie=cookies['admin'], method='POST', json={'items': []})
    multipart = _request(
        app, '/api/library_tools/import_leaf_libraries/preview', cookie=cookies['admin'],
        method='POST', content=b'--x\r\nContent-Disposition: form-data; name="file"; filename="items.csv"\r\n'
        b'Content-Type: text/csv\r\n\r\npath,name\r\n/safe,Library\r\n--x--\r\n',
        headers={'Content-Type': 'multipart/form-data; boundary=x'},
    )

    assert json_result.status_code == multipart.status_code == 200
    assert json_result.json()['auto_create'] is False
    assert multipart.json()['auto_create'] is False
    assert ('import', {'items': []}, False, ('/safe',)) in data.calls
    assert ('import', 'path,name\r\n/safe,Library', True, ('/safe',)) in data.calls


def test_library_tools_rejects_oversized_json_and_multipart_before_processing(runtime):
    app, data, cookies = runtime
    app.state.legacy_flask_app.config['MAX_CONTENT_LENGTH'] = 128

    oversized_multipart = _request(
        app, '/api/library_tools/import_leaf_libraries/preview',
        cookie=cookies['admin'], method='POST',
        content=(b'--x\r\nContent-Disposition: form-data; name="file"; filename="items.csv"\r\n'
                 b'Content-Type: text/csv\r\n\r\n' + b'x' * 256 + b'\r\n--x--\r\n'),
        headers={'Content-Type': 'multipart/form-data; boundary=x'},
    )
    oversized_json = _request(
        app, '/api/library_tools/proposals/scan_roots', cookie=cookies['admin'],
        method='POST', content=b'{"roots":[],"padding":"' + b'x' * (64 * 1024) + b'"}',
        headers={'Content-Type': 'application/json'},
    )

    assert oversized_multipart.status_code == oversized_json.status_code == 413
    assert oversized_multipart.json()['error_code'] == 'payload_too_large'
    assert oversized_json.json()['error_code'] == 'payload_too_large'
    assert not any(call[0] == 'import' for call in data.calls)
    assert not any(call[0] == 'walk' for call in data.calls)


def test_native_library_helpers_use_explicit_config_without_app_context(tmp_path, monkeypatch):
    from oneirodex.utils import functions, gamenames

    flask_app = Flask('native-library-config-only')
    flask_app.config.update(
        DATA_FOLDER_GAMES=str(tmp_path),
        BASE_FOLDER_POSIX=str(tmp_path),
        BASE_FOLDER_WINDOWS=str(tmp_path),
        LIBRARY_ROOTS=[],
    )
    flask_app.app_context = lambda: (_ for _ in ()).throw(AssertionError('unexpected Flask app context'))
    (tmp_path / 'archive.iso').write_bytes(b'rom')

    for data in (LibraryToolsData(), ManualIdentifyListData()):
        folder, error = data.resolve_scan_path(flask_app, 'archive.iso', 'games')
        assert error is None
        assert folder == str(tmp_path / 'archive.iso')
        assert data.scan_mode(flask_app, str(tmp_path), 'folders') == 'folders'
        monkeypatch.setattr(functions, 'load_scanning_filter_patterns', lambda: ([], []))
        monkeypatch.setattr(functions, 'load_skip_dir_patterns', lambda: [])
        monkeypatch.setattr(functions, 'load_skip_dir_regex_patterns', lambda: [])
        monkeypatch.setattr(gamenames, 'get_game_names_from_files', lambda *args: ['Disc'])
        monkeypatch.setattr(gamenames, 'get_game_names_from_folder', lambda *args, **kwargs: ['Folder'])
        assert data.games_in_files(flask_app, str(tmp_path), ['.iso']) == ['Disc']
        assert data.games_in_folder(flask_app, str(tmp_path), SimpleNamespace(scan_depth=1)) == ['Folder']


def test_disk_health_is_admin_only_and_validates_the_library(runtime):
    app, data, cookies = runtime
    ok = _request(app, '/api/library_tools/disk_health?library_uuid=lib-1', cookie=cookies['admin'])
    assert ok.status_code == 200
    assert ok.json()['read_only'] is True
    assert ('disk_health', 'lib-1') in data.calls
    every = _request(app, '/api/library_tools/disk_health', cookie=cookies['admin'])
    assert every.status_code == 200
    assert ('disk_health', None) in data.calls
    bad = _request(app, '/api/library_tools/disk_health?library_uuid=nope', cookie=cookies['admin'])
    assert bad.status_code == 400
    member = _request(app, '/api/library_tools/disk_health', cookie=cookies['member'])
    assert member.status_code == 403
    signed_out = _request(app, '/api/library_tools/disk_health')
    assert signed_out.status_code == 302
