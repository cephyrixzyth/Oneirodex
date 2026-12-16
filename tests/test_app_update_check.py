"""Admin "new version" notice: cached daily, silent when off or offline."""
from datetime import datetime, timedelta, timezone

from oneirodex.utils import app_update_check


def test_version_compare():
    assert app_update_check.is_newer('v1.8.0', '1.7.6')
    assert app_update_check.is_newer('1.7.10', '1.7.9')
    assert not app_update_check.is_newer('v1.7.6', '1.7.6')
    assert not app_update_check.is_newer('nightly', '1.7.6')


def test_status_checks_once_a_day_and_reports_newer(db_session, monkeypatch):
    from oneirodex.utils.global_settings import global_settings_row_or_create

    monkeypatch.delenv('ONEIRODEX_UPDATE_CHECK', raising=False)
    monkeypatch.setattr('oneirodex.runtime_info.app_version', '1.7.6')
    row = global_settings_row_or_create()
    row.settings = {}
    db_session.commit()
    calls = []

    def fetch():
        calls.append(1)
        return {'tag': 'v9.9.9', 'url': 'https://github.com/cephyrixzyth/oneirodex/releases/tag/v9.9.9',
                'published_at': None}

    now = datetime(2026, 12, 16, tzinfo=timezone.utc)
    first = app_update_check.status(now=now, fetch=fetch)
    again = app_update_check.status(now=now + timedelta(hours=2), fetch=fetch)
    later = app_update_check.status(now=now + timedelta(hours=25), fetch=fetch)

    assert first['newer'] is True and first['latest'] == 'v9.9.9'
    assert again['latest'] == 'v9.9.9'
    assert len(calls) == 2  # first, then after a day
    assert later['current'] == '1.7.6'


def test_turned_off_never_fetches(monkeypatch):
    monkeypatch.setenv('ONEIRODEX_UPDATE_CHECK', 'false')

    def boom():
        raise AssertionError('should not fetch')

    result = app_update_check.status(fetch=boom)
    assert result['enabled'] is False and result['newer'] is False
