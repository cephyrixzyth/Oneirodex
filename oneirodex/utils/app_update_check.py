"""Is a newer Oneirodex release out? Asked of GitHub at most once a day.

Shown to administrators only, on the dashboard. The request carries nothing
about the household: it is an anonymous read of the public "latest release"
of the project. ``ONEIRODEX_UPDATE_CHECK=false`` turns it off.
"""
from __future__ import annotations

import logging
import os
import re
from datetime import datetime, timedelta, timezone

logger = logging.getLogger(__name__)

REPO = 'cephyrixzyth/oneirodex'
LATEST_URL = f'https://api.github.com/repos/{REPO}/releases/latest'
CHECK_EVERY = timedelta(hours=24)
RETRY_AFTER = timedelta(hours=1)
_KEY = 'app_update'


def enabled() -> bool:
    raw = (os.getenv('ONEIRODEX_UPDATE_CHECK') or '').strip().lower()
    return raw not in ('0', 'false', 'no', 'off')


def parse_version(value) -> tuple[int, ...] | None:
    match = re.match(r'^v?(\d+)\.(\d+)\.(\d+)', str(value or '').strip())
    return tuple(int(part) for part in match.groups()) if match else None


def is_newer(latest, current) -> bool:
    a, b = parse_version(latest), parse_version(current)
    return bool(a and b and a > b)


def _fetch_latest() -> dict | None:
    """``{'tag', 'url', 'published_at'}`` or None on any failure."""
    from oneirodex.utils.http_safe import safe_request
    from oneirodex.utils.security import validate_user_outbound_http_url

    try:
        resp = safe_request('GET', LATEST_URL, validator=validate_user_outbound_http_url, timeout=6,
                            headers={'Accept': 'application/vnd.github+json'})
    except Exception as exc:  # noqa: BLE001 - offline servers are normal
        logger.info('Update check skipped: %s', type(exc).__name__)
        return None
    if getattr(resp, 'status_code', 0) != 200:
        return None
    try:
        data = resp.json() or {}
    except ValueError:
        return None
    tag = str(data.get('tag_name') or '').strip()
    if not parse_version(tag):
        return None
    url = str(data.get('html_url') or '')
    # Only ever link to this project's own release page.
    if not url.lower().startswith(f'https://github.com/{REPO}/'):
        url = f'https://github.com/{REPO}/releases/latest'
    return {'tag': tag, 'url': url, 'published_at': data.get('published_at')}


def _parse_time(value) -> datetime | None:
    try:
        stamp = datetime.fromisoformat(str(value))
    except (TypeError, ValueError):
        return None
    return stamp if stamp.tzinfo else stamp.replace(tzinfo=timezone.utc)


def status(*, now: datetime | None = None, fetch=None) -> dict:
    """What the dashboard shows. Refreshes the cached answer when it is stale."""
    from oneirodex.runtime_info import app_version

    current = app_version
    base = {'enabled': enabled(), 'current': current, 'latest': None, 'newer': False,
            'url': None, 'checked_at': None,
            'update_command': 'docker compose pull && docker compose up -d'}
    if not base['enabled']:
        return base
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.global_settings import global_settings_row

    now = now or datetime.now(timezone.utc)
    row = global_settings_row()
    cached = dict((row.settings or {}).get(_KEY) or {}) if row is not None else {}
    checked = _parse_time(cached.get('checked_at'))
    wait = CHECK_EVERY if cached.get('tag') else RETRY_AFTER
    if row is not None and (checked is None or now - checked >= wait):
        found = (fetch or _fetch_latest)()
        cached = {**cached, 'checked_at': now.isoformat()}
        if found:
            cached.update(found)
        data = dict(row.settings or {})
        data[_KEY] = cached
        row.settings = data
        db.session.commit()
    latest = cached.get('tag')
    return {**base, 'latest': latest, 'newer': is_newer(latest, current),
            'url': cached.get('url'), 'checked_at': cached.get('checked_at'),
            'published_at': cached.get('published_at')}
