"""DB-free outer-router checks for manual-identify writes."""
import asyncio
from types import SimpleNamespace

import httpx
from fastapi import FastAPI

from oneirodex.runtime_native import manual_identify_mutations


class MutationFake:
    def __init__(self):
        self.calls = []
        self.image_refresh_started = False

    def create(self, app, body, actor, *, from_unmatched):
        self.calls.append(('create', body.name, actor.id, from_unmatched))
        return {'game_uuid': 'game-created', 'redirect_url': '/admin/unmatched' if from_unmatched else '/library'}

    def quick(self, app, game_uuid, body, actor):
        self.calls.append(('quick', game_uuid, body.igdb_id, body.full_disk_path, actor.id))
        return {'game_uuid': game_uuid or 'game-quick', 'redirect_url': '/library', 'name': 'Picked'}

    def update(self, app, game_uuid, body, actor):
        self.calls.append(('update', game_uuid, body.name, actor.id))
        return {
            'game_uuid': game_uuid,
            'redirect_url': '/library',
            'image_refresh_started': self.image_refresh_started,
        }


def _request(app, method, path, **kwargs):
    async def perform():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://localhost') as client:
            return await client.request(method, path, **kwargs)
    return asyncio.run(perform())


def _admin():
    return SimpleNamespace(
        user=SimpleNamespace(id=17, name='Admin', role='admin', is_authenticated=True),
        token=None, session_data={}, should_set_session_cookie=False,
        has_scope=lambda _scope: True,
    )


def _build(monkeypatch, *, csrf=False, auth=None):
    config = {'SECRET_KEY': 'manual-identify-test', 'WTF_CSRF_ENABLED': csrf}
    app = SimpleNamespace(config=config, logger=SimpleNamespace(exception=lambda *_: None))
    data = MutationFake()
    auth = auth or _admin()
    data.auth = auth
    monkeypatch.setattr(manual_identify_mutations, 'request_auth_context', lambda *a, **k: auth)
    api = FastAPI()
    manual_identify_mutations.mount_manual_identify_mutation_routes(
        api, app, find_user=lambda _id: None, find_token=lambda _token: None,
        commit_token_touch=lambda _token: None, data_access=data,
    )
    return api, data


def _valid_payload():
    return {
        'igdb_id': 2_000_000_420,
        'name': 'Test Game',
        'full_disk_path': 'C:/games/test',
        'library_uuid': 'library-1',
        'summary': '', 'storyline': '', 'url': '', 'video_urls': '',
        'aggregated_rating': None, 'first_release_date': None,
        'status': '', 'category': '', 'item_kind': 'game',
        'developer': '', 'publisher': '',
        'genre_ids': [], 'game_mode_ids': [], 'theme_ids': [],
        'platform_ids': [], 'player_perspective_ids': [], 'provider_urls': {},
    }


def test_manual_identify_create_and_update_keep_contract_and_route_arguments(monkeypatch):
    app, data = _build(monkeypatch)
    created = _request(app, 'POST', '/api/admin/manual-identify?from_unmatched=true', json=_valid_payload())
    updated = _request(app, 'PUT', '/api/admin/manual-identify/game-42', json=_valid_payload())

    assert created.status_code == 201
    assert created.json()['ok'] is True
    assert created.json()['game_uuid'] == 'game-created'
    assert created.json()['redirect_url'] == '/admin/unmatched'
    assert updated.status_code == 200
    assert updated.json()['ok'] is True
    assert updated.json()['game_uuid'] == 'game-42'
    assert updated.headers.get('set-cookie', '').startswith('session=')
    assert data.auth.session_data['_flashes'] == [
        ('success', 'Game added successfully.'),
        ('success', 'Game updated successfully.'),
    ]
    assert data.calls == [
        ('create', 'Test Game', 17, True),
        ('update', 'game-42', 'Test Game', 17),
    ]


def test_manual_identify_token_writes_do_not_create_browser_flash(monkeypatch):
    auth = _admin()
    auth.token = SimpleNamespace(scopes=['admin'])
    app, data = _build(monkeypatch, auth=auth)

    response = _request(app, 'PUT', '/api/admin/manual-identify/game-42', json=_valid_payload())

    assert response.status_code == 200
    assert '_flashes' not in auth.session_data
    assert 'set-cookie' not in response.headers
    assert data.calls == [('update', 'game-42', 'Test Game', 17)]


def test_manual_identify_update_reports_image_refresh_to_browser_session(monkeypatch):
    app, data = _build(monkeypatch)
    data.image_refresh_started = True

    response = _request(app, 'PUT', '/api/admin/manual-identify/game-42', json=_valid_payload())

    assert response.status_code == 200
    assert response.json()['image_refresh_started'] is True
    assert response.headers.get('set-cookie', '').startswith('session=')
    assert data.auth.session_data['_flashes'] == [
        ('image-refresh', 'Game updated, downloading images'),
    ]
    assert data.auth.session_data['image_refresh_game_uuid'] == 'game-42'


def test_manual_identify_duplicate_id_error_includes_conflicting_id():
    assert manual_identify_mutations._duplicate_igdb_id_message(2_000_000_420) == (
        'The IGDB ID 2000000420 is already used by another game.'
    )


def test_manual_identify_invalid_payload_and_csrf_never_call_mutation_data(monkeypatch):
    app, data = _build(monkeypatch)
    invalid = _request(app, 'POST', '/api/admin/manual-identify', json={})
    assert invalid.status_code == 422
    assert invalid.json()['ok'] is False
    assert data.calls == []

    csrf_app, csrf_data = _build(monkeypatch, csrf=True)
    rejected = _request(csrf_app, 'PUT', '/api/admin/manual-identify/game-42', json=_valid_payload())
    assert rejected.status_code == 400
    assert csrf_data.calls == []


def test_manual_identify_image_refresh_uses_owned_worker_app_context(monkeypatch):
    import oneirodex.utils.background as background
    import oneirodex.utils.scanning as scanning

    app = object()
    game_uuid = '12345678-90ab-cdef-1234-567890abcdef'
    sentinel = object()
    calls = []

    def fake_run_in_background(*args, **kwargs):
        calls.append((args, kwargs))
        return sentinel

    monkeypatch.setattr(background, 'run_in_background', fake_run_in_background)
    monkeypatch.setattr(scanning, 'refresh_images_in_background', sentinel)

    result = manual_identify_mutations._queue_image_refresh(app, game_uuid)

    assert result is sentinel
    assert calls == [((app, sentinel, game_uuid), {
        'app': app,
        'name': 'oneirodex-refresh-images-12345678',
    })]


def test_background_worker_accepts_app_keyword_for_native_callbacks():
    from contextlib import contextmanager

    from oneirodex.utils.background import run_in_background

    class NativeApp:
        @contextmanager
        def app_context(self):
            yield self

    app = NativeApp()
    seen = {}

    def callback(game_uuid, *, app):
        seen['game_uuid'] = game_uuid
        seen['app'] = app

    thread = run_in_background(
        app, callback, 'game-uuid', app=app, name='test-native-callback',
    )
    thread.join(timeout=2)

    assert not thread.is_alive()
    assert seen == {'game_uuid': 'game-uuid', 'app': app}


def test_filesystem_helpers_accept_explicit_roots_without_flask_context(tmp_path, monkeypatch):
    from oneirodex.utils.helpers.fs import get_folder_size_in_bytes_updates, read_first_nfo_content
    from oneirodex.utils.local_metadata import write_local_metadata
    from oneirodex.utils.helpers import fs

    monkeypatch.setattr(fs, 'global_settings_row', lambda: None)

    root = tmp_path / 'games'
    game = root / 'Fixture'
    game.mkdir(parents=True)
    (game / 'info.nfo').write_text('fixture metadata', encoding='utf-8')
    outside = tmp_path / 'outside'
    outside.mkdir()
    (outside / 'info.nfo').write_text('outside metadata', encoding='utf-8')

    assert read_first_nfo_content(str(game), allowed_bases=[str(root)]) == 'fixture metadata'
    assert read_first_nfo_content(str(outside), allowed_bases=[str(root)]) is None
    assert get_folder_size_in_bytes_updates(str(game), allowed_bases=[str(root)]) > 0
    assert get_folder_size_in_bytes_updates(str(outside), allowed_bases=[str(root)]) == 0
    assert write_local_metadata(str(game), 17, game_title='Fixture', allowed_bases=[str(root)]) is True
    assert write_local_metadata(str(outside), 17, game_title='Outside', allowed_bases=[str(root)]) is False


def test_manual_identify_writes_are_refused_for_members_and_anonymous_callers(monkeypatch):
    member = SimpleNamespace(
        user=SimpleNamespace(id=18, name='Member', role='user', is_authenticated=True),
        token=None, session_data={}, should_set_session_cookie=False,
        has_scope=lambda _scope: True,
    )
    anonymous = SimpleNamespace(
        user=None, token=None, session_data={}, should_set_session_cookie=False,
        has_scope=lambda _scope: False,
    )
    for auth in (member, anonymous):
        app, data = _build(monkeypatch, auth=auth)
        created = _request(app, 'POST', '/api/admin/manual-identify', json=_valid_payload())
        updated = _request(app, 'PUT', '/api/admin/manual-identify/game-42', json=_valid_payload())

        assert created.status_code in (302, 401, 403)
        assert updated.status_code in (302, 401, 403)
        assert data.calls == []


def test_quick_identify_routes_take_one_catalog_id_and_leave_no_flash(monkeypatch):
    app, data = _build(monkeypatch)
    folder = _request(app, 'POST', '/api/admin/manual-identify/quick', json={
        'igdb_id': 1020, 'full_disk_path': '/games/GTA5', 'library_uuid': 'library-1',
    })
    game = _request(app, 'POST', '/api/admin/manual-identify/game-42/quick', json={'igdb_id': 1020})

    assert folder.status_code == 201
    assert folder.json()['name'] == 'Picked'
    assert game.status_code == 200
    assert game.json()['game_uuid'] == 'game-42'
    assert '_flashes' not in data.auth.session_data
    assert data.calls == [
        ('quick', None, 1020, '/games/GTA5', 17),
        ('quick', 'game-42', 1020, '', 17),
    ]


def test_quick_identify_refuses_custom_ids_extra_fields_and_members(monkeypatch):
    app, data = _build(monkeypatch)
    custom = _request(app, 'POST', '/api/admin/manual-identify/quick', json={'igdb_id': 2_000_000_420})
    extra = _request(app, 'POST', '/api/admin/manual-identify/game-1/quick', json={'igdb_id': 5, 'name': 'x'})
    assert custom.status_code == 422
    assert extra.status_code == 422
    assert data.calls == []

    member = SimpleNamespace(
        user=SimpleNamespace(id=18, name='Member', role='user', is_authenticated=True),
        token=None, session_data={}, should_set_session_cookie=False,
        has_scope=lambda _scope: True,
    )
    app, data = _build(monkeypatch, auth=member)
    refused = _request(app, 'POST', '/api/admin/manual-identify/game-1/quick', json={'igdb_id': 5})
    assert refused.status_code in (302, 401, 403)
    assert data.calls == []


def _igdb_row():
    return {
        'id': 1020, 'name': 'Grand Theft Auto V', 'summary': 'Heists.', 'storyline': '',
        'url': 'https://www.igdb.com/games/grand-theft-auto-v',
        'first_release_date': 1379376000, 'aggregated_rating': 96.4,
        'videos': [{'video_id': 'abc'}, {}], 'involved_companies': [7, 8],
        'status': 1, 'category': 0,
    }


def test_quick_identify_body_fills_the_form_from_igdb_and_keeps_the_copys_own_fields():
    from datetime import date

    links = [
        SimpleNamespace(url_type='steam', url='https://store.steampowered.com/app/271590'),
        SimpleNamespace(url_type='youtube', url='https://youtube.com/x'),
    ]
    game = SimpleNamespace(item_kind='game', urls=links)
    body = manual_identify_mutations.quick_identify_body(
        _igdb_row(), full_disk_path='/games/GTA5', library_uuid='library-1', game=game,
    )
    assert body.igdb_id == 1020
    assert body.name == 'Grand Theft Auto V'
    assert body.first_release_date == date(2013, 9, 17)
    assert body.aggregated_rating == 96.4
    assert body.video_urls == 'https://www.youtube.com/watch?v=abc'
    assert body.full_disk_path == '/games/GTA5'
    assert body.genre_ids == []
    # Store links describe the copy on disk; only form-owned keys go back.
    assert body.provider_urls == {'steam': 'https://store.steampowered.com/app/271590'}
    assert body.status == 'RELEASED'
    assert body.category == 'MAIN_GAME'
    assert body.item_kind == 'game'

    fresh = manual_identify_mutations.quick_identify_body(
        {'id': 9, 'name': 'Bare', 'url': 'javascript:alert(1)', 'aggregated_rating': 140},
        full_disk_path='/games/Bare', library_uuid='library-1',
    )
    assert fresh.url == ''
    assert fresh.aggregated_rating == 100.0
    assert fresh.provider_urls == {}


def test_quick_identify_creates_from_the_folder_and_adds_companies(monkeypatch):
    data = manual_identify_mutations.ManualIdentifyMutationData()
    created = []
    companies = []
    monkeypatch.setattr(manual_identify_mutations, '_fetch_igdb_row', lambda _id: _igdb_row())
    monkeypatch.setattr(
        manual_identify_mutations, '_attach_companies',
        lambda uuid, row: companies.append((uuid, row['involved_companies'])),
    )

    def fake_create(app, body, actor, *, from_unmatched):
        created.append((body.igdb_id, body.full_disk_path, body.library_uuid, from_unmatched))
        return {'game_uuid': 'game-new', 'redirect_url': '/admin/unmatched'}

    monkeypatch.setattr(data, 'create', fake_create)
    quick = SimpleNamespace(igdb_id=1020, full_disk_path='/games/GTA5', library_uuid='library-1')

    result = data.quick(object(), None, quick, SimpleNamespace(id=1, name='Admin'))

    assert result['game_uuid'] == 'game-new'
    assert result['name'] == 'Grand Theft Auto V'
    assert created == [(1020, '/games/GTA5', 'library-1', True)]
    assert companies == [('game-new', [7, 8])]


def test_quick_identify_reports_missing_folder_or_unknown_id(monkeypatch):
    data = manual_identify_mutations.ManualIdentifyMutationData()
    monkeypatch.setattr(manual_identify_mutations, '_fetch_igdb_row', lambda _id: None)
    actor = SimpleNamespace(id=1, name='Admin')

    no_folder = data.quick(object(), None, SimpleNamespace(igdb_id=5, full_disk_path='', library_uuid=''), actor)
    unknown = data.quick(
        object(), None, SimpleNamespace(igdb_id=5, full_disk_path='/g', library_uuid='l'), actor,
    )
    assert no_folder['code'] == 'bad_request'
    assert unknown == {'error': 'IGDB has no game with ID 5.', 'code': 'not_found'}
