"""Linux and Steam Deck compatibility for a Steam title (INSP-11).

Two public, keyless answers for one Steam App ID:

* **ProtonDB** community summary: a tier (platinum … borked), how many reports
  it rests on, and the confidence ProtonDB gives it.
* **Steam Deck** compatibility from Valve's own store review: verified,
  playable, unsupported or unknown.

Rules:

* **Reports, not a promise.** The payload always carries where the answer came
  from and, for ProtonDB, the report count, so the chip reads "Gold on ProtonDB
  (120 reports)" rather than "works".
* **Cached per app on the library volume.** A fresh answer is kept for
  :data:`CACHE_TTL_SECONDS`; a miss is kept for :data:`MISS_TTL_SECONDS` so a
  title ProtonDB does not know is not re-asked on every page view. A failed
  fetch serves the last cached answer, if any.
* **Never from the test suite**, like the other keyless sources; tests patch
  :func:`_fetch_json`.
* **Read-only.** Nothing here writes to a game row.
"""

from __future__ import annotations

import json
import logging
import os
import re
import tempfile
import time
from typing import Any

from oneirodex.utils.library_paths import library_dir

logger = logging.getLogger(__name__)

PROTONDB_SUMMARY_URL = 'https://www.protondb.com/api/v1/reports/summaries/{app_id}.json'
PROTONDB_PAGE_URL = 'https://www.protondb.com/app/{app_id}'
DECK_REPORT_URL = 'https://store.steampowered.com/saleaction/ajaxgetdeckappcompatibilityreport'
STEAM_PAGE_URL = 'https://store.steampowered.com/app/{app_id}'

PROTON_TIERS = ('platinum', 'gold', 'silver', 'bronze', 'borked', 'pending', 'native')
DECK_CATEGORIES = {0: 'unknown', 1: 'unsupported', 2: 'playable', 3: 'verified'}
CACHE_TTL_SECONDS = 3 * 24 * 3600
MISS_TTL_SECONDS = 24 * 3600
_APP_ID = re.compile(r'^\d{1,10}$')


def is_enabled() -> bool:
    raw = (os.environ.get('ENABLE_LINUX_COMPAT') or '').strip().lower()
    return raw not in ('0', 'false', 'no', 'off')


def _live_allowed() -> bool:
    return is_enabled() and not os.environ.get('PYTEST_CURRENT_TEST')


def normalize_app_id(value: Any) -> str | None:
    text = str(value or '').strip()
    return text if _APP_ID.fullmatch(text) else None


def cache_dir() -> str:
    explicit = (os.environ.get('LINUX_COMPAT_CACHE_DIR') or '').strip()
    return explicit or os.path.join(library_dir(), 'linux_compat')


def _cache_file(app_id: str) -> str:
    return os.path.join(cache_dir(), f'{app_id}.json')


def _read_cache(app_id: str) -> dict | None:
    try:
        with open(_cache_file(app_id), encoding='utf-8') as handle:
            data = json.load(handle)
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _write_cache(app_id: str, data: dict) -> None:
    folder = cache_dir()
    try:
        os.makedirs(folder, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=folder, prefix=f'.{app_id}.', suffix='.tmp')
        with os.fdopen(fd, 'w', encoding='utf-8') as handle:
            json.dump(data, handle)
        os.replace(tmp, _cache_file(app_id))
    except OSError as exc:
        logger.warning('linux_compat: could not cache %s: %s', app_id, exc)


def _fetch_json(url: str, *, params: dict | None = None, host_key: str) -> Any:
    """GET ``url`` as JSON; ``None`` for a 404 or any failure."""
    from oneirodex.utils.http_retry import request_with_backoff

    resp = request_with_backoff(
        url,
        host_key=host_key,
        params=params,
        timeout=8,
        max_retries=2,
        headers={'User-Agent': 'Oneirodex/1.0 (self-hosted game library)'},
    )
    if resp is None or getattr(resp, 'status_code', 200) != 200 or not resp.content:
        return None
    try:
        return resp.json()
    except ValueError:
        return None


def parse_protondb(app_id: str, payload: Any) -> dict | None:
    if not isinstance(payload, dict):
        return None
    tier = str(payload.get('tier') or '').strip().lower()
    if tier not in PROTON_TIERS:
        return None
    out: dict[str, Any] = {
        'tier': tier,
        'url': PROTONDB_PAGE_URL.format(app_id=app_id),
    }
    try:
        total = int(payload.get('total') or 0)
    except (TypeError, ValueError):
        total = 0
    out['reports'] = max(total, 0)
    confidence = str(payload.get('confidence') or '').strip().lower()
    if confidence in ('strong', 'good', 'moderate', 'weak', 'inadequate'):
        out['confidence'] = confidence
    trending = str(payload.get('trendingTier') or '').strip().lower()
    if trending in PROTON_TIERS and trending != tier:
        out['trending'] = trending
    return out


def parse_deck(app_id: str, payload: Any) -> dict | None:
    if not isinstance(payload, dict):
        return None
    results = payload.get('results')
    if not isinstance(results, dict):
        return None
    try:
        category = int(results.get('resolved_category'))
    except (TypeError, ValueError):
        return None
    status = DECK_CATEGORIES.get(category)
    if status is None or status == 'unknown':
        return None
    return {'status': status, 'url': STEAM_PAGE_URL.format(app_id=app_id)}


def _fetch(app_id: str) -> dict:
    proton = parse_protondb(
        app_id,
        _fetch_json(PROTONDB_SUMMARY_URL.format(app_id=app_id), host_key='protondb'),
    )
    deck = parse_deck(
        app_id,
        _fetch_json(
            DECK_REPORT_URL,
            params={'nAppID': app_id, 'l': 'english'},
            host_key='steam',
        ),
    )
    return {'app_id': app_id, 'protondb': proton, 'deck': deck, 'checked_at': int(time.time())}


def _fresh(entry: dict, now: float) -> bool:
    try:
        checked = float(entry.get('checked_at') or 0)
    except (TypeError, ValueError):
        return False
    has_answer = bool(entry.get('protondb') or entry.get('deck'))
    ttl = CACHE_TTL_SECONDS if has_answer else MISS_TTL_SECONDS
    return now - checked < ttl


def lookup(app_id: Any, *, allow_fetch: bool = True, now: float | None = None) -> dict | None:
    """The cached-or-fetched compatibility answer for a Steam App ID.

    Returns ``None`` when there is nothing to say (no app id, nothing cached and
    fetching is not allowed, or neither source knows the title).
    """
    key = normalize_app_id(app_id)
    if not key:
        return None
    now = time.time() if now is None else now
    cached = _read_cache(key)
    entry = cached
    if (cached is None or not _fresh(cached, now)) and allow_fetch and _live_allowed():
        try:
            fetched = _fetch(key)
        except Exception as exc:  # noqa: BLE001
            logger.warning('linux_compat: lookup failed for %s: %s', key, exc)
            fetched = None
        if fetched is not None:
            if fetched.get('protondb') or fetched.get('deck') or cached is None:
                entry = fetched
                _write_cache(key, fetched)
            else:
                # Both sources came back empty this time; keep the last real
                # answer but stamp it so we do not re-ask on every view.
                entry = {**cached, 'checked_at': fetched['checked_at']}
                _write_cache(key, entry)
    if not entry or not (entry.get('protondb') or entry.get('deck')):
        return None
    return {
        'app_id': key,
        'protondb': entry.get('protondb'),
        'deck': entry.get('deck'),
        'checked_at': entry.get('checked_at'),
    }


def linux_compat_for_game(game, *, allow_fetch: bool = True) -> dict | None:
    """Compatibility for a Game row; PC titles with a Steam App ID only."""
    app_id = normalize_app_id(getattr(game, 'steam_app_id', None))
    if not app_id:
        return None
    return lookup(app_id, allow_fetch=allow_fetch)
