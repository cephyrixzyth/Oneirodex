"""Store ownership sync: matching logic and browse payload tests."""

from unittest.mock import patch
from uuid import uuid4
import json
import os

import pytest
from flask import Flask
from flask_login import LoginManager, login_user
from sqlalchemy import select

from oneirodex.models import Game, GlobalSettings, Library, StoreAccount, User, UserOwnedTitle
from oneirodex.platform import LibraryPlatform
from oneirodex.utils import store_ownership
from oneirodex.utils import store_ownership_common
from oneirodex.utils.store_ownership import (
    connect_gog_account,
    disconnect_epic_account,
    disconnect_gog_account,
    import_epic_csv,
    import_gog_csv,
    import_meta_quest_csv,
    import_steam_csv,
    match_title_to_library_game,
    ownership_flags,
    upsert_owned_title,
)
from oneirodex.utils.store_sync_errors import StoreSyncError


@pytest.fixture(autouse=True)
def _store_credential_test_keyring(tmp_path, monkeypatch):
    from cryptography.fernet import Fernet

    path = tmp_path / 'store-credential-test-keyring.json'
    path.write_text(json.dumps({
        'active_key_id': 'test',
        'keys': {'test': Fernet.generate_key().decode('ascii')},
    }), encoding='utf-8')
    if os.name != 'nt':
        path.chmod(0o600)
    monkeypatch.setenv('ONEIRODEX_REUSABLE_SECRET_KEYRING_FILE', str(path))


@pytest.fixture
def lib(db_session):
    library = Library(name=f'OwnLib_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(library)
    db_session.commit()
    return library


@pytest.fixture
def user(db_session):
    uid = str(uuid4())
    row = User(
        name=f'ownuser_{uid[:8]}',
        email=f'ownuser_{uid[:8]}@example.com',
        role='user',
        user_id=uid,
        state=True,
    )
    row.set_password('password123')
    db_session.add(row)
    db_session.commit()
    return row


def _login(client, app, user):
    with client.session_transaction() as sess:
        sess['_user_id'] = str(user.get_id())
        sess['_fresh'] = True
    with app.test_request_context():
        login_user(user)


def _unique_steam_app_id() -> int:
    """Avoid collisions with leftover rows in the shared test DB."""
    return 700_000_000 + (uuid4().int % 99_000_000)


def test_ownership_outbound_maps_oversized_provider_body_to_redacted_error(monkeypatch):
    from oneirodex.utils.http_safe import ResponseTooLarge

    def too_large(*_args, **_kwargs):
        raise ResponseTooLarge('private upstream body content')

    monkeypatch.setattr(store_ownership_common, 'safe_request_limited', too_large)
    with pytest.raises(StoreSyncError) as caught:
        store_ownership_common._outbound('GET', 'https://provider.invalid/list')

    assert caught.value.reason == 'invalid_response'
    assert 'private upstream' not in str(caught.value)


def test_match_steam_app_id(db_session, lib):
    game_uuid = str(uuid4())
    app_id = _unique_steam_app_id()
    game = Game(
        uuid=game_uuid,
        name='Portal 2',
        library_uuid=lib.uuid,
        steam_app_id=app_id,
    )
    db_session.add(game)
    db_session.commit()

    assert match_title_to_library_game('steam', str(app_id)) == game_uuid
    assert match_title_to_library_game('steam', '999999999') is None
    assert match_title_to_library_game('gog', '1207658924', 'The Witcher 3') is None


def test_match_gog_epic_by_unique_name(db_session, lib):
    game_uuid = str(uuid4())
    title = f'Cyberpunk Test {uuid4().hex[:8]}'
    game = Game(
        uuid=game_uuid,
        name=title,
        library_uuid=lib.uuid,
    )
    db_session.add(game)
    db_session.commit()

    assert match_title_to_library_game('gog', '1096317825', title) == game_uuid
    assert match_title_to_library_game('epic', 'fn', title) == game_uuid
    assert match_title_to_library_game('gog', '1096317825', title.upper()) == game_uuid
    assert match_title_to_library_game('gog', '1096317825') is None


def test_match_gog_ambiguous_name_returns_none(db_session, lib):
    name = f'Ambiguous Title {uuid4().hex[:6]}'
    db_session.add_all([
        Game(uuid=str(uuid4()), name=name, library_uuid=lib.uuid),
        Game(uuid=str(uuid4()), name=name, library_uuid=lib.uuid),
    ])
    db_session.commit()

    assert match_title_to_library_game('gog', '999', name) is None


def test_ownership_flags():
    owned = ownership_flags('abc', {'abc', 'def'})
    assert owned == {'owned': True, 'store_owned': True}
    not_owned = ownership_flags('xyz', {'abc'})
    assert not_owned == {'owned': False, 'store_owned': False}


def test_store_filters_postgres_preserve_child_acl(db_session, lib, user):
    from oneirodex.models import UserLibraryAccess
    from oneirodex.utils.library_acl import apply_game_access_filters
    from oneirodex.utils.ownership_filters import apply_ownership_filters
    hidden = Library(name=f'Hidden_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(hidden)
    db_session.flush()
    visible_id, hidden_id, unknown_id = (str(uuid4()) for _ in range(3))
    db_session.add_all([
        Game(uuid=visible_id,name='Edition A',library_uuid=lib.uuid),
        Game(uuid=hidden_id,name='Edition B',library_uuid=hidden.uuid),
        Game(uuid=unknown_id,name='Unknown ownership',library_uuid=lib.uuid),
        UserLibraryAccess(user_id=user.id,library_uuid=lib.uuid),
    ])
    user.role = 'child'
    db_session.flush()
    db_session.add_all([
        UserOwnedTitle(user_id=user.id,store='steam',external_app_id='filter-a',matched_game_uuid=visible_id),
        UserOwnedTitle(user_id=user.id,store='gog',external_app_id='filter-b',matched_game_uuid=visible_id),
        UserOwnedTitle(user_id=user.id,store='steam',external_app_id='filter-c',matched_game_uuid=hidden_id),
    ])
    db_session.commit()
    base = apply_game_access_filters(select(Game.uuid), user)
    owned = apply_ownership_filters(base,{'store':'steam,gog','store_match':'all'},user=user)
    assert set(db_session.execute(owned).scalars()) == {visible_id}
    unknown = apply_ownership_filters(base,{'ownership':'unrecorded'},user=user)
    assert set(db_session.execute(unknown).scalars()) == {unknown_id}


def test_repeat_name_import_is_idempotent_and_requires_review(db_session, lib, user):
    title = f'Edition ambiguity {uuid4().hex[:8]}'
    db_session.add_all([Game(uuid=str(uuid4()),name=title,library_uuid=lib.uuid),
                        Game(uuid=str(uuid4()),name=title,library_uuid=lib.uuid)])
    db_session.commit()
    upsert_owned_title(user.id,'gog','repeat-test',title)
    db_session.commit()
    upsert_owned_title(user.id,'gog','repeat-test',title)
    db_session.commit()
    rows = db_session.execute(select(UserOwnedTitle).filter_by(user_id=user.id,store='gog',external_app_id='repeat-test')).scalars().all()
    assert len(rows) == 1 and rows[0].matched_game_uuid is None


def test_upsert_owned_title_matches_library(db_session, lib, user):
    game_uuid = str(uuid4())
    app_id = _unique_steam_app_id()
    game = Game(
        uuid=game_uuid,
        name='Half-Life 2',
        library_uuid=lib.uuid,
        steam_app_id=app_id,
    )
    db_session.add(game)
    db_session.commit()
    row = upsert_owned_title(user.id, 'steam', str(app_id), 'Half-Life 2')
    db_session.commit()
    assert row.matched_game_uuid == game_uuid


def test_owned_title_safety_cap_is_atomic_and_allows_existing_updates(db_session, user, monkeypatch):
    monkeypatch.setattr(store_ownership_common, 'MAX_OWNED_TITLES_PER_USER', 2)
    upsert_owned_title(user.id, 'gog', 'quota-a', 'First')
    upsert_owned_title(user.id, 'gog', 'quota-b', 'Second')
    db_session.commit()

    with pytest.raises(StoreSyncError) as caught:
        upsert_owned_title(user.id, 'gog', 'quota-c', 'Third')
    assert caught.value.reason == 'ownership_limit'
    rows = db_session.execute(
        select(UserOwnedTitle).filter_by(user_id=user.id, store='gog')
    ).scalars().all()
    assert len(rows) == 2

    existing = upsert_owned_title(user.id, 'gog', 'quota-a', 'Renamed')
    db_session.commit()
    assert existing.name == 'Renamed'
    rows = db_session.execute(
        select(UserOwnedTitle).filter_by(user_id=user.id, store='gog')
    ).scalars().all()
    assert len(rows) == 2


def test_import_steam_csv(db_session, lib, user):
    _ensure_global_settings(db_session, enable_store_ownership_sync=True)
    game_uuid = str(uuid4())
    app_id = _unique_steam_app_id()
    orphan_app_id = _unique_steam_app_id()
    game = Game(
        uuid=game_uuid,
        name='Dota 2',
        library_uuid=lib.uuid,
        steam_app_id=app_id,
    )
    db_session.add(game)
    db_session.commit()

    result = import_steam_csv(user.id, f'appid\n{app_id}\n{orphan_app_id}\n')
    assert result['imported'] == 2
    assert result['matched'] == 1

    rows = db_session.execute(
        select(UserOwnedTitle).filter_by(user_id=user.id, store='steam')
    ).scalars().all()
    assert len(rows) == 2


def test_ownership_csv_route_returns_safe_conflict_at_cumulative_cap(
    client, app, db_session, user, monkeypatch,
):
    _ensure_global_settings(db_session, enable_store_ownership_sync=True)
    monkeypatch.setattr(store_ownership_common, 'MAX_OWNED_TITLES_PER_USER', 1)
    _login(client, app, user)
    first_id, second_id = str(_unique_steam_app_id()), str(_unique_steam_app_id())

    first = client.post('/api/ownership/steam/csv', json={'csv': f'appid\n{first_id}\n'})
    assert first.status_code == 200
    blocked = client.post('/api/ownership/steam/csv', json={'csv': f'appid\n{second_id}\n'})

    assert blocked.status_code == 409
    assert blocked.get_json()['error_code'] == 'conflict'
    assert 'safety limit' in blocked.get_json()['error'].lower()
    rows = db_session.execute(
        select(UserOwnedTitle).filter_by(user_id=user.id, store='steam')
    ).scalars().all()
    assert [row.external_app_id for row in rows] == [first_id]


def test_import_gog_csv_matches_by_name(db_session, lib, user):
    _ensure_global_settings(db_session, enable_store_ownership_sync=True)
    game_uuid = str(uuid4())
    title = f'Divinity Test {uuid4().hex[:8]}'
    game = Game(
        uuid=game_uuid,
        name=title,
        library_uuid=lib.uuid,
    )
    db_session.add(game)
    db_session.commit()

    result = import_gog_csv(
        user.id,
        f'product_id,name\n1207658924,{title}\n9999999999,Unknown Game\n',
    )
    assert result['imported'] == 2
    assert result['matched'] == 0

    matched = db_session.execute(
        select(UserOwnedTitle).filter_by(
            user_id=user.id,
            store='gog',
            external_app_id='1207658924',
        )
    ).scalars().first()
    assert matched is not None
    assert matched.matched_game_uuid is None


def test_import_meta_quest_csv_matches_by_name(db_session, lib, user):
    _ensure_global_settings(db_session, enable_store_ownership_sync=True)
    game_uuid = str(uuid4())
    title = f'Quest Exclusive {uuid4().hex[:8]}'
    game = Game(uuid=game_uuid, name=title, library_uuid=lib.uuid)
    db_session.add(game)
    db_session.commit()

    result = import_meta_quest_csv(
        user.id,
        f'meta_id,name\nquest-app-1,{title}\nquest-app-2,Unknown Quest Title\n',
    )
    assert result['imported'] == 2
    assert result['matched'] == 0
    assert result['store'] == 'meta_quest'

    matched = db_session.execute(
        select(UserOwnedTitle).filter_by(
            user_id=user.id,
            store='meta_quest',
            external_app_id='quest-app-1',
        )
    ).scalars().first()
    assert matched is not None
    assert matched.matched_game_uuid is None


def test_match_meta_quest_by_game_url(db_session, lib):
    from oneirodex.models import GameURL

    game_uuid = str(uuid4())
    quest_id = f'oculus-{uuid4().hex[:12]}'
    game = Game(uuid=game_uuid, name='URL Linked Quest', library_uuid=lib.uuid)
    db_session.add(game)
    db_session.flush()
    db_session.add(GameURL(game_uuid=game_uuid, url_type='meta_quest', url=quest_id))
    db_session.commit()

    assert match_title_to_library_game('meta_quest', quest_id) == game_uuid
    assert match_title_to_library_game('meta_quest', 'other-id', 'No Match Name') is None


def test_import_epic_csv_matches_by_name(db_session, lib, user):
    _ensure_global_settings(db_session, enable_store_ownership_sync=True)
    game_uuid = str(uuid4())
    title = f'Hades Test {uuid4().hex[:8]}'
    game = Game(
        uuid=game_uuid,
        name=title,
        library_uuid=lib.uuid,
    )
    db_session.add(game)
    db_session.commit()

    result = import_epic_csv(
        user.id,
        f'catalog_item_id,name\nhades,{title}\norphan,Missing Game\n',
    )
    assert result['imported'] == 2
    assert result['matched'] == 0

    matched = db_session.execute(
        select(UserOwnedTitle).filter_by(
            user_id=user.id,
            store='epic',
            external_app_id='hades',
        )
    ).scalars().first()
    assert matched is not None
    assert matched.matched_game_uuid is None


def test_disconnect_gog_clears_account_and_titles(db_session, user):
    connect_gog_account(user.id, gog_user_id='gog-user-1')
    upsert_owned_title(user.id, 'gog', '1207658924', 'Some Game')
    db_session.commit()

    disconnect_gog_account(user.id)

    account = db_session.execute(
        select(StoreAccount).filter_by(user_id=user.id, store='gog')
    ).scalars().first()
    titles = db_session.execute(
        select(UserOwnedTitle).filter_by(user_id=user.id, store='gog')
    ).scalars().all()
    assert account is None
    assert titles == []


def test_disconnect_epic_clears_account_and_titles(db_session, user):
    upsert_owned_title(user.id, 'epic', 'fn', 'Fortnite')
    db_session.commit()

    disconnect_epic_account(user.id)

    account = db_session.execute(
        select(StoreAccount).filter_by(user_id=user.id, store='epic')
    ).scalars().first()
    titles = db_session.execute(
        select(UserOwnedTitle).filter_by(user_id=user.id, store='epic')
    ).scalars().all()
    assert account is None
    assert titles == []


def test_browse_includes_gog_owned_when_matched(client, app, db_session, lib, user):
    game_uuid = str(uuid4())
    title = f'Stardew Test {uuid4().hex[:8]}'
    game = Game(
        uuid=game_uuid,
        name=title,
        library_uuid=lib.uuid,
    )
    db_session.add(game)
    owned_title = upsert_owned_title(user.id, 'gog', '1456460669', title)
    db_session.commit()

    _login(client, app, user)
    review = client.post(f'/api/ownership/titles/{owned_title.id}/match',
                        json={'game_uuid': game_uuid, 'expected_revision': 0})
    assert review.status_code == 200
    resp = client.get(f'/browse_games?per_page=50&library_uuid={lib.uuid}')
    assert resp.status_code == 200
    payload = resp.get_json()
    matched = next(g for g in payload['games'] if g['uuid'] == game_uuid)
    assert matched['owned'] is True
    assert matched['store_owned'] is True


def test_ownership_gog_api_disabled(client, app, db_session, user):
    _ensure_global_settings(db_session, enable_store_ownership_sync=False)

    _login(client, app, user)
    resp = client.post('/api/ownership/gog/csv', json={'csv': '123,Game\n'})
    assert resp.status_code == 403


def test_store_csv_title_limit_rejects_before_database_writes(app, monkeypatch):
    monkeypatch.setattr(store_ownership, 'is_ownership_sync_enabled', lambda: True)
    monkeypatch.setattr(
        store_ownership,
        'upsert_owned_title',
        lambda *_args, **_kwargs: pytest.fail('over-limit CSV must be rejected before writes'),
    )
    csv_text = ''.join(f'{index},Title {index}\n' for index in range(store_ownership.MAX_TITLES + 1))

    with app.app_context(), pytest.raises(ValueError, match='more than 50000 titles'):
        store_ownership.import_store_csv(1, 'gog', csv_text)


def test_store_csv_byte_limit_rejects_utf8_input_before_parsing(monkeypatch):
    monkeypatch.setattr(store_ownership, 'is_ownership_sync_enabled', lambda: True)
    monkeypatch.setattr(store_ownership, 'MAX_OWNERSHIP_CSV_BYTES', 8)
    monkeypatch.setattr(
        store_ownership.csv,
        'reader',
        lambda *_args, **_kwargs: pytest.fail('oversized CSV must be rejected before parsing'),
    )

    with pytest.raises(ValueError, match='16 MiB size limit'):
        store_ownership.import_store_csv(1, 'gog', 'あ' * 3)


def test_browse_includes_owned_when_matched(client, app, db_session, lib, user):
    game_uuid = str(uuid4())
    app_id = _unique_steam_app_id()
    game = Game(
        uuid=game_uuid,
        name='Counter-Strike 2',
        library_uuid=lib.uuid,
        steam_app_id=app_id,
    )
    db_session.add(game)
    upsert_owned_title(user.id, 'steam', str(app_id), 'Counter-Strike 2')
    db_session.commit()

    _login(client, app, user)
    resp = client.get(f'/browse_games?per_page=50&library_uuid={lib.uuid}')
    assert resp.status_code == 200
    payload = resp.get_json()
    matched = next(g for g in payload['games'] if g['uuid'] == game_uuid)
    assert matched['owned'] is True
    assert matched['store_owned'] is True


def test_browse_owned_false_without_match(client, app, db_session, lib, user):
    game_uuid = str(uuid4())
    game = Game(
        uuid=game_uuid,
        name='Unowned Game',
        library_uuid=lib.uuid,
        steam_app_id=_unique_steam_app_id(),
    )
    db_session.add(game)
    db_session.commit()

    _login(client, app, user)
    resp = client.get(f'/browse_games?per_page=50&library_uuid={lib.uuid}')
    assert resp.status_code == 200
    payload = resp.get_json()
    row = next(g for g in payload['games'] if g['uuid'] == game_uuid)
    assert row['owned'] is False
    assert row['store_owned'] is False


def _ensure_global_settings(db_session, **kwargs):
    settings = db_session.execute(select(GlobalSettings).order_by(GlobalSettings.id).limit(1)).scalars().first()
    if not settings:
        settings = GlobalSettings()
        db_session.add(settings)
    for key, value in kwargs.items():
        setattr(settings, key, value)
    db_session.commit()
    return settings


def test_ownership_api_disabled(client, app, db_session, user):
    _ensure_global_settings(db_session, enable_store_ownership_sync=False)

    _login(client, app, user)
    resp = client.post(
        '/api/ownership/steam',
        json={'steam_id': '76561198000000000'},
    )
    assert resp.status_code == 403


@patch('oneirodex.utils.store_ownership._outbound')
def test_steam_sync_register_only(mock_out, db_session, user):
    from oneirodex.utils.store_ownership import connect_steam_account, sync_steam_owned_games

    _ensure_global_settings(
        db_session,
        enable_store_ownership_sync=True,
        steam_web_api_key='test-key',
    )

    connect_steam_account(user.id, '76561198000000000')
    mock_out.return_value.status_code = 200
    mock_out.return_value.json.return_value = {
        'response': {
            'games': [
                {'appid': 570, 'name': 'Dota 2'},
                {'appid': 730, 'name': 'CS2'},
            ],
        },
    }

    result = sync_steam_owned_games(user.id)
    assert result['synced'] == 2
    assert mock_out.call_count == 1
    call_args = mock_out.call_args
    assert 'GetOwnedGames' in call_args[0][1]

    rows = db_session.execute(
        select(UserOwnedTitle).filter_by(user_id=user.id, store='steam')
    ).scalars().all()
    assert len(rows) == 2


@patch('oneirodex.utils.store_ownership_gog._outbound')
def test_gog_live_sync_register_only(mock_out, db_session, user):
    from oneirodex.utils.store_ownership import connect_gog_account, sync_gog_owned_games

    _ensure_global_settings(db_session, enable_store_ownership_sync=True)
    connect_gog_account(user.id, refresh_token='refresh-abc')

    def fake_out(method, url, **kwargs):
        class Resp:
            status_code = 200
            content = b'{}'

            def json(self):
                if 'token' in url:
                    return {'access_token': 'acc', 'refresh_token': 'refresh-abc'}
                if 'user/data/games' in url:
                    return {'owned': [1207658924, 12]}
                if 'products' in url:
                    return [
                        {'id': 1207658924, 'title': 'The Witcher 3'},
                        {'id': 12, 'title': 'Demo'},
                    ]
                return {}

            def raise_for_status(self):
                return None

        return Resp()

    mock_out.side_effect = fake_out
    result = sync_gog_owned_games(user.id)
    assert result['synced'] == 2
    assert result['store'] == 'gog'
    rows = db_session.execute(
        select(UserOwnedTitle).filter_by(user_id=user.id, store='gog')
    ).scalars().all()
    assert {row.external_app_id for row in rows} == {'1207658924', '12'}
    account = db_session.execute(
        select(StoreAccount).filter_by(user_id=user.id, store='gog')
    ).scalars().one()
    from oneirodex.utils.store_credentials import read_store_credential
    assert 'refresh_token' in read_store_credential(account)
    assert account.credential is None and account.credential_ciphertext.startswith('odsc:v1:')
    assert 'access_token' not in account.to_dict()


@patch('oneirodex.utils.store_ownership_epic._outbound')
def test_epic_live_sync_register_only(mock_out, db_session, user):
    from oneirodex.utils.store_ownership import connect_epic_account, sync_epic_owned_games

    _ensure_global_settings(db_session, enable_store_ownership_sync=True)
    connect_epic_account(
        user.id,
        device_auth={
            'account_id': 'acc1',
            'device_id': 'dev1',
            'secret': 'sec1',
        },
    )

    def fake_out(method, url, **kwargs):
        class Resp:
            status_code = 200
            content = b'{}'

            def json(self):
                if 'oauth/token' in url:
                    return {'access_token': 'eg1', 'displayName': 'Player'}
                if 'library' in url:
                    return {
                        'records': [
                            {'catalogItemId': 'cat-a', 'title': 'Fortnite'},
                            {'catalogItemId': 'cat-b', 'appName': 'Other'},
                        ],
                        'responseMetadata': {},
                    }
                return {}

            def raise_for_status(self):
                return None

        return Resp()

    mock_out.side_effect = fake_out
    result = sync_epic_owned_games(user.id)
    assert result['synced'] == 2
    assert result['store'] == 'epic'
    rows = db_session.execute(
        select(UserOwnedTitle).filter_by(user_id=user.id, store='epic')
    ).scalars().all()
    assert {row.external_app_id for row in rows} == {'cat-a', 'cat-b'}


@patch('oneirodex.utils.store_ownership_gog._outbound')
def test_gog_401_fails_honestly(mock_out, db_session, user):
    from oneirodex.utils.store_ownership import connect_gog_account, sync_gog_owned_games

    _ensure_global_settings(db_session, enable_store_ownership_sync=True)
    connect_gog_account(user.id, refresh_token='dead-token')

    class Resp:
        status_code = 401
        content = b'{}'

        def json(self):
            return {}

        def raise_for_status(self):
            raise AssertionError('401 must not be treated as success')

    mock_out.return_value = Resp()
    with pytest.raises(ValueError, match='rejected'):
        sync_gog_owned_games(user.id)


def test_flatten_amazon_nile_user_json():
    from oneirodex.utils.store_ownership import _flatten_amazon_credential

    nested = {
        'tokens': {
            'bearer': {
                'access_token': 'acc',
                'refresh_token': 'ref',
            }
        },
        'extensions': {
            'device_info': {'device_serial_number': 'SERIAL1'},
            'customer_info': {'user_id': 'amzn1.account.x'},
        },
    }
    flat = _flatten_amazon_credential(nested)
    assert flat['refresh_token'] == 'ref'
    assert flat['access_token'] == 'acc'
    assert flat['device_serial'] == 'SERIAL1'
    assert flat['user_id'] == 'amzn1.account.x'


@patch('oneirodex.utils.store_ownership_amazon._outbound')
def test_amazon_live_sync_register_only(mock_out, db_session, user):
    from oneirodex.utils.store_ownership import connect_amazon_account, sync_amazon_owned_games

    _ensure_global_settings(db_session, enable_store_ownership_sync=True)
    connect_amazon_account(
        user.id,
        credential={
            'refresh_token': 'amzn-refresh',
            'device_serial': 'DEVSERIAL',
        },
    )

    def fake_out(method, url, **kwargs):
        class Resp:
            status_code = 200
            content = b'{}'

            def json(self):
                if 'auth/token' in url:
                    return {'access_token': 'amzn-access', 'expires_in': 3600}
                if 'entitlements' in url:
                    return {
                        'entitlements': [
                            {'product': {'id': 'prod-a', 'title': 'Amazon Game A'}},
                            {'product': {'id': 'prod-b', 'title': 'Amazon Game B'}},
                        ]
                    }
                return {}

            def raise_for_status(self):
                return None

        return Resp()

    mock_out.side_effect = fake_out
    result = sync_amazon_owned_games(user.id)
    assert result['synced'] == 2
    assert result['store'] == 'amazon'
    called_urls = [call.args[1] for call in mock_out.call_args_list]
    assert any('auth/token' in url for url in called_urls)
    assert any('entitlements' in url for url in called_urls)
    assert all('GetGameDownload' not in url for url in called_urls)
    rows = db_session.execute(
        select(UserOwnedTitle).filter_by(user_id=user.id, store='amazon')
    ).scalars().all()
    assert {row.external_app_id for row in rows} == {'prod-a', 'prod-b'}
    account = db_session.execute(
        select(StoreAccount).filter_by(user_id=user.id, store='amazon')
    ).scalars().one()
    from oneirodex.utils.store_credentials import read_store_credential
    assert 'refresh_token' in read_store_credential(account)
    assert account.credential is None and account.credential_ciphertext.startswith('odsc:v1:')
    assert 'access_token' not in account.to_dict()


@patch('oneirodex.utils.store_ownership_amazon._outbound')
def test_amazon_401_fails_honestly(mock_out, db_session, user):
    from oneirodex.utils.store_ownership import connect_amazon_account, sync_amazon_owned_games

    _ensure_global_settings(db_session, enable_store_ownership_sync=True)
    connect_amazon_account(
        user.id,
        credential={'refresh_token': 'dead-token', 'device_serial': 'DEVSERIAL'},
    )

    class Resp:
        status_code = 401
        content = b'{}'

        def json(self):
            return {}

        def raise_for_status(self):
            raise AssertionError('401 must not be treated as success')

    mock_out.return_value = Resp()
    with pytest.raises(ValueError, match='rejected'):
        sync_amazon_owned_games(user.id)


# --- INSP-42 / H4a: Xbox + PSN, register-only, opt-in, unofficial -------------

def test_unofficial_stores_default_to_csv_snapshot(db_session, user, monkeypatch):
    from oneirodex.utils.store_ownership import (
        connect_psn_account,
        connect_xbox_account,
        get_ownership_summary,
        import_psn_csv,
        import_xbox_csv,
        store_sync_mode,
        sync_psn_owned_games,
        sync_xbox_owned_games,
        unofficial_store_opt_in,
    )
    from oneirodex.utils.ownership_poller import _live_sync_handlers, live_sync_stores

    monkeypatch.delenv('ENABLE_UNOFFICIAL_STORE_SYNC', raising=False)
    _ensure_global_settings(db_session, enable_store_ownership_sync=True)
    assert unofficial_store_opt_in() == frozenset()
    assert store_sync_mode('xbox') == 'snapshot' and store_sync_mode('psn') == 'snapshot'
    assert set(live_sync_stores()) == {'steam', 'gog', 'epic', 'amazon'}
    assert set(_live_sync_handlers()) == {'steam', 'gog', 'epic', 'amazon'}

    # CSV always works, no client, no opt-in
    assert import_xbox_csv(user.id, 'title_id,name\n1234ABCD,Halo Infinite\n')['imported'] >= 1
    assert import_psn_csv(user.id, 'np_communication_id,name\nNPWR20188_00,Astro Bot\n')['imported'] >= 1
    connect_xbox_account(user.id, credential={'oauth': {'refresh_token': 'x'}})
    connect_psn_account(user.id, npsso='npsso-secret')
    for fn in (sync_xbox_owned_games, sync_psn_owned_games):
        with pytest.raises(PermissionError) as exc:
            fn(user.id)
        assert 'opt-in' in str(exc.value) and 'ENABLE_UNOFFICIAL_STORE_SYNC' in str(exc.value)

    summary = get_ownership_summary(user.id)
    assert summary['stores']['xbox']['unofficial'] is True and summary['stores']['xbox']['opt_in'] is False
    assert summary['stores']['xbox']['sync_mode'] == 'snapshot'
    assert summary['stores']['steam']['unofficial'] is False and summary['stores']['steam']['opt_in'] is None
    assert summary['unofficial_opt_in'] == []


def test_unofficial_stores_go_live_only_when_opted_in(db_session, user, monkeypatch):
    from oneirodex.utils import store_ownership_psn, store_ownership_xbox
    from oneirodex.utils.store_ownership import (
        connect_psn_account,
        connect_xbox_account,
        store_sync_mode,
        sync_psn_owned_games,
        sync_xbox_owned_games,
    )
    from oneirodex.utils.ownership_poller import _live_sync_handlers, live_sync_stores

    monkeypatch.setenv('ENABLE_UNOFFICIAL_STORE_SYNC', 'xbox, psn')
    _ensure_global_settings(db_session, enable_store_ownership_sync=True)
    assert store_sync_mode('xbox') == 'live' and store_sync_mode('psn') == 'live'
    assert set(live_sync_stores()) == {'steam', 'gog', 'epic', 'amazon', 'xbox', 'psn'}
    assert set(_live_sync_handlers()) == set(live_sync_stores())

    # Without the optional client the sync says which package, and CSV is the fallback
    monkeypatch.setattr(store_ownership_xbox, 'python_xbox_available', lambda: False)
    connect_xbox_account(user.id, credential={'oauth': {'refresh_token': 'x'}})
    with pytest.raises(ValueError) as exc:
        sync_xbox_owned_games(user.id)
    assert 'python-xbox' in str(exc.value) and 'CSV' in str(exc.value)

    # With the client (mocked), IDs + names land in the register and nothing else is called
    monkeypatch.setattr(store_ownership_xbox, 'python_xbox_available', lambda: True)
    monkeypatch.setattr(
        store_ownership_xbox, '_xbox_title_history',
        lambda tokens: ([('1234ABCD', 'Halo Infinite'), ('5678EFGH', None)], {'oauth': {'refresh_token': 'y'}, 'xuid': '2533274'}),
    )
    result = sync_xbox_owned_games(user.id)
    assert result == {'synced': 2, 'matched': 0, 'store': 'xbox'}
    account = db_session.execute(select(StoreAccount).filter_by(user_id=user.id, store='xbox')).scalars().one()
    from oneirodex.utils.store_credentials import read_store_credential
    assert account.external_account_id == '2533274' and '"refresh_token": "y"' in read_store_credential(account)
    assert account.credential is None and account.credential_ciphertext.startswith('odsc:v1:')
    rows = db_session.execute(select(UserOwnedTitle).filter_by(user_id=user.id, store='xbox')).scalars().all()
    assert {r.external_app_id for r in rows} == {'1234ABCD', '5678EFGH'}

    monkeypatch.setattr(store_ownership_psn, 'client_available', lambda: True)
    monkeypatch.setattr(store_ownership_psn, '_psn_titles', lambda npsso: ([('NPWR20188_00', 'Astro Bot')], 'cephyrix'))
    connect_psn_account(user.id, npsso='npsso-secret')
    result = sync_psn_owned_games(user.id)
    assert result['synced'] == 1 and result['store'] == 'psn'
    psn = db_session.execute(select(StoreAccount).filter_by(user_id=user.id, store='psn')).scalars().one()
    assert psn.external_account_id == 'cephyrix'

    # A rejected token fails closed with one sentence, never a stack trace
    def boom(npsso):
        raise RuntimeError('401 Unauthorized from npsso exchange')
    monkeypatch.setattr(store_ownership_psn, '_psn_titles', boom)
    with pytest.raises(ValueError) as exc:
        sync_psn_owned_games(user.id)
    assert 'rejected' in str(exc.value) and 'CSV' in str(exc.value)


def test_psn_npsso_accepts_what_sonys_cookie_page_shows(db_session, user, monkeypatch):
    from oneirodex.utils import store_ownership_psn
    from oneirodex.utils.store_credentials import read_store_credential
    from oneirodex.utils.store_ownership import connect_psn_account, sync_psn_owned_games

    token = 'Ab1' * 21 + 'Z'
    norm = store_ownership_psn.normalize_npsso
    for pasted in (
        token, f'  "{token}"  ', f'{{"npsso":"{token}"}}', f'{{ "npsso" : "{token}" }}\n',
        f'{{"npsso":"{token}"', f'npsso={token}; Path=/', {'npsso': token},
    ):
        assert norm(pasted) == token
    assert norm(None) == '' and norm('{}') == '' and norm('{"error":"x"}') == ''

    monkeypatch.setenv('ENABLE_UNOFFICIAL_STORE_SYNC', 'psn')
    _ensure_global_settings(db_session, enable_store_ownership_sync=True)
    account = connect_psn_account(user.id, npsso=f'{{"npsso":"{token}"}}')
    assert json.loads(read_store_credential(account)) == {'npsso': token}

    seen = []
    monkeypatch.setattr(store_ownership_psn, 'client_available', lambda: True)
    monkeypatch.setattr(store_ownership_psn, '_psn_titles', lambda npsso: (seen.append(npsso) or [], None))
    sync_psn_owned_games(user.id)
    assert seen == [token]

    # psnawp's own error for an expired token reads as a rejected sign-in.
    class PSNAWPAuthenticationError(Exception):
        pass

    def expired(npsso):
        raise PSNAWPAuthenticationError('Your npsso code has expired or is incorrect.')
    monkeypatch.setattr(store_ownership_psn, '_psn_titles', expired)
    with pytest.raises(ValueError) as exc:
        sync_psn_owned_games(user.id)
    assert 'rejected' in str(exc.value) and 'ssocookie' in str(exc.value)

    monkeypatch.setenv('PSN_NPSSO', f'{{"npsso":"{token}"}}')
    assert store_ownership_psn.get_psn_api_token() == token


def test_psn_client_ships_in_the_image_lock():
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    assert '\npsnawp==' in (root / 'requirements.lock').read_text(encoding='utf-8')
    assert '\npsnawp==' in (root / 'requirements.txt').read_text(encoding='utf-8')


def test_unofficial_store_routes(client, app, db_session, user, monkeypatch):
    monkeypatch.delenv('ENABLE_UNOFFICIAL_STORE_SYNC', raising=False)
    _ensure_global_settings(db_session, enable_store_ownership_sync=True)
    with client.session_transaction() as sess:
        sess['_user_id'] = str(user.get_id())
        sess['_fresh'] = True
    with app.test_request_context():
        login_user(user)

    resp = client.post('/api/ownership/xbox', json={'note': 'my box', 'credential': {'oauth': {'refresh_token': 'x'}}})
    assert resp.status_code == 201, resp.get_json()
    assert resp.get_json()['account']['store'] == 'xbox'
    assert client.post('/api/ownership/psn', json={'npsso': 'n', 'download': True}).status_code == 422
    resp = client.post('/api/ownership/xbox/sync', json={})
    assert resp.status_code == 403 and 'opt-in' in resp.get_json()['error']
    resp = client.post('/api/ownership/psn/csv', json={'csv': 'title_id,name\nNPWR1,Game\n'})
    assert resp.status_code == 200 and resp.get_json()['imported'] >= 1
    assert client.delete('/api/ownership/xbox').status_code == 200


def test_preview_steam_csv_explains_each_row_and_writes_nothing(db_session, lib, user):
    from oneirodex.utils.store_ownership import preview_store_csv

    _ensure_global_settings(db_session, enable_store_ownership_sync=True)
    linked_id, orphan_id, kept_id, relink_id = (_unique_steam_app_id() for _ in range(4))
    game = Game(uuid=str(uuid4()), name='Preview Linked', library_uuid=lib.uuid,
                steam_app_id=linked_id)
    relink_game = Game(uuid=str(uuid4()), name='Preview Relink', library_uuid=lib.uuid,
                       steam_app_id=relink_id)
    db_session.add_all([game, relink_game])
    db_session.add_all([
        UserOwnedTitle(user_id=user.id, store='steam', external_app_id=str(kept_id),
                       name='Kept', match_reviewed=True),
        UserOwnedTitle(user_id=user.id, store='steam', external_app_id=str(relink_id),
                       name='Was unlinked'),
    ])
    db_session.commit()
    before = db_session.execute(
        select(UserOwnedTitle).filter_by(user_id=user.id)
    ).scalars().all()

    csv_text = f'appid,name\n{linked_id},A\n{orphan_id},B\n{kept_id},C\n{relink_id},D\nabc,E\n{linked_id},A again\n'
    result = preview_store_csv(user.id, 'steam', csv_text)
    actions = {row['external_app_id']: row for row in result['rows'] if row['action'] != 'skip'}
    assert actions[str(linked_id)]['action'] == 'link'
    assert actions[str(linked_id)]['game_name'] == 'Preview Linked'
    assert actions[str(orphan_id)]['action'] == 'review'
    assert actions[str(kept_id)]['action'] == 'keep'
    assert 'reviewed' in actions[str(kept_id)]['reason']
    assert actions[str(relink_id)]['action'] == 'relink'
    skips = [row for row in result['rows'] if row['action'] == 'skip']
    assert {row['reason'] for row in skips} == {
        'Not a Steam App ID (numbers only)', 'Listed twice in this file',
    }
    assert result['counts'] == {'link': 1, 'review': 1, 'keep': 1, 'relink': 1, 'skip': 2,
                                'over_limit': 0}
    assert result['will_fail'] is False

    after = db_session.execute(
        select(UserOwnedTitle).filter_by(user_id=user.id)
    ).scalars().all()
    assert len(after) == len(before)
