from __future__ import annotations

import hashlib
import sys
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from flask import Flask

from oneirodex.runtime_native.download_mutations import create_download_mutation_router
from oneirodex.runtime_native.session_compat import dump_session_cookie


class FakeDownloads:
    def __init__(self):
        self.created = None
        self.cleaned = []
        self.missing_game = False
        self.access_allowed = True
        self.download_events = []

    def game(self, game_uuid):
        if self.missing_game:
            return None
        return SimpleNamespace(uuid=game_uuid, name='Fixture', full_disk_path='/storage/fixture',
                               size=1024, times_downloaded=2)

    def can_access(self, _user, _game):
        return self.access_allowed

    def resolve_version(self, _game, *, kind, version_uuid):
        return '/storage/fixture', '/storage/fixture', version_uuid or 'version-1'

    def exists(self, _path):
        return True

    def allowed_bases(self, _app):
        return ['/storage']

    def safe_path(self, _path, _bases):
        return True, None

    def log_download_started(self, game, user):
        self.download_events.append((f'User initiated download for game: {game.name}', user.id))

    def zip_path(self, _game, path, **_kwargs):
        return path

    def create_request(self, game, user, *, file_location, zip_file_path, kind='base', version_uuid=None):
        self.created = (game.uuid, user.id, file_location, zip_file_path)
        return SimpleNamespace(id=81, status='available')

    def cleanup_orphans(self, game):
        self.cleaned.append(game.uuid)
        return {'removed': [], 'kept': []}

    def log_cleanup(self, *_args, **_kwargs):
        pass


def make_client(*, data=None, role='admin', csrf_enabled=False, token_scopes=None):
    flask_app = Flask(__name__)
    flask_app.config.update(
        SECRET_KEY='native-download-mutations-secret', TESTING=True,
        WTF_CSRF_ENABLED=csrf_enabled,
    )
    flask_app.add_url_rule('/login', endpoint='login.login', view_func=lambda: 'login')
    user = SimpleNamespace(id=7, role=role, is_active=True, state=True, is_authenticated=True)
    manager = SimpleNamespace(
        login_view='login.login', blueprint_login_views={},
        login_message='Please log in.', login_message_category='message',
        localize_callback=None, session_protection='basic',
    )
    token = None
    if token_scopes is not None:
        token = SimpleNamespace(
            user_id=7,
            token_hash=hashlib.sha256(b'secret').hexdigest(),
            revoked_at=None,
            expires_at=None,
            scopes=token_scopes,
            is_expired=lambda _now: False,
        )
    app = FastAPI()
    app.include_router(create_download_mutation_router(
        flask_app, find_user=lambda value: user if value == 7 else None,
        find_token=lambda prefix: token if prefix == 'test' else None,
        commit_token_touch=lambda _token: None,
        load_user_id=lambda value: user if value.startswith('7:') else None,
        login_manager=manager, data_access=data or FakeDownloads(),
    ))
    client = TestClient(app)
    client.cookies.set('session', dump_session_cookie({'_user_id': '7:fp'}, 'native-download-mutations-secret'))
    return client


def test_download_request_creation_checks_scope_path_and_returns_stream_url():
    data = FakeDownloads()
    response = make_client(role='user', data=data).post(
        '/api/downloads/games/12345678-1234-1234-1234-123456789abc',
        json={'kind': 'base'},
    )

    assert response.status_code == 200
    assert response.json()['download_id'] == 81
    assert response.json()['stream_url'] == '/download_zip/81'
    assert data.created == ('12345678-1234-1234-1234-123456789abc', 7, '/storage/fixture', '/storage/fixture')
    assert data.download_events == [('User initiated download for game: Fixture', 7)]


def test_port_download_echoes_port_kind_and_version():
    data = FakeDownloads()
    response = make_client(role='user', data=data).post(
        '/api/downloads/games/12345678-1234-1234-1234-123456789abc',
        json={'kind': 'port', 'version_uuid': 'zelda64recomp:linux', 'representation': 'companion_zip'},
    )

    assert response.status_code == 200
    assert response.json()['kind'] == 'port'
    assert response.json()['version_uuid'] == 'zelda64recomp:linux'


def test_download_started_event_is_attributed_to_authenticated_user(monkeypatch):
    from oneirodex.runtime_native.download_mutations import DownloadMutationData
    import oneirodex.utils.event_logging as event_logging

    events = []
    monkeypatch.setattr(event_logging, 'log_system_event', lambda *args, **kwargs: events.append((args, kwargs)))
    game = SimpleNamespace(name='Fixture')
    user = SimpleNamespace(id=42)

    DownloadMutationData().log_download_started(game, user)

    assert events == [(( 'User initiated download for game: Fixture',), {
        'event_type': 'game', 'event_level': 'information', 'audit_user': 42,
    })]


def test_orphan_version_cleanup_requires_librarian_and_reports_api_envelope():
    data = FakeDownloads()
    response = make_client(data=data).post(
        '/api/games/12345678-1234-1234-1234-123456789abc/versions/cleanup_orphans',
    )

    assert response.status_code == 200
    assert response.json()['removed'] == []
    assert response.json()['ok'] is True
    assert data.cleaned == ['12345678-1234-1234-1234-123456789abc']


def test_version_download_request_records_actual_file_size(tmp_path, monkeypatch):
    from oneirodex.runtime_native.download_mutations import DownloadMutationData

    class ScalarResult:
        def scalars(self):
            return self

        def first(self):
            return None

    class Session:
        def __init__(self):
            self.added = []
            self.commits = 0

        def execute(self, _statement):
            return ScalarResult()

        def add(self, row):
            self.added.append(row)

        def commit(self):
            self.commits += 1

    session = Session()
    monkeypatch.setitem(
        sys.modules,
        'oneirodex.runtime_native.db_session',
        SimpleNamespace(native_db=SimpleNamespace(session=session)),
    )
    monkeypatch.setitem(
        sys.modules,
        'oneirodex.utils.event_bus',
        SimpleNamespace(publish_download_event=lambda *_args, **_kwargs: None),
    )
    monkeypatch.setitem(
        sys.modules,
        'oneirodex.utils.event_logging',
        SimpleNamespace(log_system_event=lambda *_args, **_kwargs: None),
    )

    update_file = tmp_path / 'update.bin'
    update_file.write_bytes(b'legacy-sized-update')
    game = SimpleNamespace(
        uuid='12345678-1234-1234-1234-123456789abc',
        name='Fixture', full_disk_path='/storage/base', size=999,
        times_downloaded=0,
    )
    user = SimpleNamespace(id=7)

    DownloadMutationData().create_request(
        game,
        user,
        file_location=str(update_file),
        zip_file_path=str(update_file),
        kind='update',
        version_uuid='22345678-1234-1234-1234-123456789abc',
    )

    assert len(session.added) == 1
    assert session.added[0].download_size == len(b'legacy-sized-update')
    assert session.commits == 1
    assert game.times_downloaded == 0


@pytest.mark.parametrize('kind', ['update', 'extra'])
def test_selected_version_directory_is_zip_path_when_base_is_not_installed(tmp_path, kind):
    from oneirodex.runtime_native.download_mutations import DownloadMutationData

    version_dir = tmp_path / 'update-version'
    version_dir.mkdir()
    (version_dir / 'patch.dat').write_bytes(b'patch')
    game = SimpleNamespace(full_disk_path=None)

    assert DownloadMutationData().zip_path(
        game, str(version_dir), kind=kind, zip_hint=None,
    ) == str(version_dir)


def test_published_digest_beside_a_single_archive_keeps_it_a_single_file(tmp_path, monkeypatch):
    from oneirodex.runtime_native import download_mutations
    from oneirodex.runtime_native.download_mutations import DownloadMutationData

    monkeypatch.setattr(download_mutations, 'base_download_exclusions', lambda: ())
    folder = tmp_path / 'Game'
    folder.mkdir()
    (folder / 'Game.zip').write_bytes(b'PK\x03\x04')
    (folder / 'Game.zip.sha256').write_text('ab' * 32 + '  Game.zip\n')
    game = SimpleNamespace(full_disk_path=str(folder))

    assert DownloadMutationData().zip_path(
        game, str(folder), kind='base', zip_hint=None,
    ) == str(folder / 'Game.zip')
