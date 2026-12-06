from __future__ import annotations

from types import SimpleNamespace

import pytest

from oneirodex.runtime_native.admin_server_settings import AdminServerSettingsData
from oneirodex.utils import global_settings
from oneirodex.utils.server_settings import (
    FIELD_MAPPINGS,
    public_server_settings,
    rail_logo_url,
    validate_server_settings,
)


def test_native_server_settings_projects_safe_values_without_route_import(monkeypatch):
    record = SimpleNamespace(
        settings={'showHelpButton': False, 'siteUrl': 'https://user:secret@example.test'},
        last_updated=None,
        **{field: None for field in FIELD_MAPPINGS.values()},
    )
    record.site_url = 'https://user:secret@example.test'
    monkeypatch.setattr(global_settings, 'global_settings_row', lambda: record)

    state = AdminServerSettingsData().state()

    assert state['settings']['showHelpButton'] is False
    assert state['settings']['siteUrl'] == 'https://example.test'
    assert len(state['settings']) == 29
    assert state['settings']['railLogoUrl'] == '/discover'
    assert state['bounds']['turboDownloadThreads']['max'] == 20


@pytest.mark.parametrize('destination', ['/library?sort=name#results', 'https://games.example.test/'])
def test_logo_destination_round_trips_through_validation_and_public_projection(destination):
    updates = validate_server_settings({'railLogoUrl': f' {destination} '})
    assert public_server_settings(None, current=updates)['railLogoUrl'] == destination


@pytest.mark.parametrize('destination', [
    'javascript:alert(1)', '//example.test', '/\\example.test', 'https://:pass@example.test',
    'http:example.test', 'https://example.test:99999', '/bad path', None,
])
def test_logo_destination_rejects_unsafe_urls_and_falls_back_for_invalid_saved_values(destination):
    with pytest.raises(ValueError):
        validate_server_settings({'railLogoUrl': destination})
    assert rail_logo_url({'railLogoUrl': destination}) == '/discover'
