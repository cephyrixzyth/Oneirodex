"""Server helpers read the running config the same way with and without an app."""

from types import SimpleNamespace

import pytest

from oneirodex.runtime_native.runtime_context import runtime_config_scope


def test_oidc_flags_follow_the_running_config(monkeypatch):
    from oneirodex.utils import oidc

    monkeypatch.delenv('OIDC_LOCK_ROLES', raising=False)
    monkeypatch.delenv('OIDC_TRUST_PROVIDER_EMAIL', raising=False)
    assert oidc._config_flag(None, 'OIDC_LOCK_ROLES', True) is True
    assert oidc._config_flag(None, 'OIDC_TRUST_PROVIDER_EMAIL', False) is False
    monkeypatch.setenv('OIDC_LOCK_ROLES', 'false')
    assert oidc._config_flag(None, 'OIDC_LOCK_ROLES', True) is False
    with runtime_config_scope({'OIDC_TRUST_PROVIDER_EMAIL': True}):
        assert oidc._email_verified({'email_verified': False}) is True
    with runtime_config_scope({'OIDC_TRUST_PROVIDER_EMAIL': False}):
        assert oidc._email_verified({'email_verified': False}) is False


def test_malware_settings_follow_the_running_config(monkeypatch):
    from oneirodex.utils import malware_scan

    monkeypatch.delenv('MALWARE_SCAN_BLOCK_ON_HIT', raising=False)
    with runtime_config_scope({'MALWARE_SCAN_BLOCK_ON_HIT': False, 'CLAMAV_HOST': 'scanner', 'CLAMAV_PORT': 3311}):
        assert malware_scan.block_on_hit() is False
        assert malware_scan.clamav_settings() == {'host': 'scanner', 'port': 3311, 'socket': ''}
    assert malware_scan.block_on_hit(config={'MALWARE_SCAN_BLOCK_ON_HIT': True}) is True


def test_patch_catalog_reads_the_running_config(tmp_path, monkeypatch):
    from oneirodex.utils.patch_catalog.local_yaml import LocalYamlPatchCatalogProvider

    catalog = tmp_path / 'patches.yaml'
    catalog.write_text('patches: []\n', encoding='utf-8')
    monkeypatch.delenv('PATCH_CATALOG_PATH', raising=False)
    provider = LocalYamlPatchCatalogProvider()
    with runtime_config_scope({'ENABLE_PATCH_CATALOG': True, 'PATCH_CATALOG_PATH': str(catalog)}):
        assert provider.is_enabled() is True
        assert provider._catalog_path() == str(catalog)
    with runtime_config_scope({'ENABLE_PATCH_CATALOG': False, 'PATCH_CATALOG_PATH': str(catalog)}):
        assert provider.is_enabled() is False


def test_folder_helpers_refuse_paths_outside_the_library(tmp_path):
    from oneirodex.utils.helpers import fs

    library = tmp_path / 'library'
    outside = tmp_path / 'outside'
    for folder in (library / 'Game', outside / 'Game'):
        folder.mkdir(parents=True)
        (folder / 'readme.nfo').write_text('notes', encoding='utf-8')
        (folder / 'game.bin').write_bytes(b'x' * 10)
    config = {'DATA_FOLDER_GAMES': str(library), 'LIBRARY_ROOTS': []}
    with runtime_config_scope(config):
        assert fs.read_first_nfo_content(str(library / 'Game')) == 'notes'
        assert fs.read_first_nfo_content(str(outside / 'Game')) is None
        assert fs.get_folder_size_in_bytes(str(outside / 'Game')) == 0
        assert fs.get_folder_size_in_bytes(str(library / 'Game')) > 0


def test_static_urls_use_the_configured_mount():
    from oneirodex.utils.static_urls import static_asset_url

    with runtime_config_scope({'APPLICATION_ROOT': '/games', 'STATIC_URL_PATH': '/static'}):
        assert static_asset_url('js/app one.js') == '/games/static/js/app%20one.js'


def test_promote_leaves_the_job_queued_without_an_application(monkeypatch):
    from oneirodex.utils import scan_queue

    monkeypatch.setattr(scan_queue, 'is_scan_busy', lambda: False)

    def no_application(app):
        raise RuntimeError('no application')

    monkeypatch.setattr(scan_queue, '_application_or_current', no_application)
    session = SimpleNamespace(execute=lambda *_a, **_k: pytest.fail('claimed a job with no worker to run it'))
    monkeypatch.setattr(scan_queue, 'db', SimpleNamespace(session=session))

    assert scan_queue.promote_next_queued_scan() is None
