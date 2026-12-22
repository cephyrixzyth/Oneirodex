"""Settings helpers read the active runtime config, with config.py's defaults
when no request or worker scope is bound (no web framework needed)."""
from __future__ import annotations

from types import SimpleNamespace

from oneirodex.runtime_native.runtime_context import runtime_config_scope


def test_pcdos_browser_flag_follows_runtime_config_and_defaults_on(monkeypatch):
    from oneirodex.platform import pcdos_browser_enabled

    monkeypatch.delenv('ENABLE_PCDOS_BROWSER', raising=False)
    assert pcdos_browser_enabled() is True
    monkeypatch.setenv('ENABLE_PCDOS_BROWSER', 'false')
    assert pcdos_browser_enabled() is False
    with runtime_config_scope({'ENABLE_PCDOS_BROWSER': True}):
        assert pcdos_browser_enabled() is True
    with runtime_config_scope({'ENABLE_PCDOS_BROWSER': False}):
        assert pcdos_browser_enabled() is False


def test_login_rate_limit_reads_runtime_config():
    from oneirodex.utils import login_rate_limit

    with runtime_config_scope({
        'LOGIN_RATE_LIMIT_ATTEMPTS': 3,
        'LOGIN_RATE_LIMIT_WINDOW_SECONDS': 60,
        'ENABLE_LOGIN_RATE_LIMIT': False,
    }):
        assert login_rate_limit._defaults() == (3, 60.0)
        assert login_rate_limit.rate_limit_enabled() is False


def test_companion_switches_read_runtime_config():
    from oneirodex.utils import client_commands

    with runtime_config_scope({'ENABLE_ROM_PATCH_APPLY': False, 'ENABLE_MOD_TRACKING': False}):
        assert client_commands.rom_patch_apply_enabled() is False
        assert client_commands.mod_tracking_enabled() is False
    with runtime_config_scope({'ENABLE_ROM_PATCH_APPLY': True, 'ENABLE_MOD_TRACKING': True,
                               'UPLOAD_FOLDER': '/data/library'}):
        assert client_commands.rom_patch_apply_enabled() is True
        assert client_commands._library_root() == '/data/library'


def test_igdb_endpoint_and_test_mode_read_runtime_config():
    from oneirodex.utils import hash_identify, licensed_catalog

    with runtime_config_scope({'IGDB_API_ENDPOINT': 'https://igdb.example/v4/games', 'TESTING': True}):
        assert licensed_catalog._igdb_endpoint() == 'https://igdb.example/v4/games'
        assert hash_identify._testing() is True
    with runtime_config_scope({'TESTING': False}):
        assert hash_identify._testing() is False


def test_lighting_and_mod_settings_resolve_without_a_scope():
    from oneirodex.utils import ambient_lighting, game_mods

    values = ambient_lighting._config_values()
    assert 'ENABLE_AMBIENT_LIGHTING' in values
    assert game_mods._setting('NOT_A_REAL_SETTING', 'fallback') == 'fallback'


def test_local_metadata_path_check_uses_runtime_config():
    from oneirodex.utils import local_metadata

    assert isinstance(local_metadata._current_app_or_none(), (SimpleNamespace, type(None)))
    with runtime_config_scope({'DATA_FOLDER_GAMES': '/games'}):
        app = local_metadata._current_app_or_none()
        assert app.config['DATA_FOLDER_GAMES'] == '/games'


def test_digest_links_use_the_site_url(monkeypatch):
    from oneirodex.utils import email_digest, public_origin

    monkeypatch.setattr(public_origin, 'configured_site_url', lambda: 'https://games.example')
    assert email_digest._absolute_link('/notifications') == 'https://games.example/notifications'
    assert email_digest._absolute_link('https://other.example/x') == 'https://other.example/x'
