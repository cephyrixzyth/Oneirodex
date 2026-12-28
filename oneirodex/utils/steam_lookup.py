"""Steam Store helpers for App ID → title / type resolution."""

from __future__ import annotations

import logging
import time

import requests

from oneirodex.utils.http_safe import safe_request
from oneirodex.utils.security import validate_user_outbound_http_url

logger = logging.getLogger(__name__)

#: Steam's store API rate-limits (HTTP 429) and sometimes answers 403 to a bare
#: client; both used to read as "this app has no data" and the game stayed blank.
_STEAM_HEADERS = {'User-Agent': 'Oneirodex/1.0 (+https://github.com/cephyrixzyth/oneirodex)'}
_RETRY_STATUSES = frozenset({429, 500, 502, 503, 504})


def _get_with_retry(url: str, *, timeout: float, attempts: int = 3, max_wait: float = 5.0):
    """GET with a short backoff on rate limits / transient errors."""
    resp = None
    for attempt in range(attempts):
        resp = safe_request(
            'GET', url, validator=validate_user_outbound_http_url,
            timeout=timeout, headers=_STEAM_HEADERS,
        )
        if resp.status_code not in _RETRY_STATUSES or attempt == attempts - 1:
            return resp
        try:
            wait = min(float(resp.headers.get('Retry-After', '')), max_wait)
        except (TypeError, ValueError):
            wait = 1.5 * (attempt + 1)
        time.sleep(wait)
    return resp


def fetch_steam_app_details(app_id: int, *, timeout: float = 10.0, fast: bool = False) -> dict | None:
    """
    Resolve a Steam App ID to store details (name, type, …).
    Returns None on any failure (network, missing app, unexpected payload).

    ``fast`` is for bulk/background callers: one attempt, a short timeout, no
    backoff sleep, so a rate-limited Steam cannot stall a worker per game.
    """
    if not app_id or not isinstance(app_id, int) or app_id <= 0:
        return None

    url = f'https://store.steampowered.com/api/appdetails?appids={app_id}&l=english'
    try:
        resp = _get_with_retry(url, timeout=min(timeout, 5.0) if fast else timeout, attempts=1 if fast else 3)
        if resp.status_code != 200:
            logger.warning('Steam appdetails for %s answered HTTP %s', app_id, resp.status_code)
            return None
        payload = resp.json()
        entry = payload.get(str(app_id)) or {}
        if not entry.get('success'):
            logger.info('Steam appdetails for %s: no data (success=false; delisted or region-locked?)', app_id)
            return None
        data = entry.get('data') or {}
        name = data.get('name')
        if not isinstance(name, str) or not name.strip():
            return None
        steam_type = data.get('type')
        # Carry the full content payload, not just identity: Stage D used to keep
        # only name/type/image/description, so a Steam-identified game landed with
        # no genres, developer, publisher or release date — none of the boxes filled.
        genres = [
            g.get('description', '').strip()
            for g in (data.get('genres') or [])
            if isinstance(g, dict) and (g.get('description') or '').strip()
        ]
        categories = [
            c.get('description', '').strip()
            for c in (data.get('categories') or [])
            if isinstance(c, dict) and (c.get('description') or '').strip()
        ]
        developers = [d for d in (data.get('developers') or []) if isinstance(d, str) and d.strip()]
        publishers = [p for p in (data.get('publishers') or []) if isinstance(p, str) and p.strip()]
        release = data.get('release_date') or {}
        return {
            'steam_app_id': app_id,
            'name': name.strip(),
            'steam_type': (steam_type.strip().lower() if isinstance(steam_type, str) else None),
            'header_image': data.get('header_image'),
            'short_description': data.get('short_description'),
            'genres': genres,
            'categories': categories,
            'developers': developers,
            'publishers': publishers,
            'release_date': (release.get('date') if isinstance(release, dict) else None),
            'coming_soon': bool(release.get('coming_soon')) if isinstance(release, dict) else False,
            'metacritic': ((data.get('metacritic') or {}).get('score')
                           if isinstance(data.get('metacritic'), dict) else None),
            'pc_requirements': data.get('pc_requirements'),
            'mac_requirements': data.get('mac_requirements'),
            'linux_requirements': data.get('linux_requirements'),
            'supported_languages': data.get('supported_languages'),
            'required_age': data.get('required_age'),
            'content_descriptors': data.get('content_descriptors'),
            'platforms': data.get('platforms'),
        }
    except (requests.RequestException, ValueError, TypeError, AttributeError) as exc:
        logger.warning('Steam appdetails for %s failed: %s', app_id, type(exc).__name__)
        return None


def fetch_steam_title_by_app_id(app_id: int, *, timeout: float = 5.0) -> str | None:
    """
    Resolve a Steam App ID to its store title.
    Returns None on any failure (network, missing app, unexpected payload).
    """
    details = fetch_steam_app_details(app_id, timeout=timeout)
    return details.get('name') if details else None


_STEAM_ASSET_BASE = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps'


def steam_cover_for_app(app_id, fallback: str | None = None, *, timeout: float = 6.0) -> str | None:
    """The best cover Steam has for ``app_id``: the 600×900 (2:3) library capsule
    when the app has one, else its full-size header, else ``fallback``.

    Store search only returns the 231×87 capsule, which no 2:3 tile can show.
    The tall capsule is an optional upload, so it is checked before use; the
    header always exists for a live app. Tests never reach Steam from here.
    """
    import os

    try:
        app = int(app_id)
    except (TypeError, ValueError):
        return fallback
    if app <= 0:
        return fallback
    header = f'{_STEAM_ASSET_BASE}/{app}/header.jpg'
    if os.environ.get('PYTEST_CURRENT_TEST'):
        return fallback or header
    portrait = f'{_STEAM_ASSET_BASE}/{app}/library_600x900.jpg'
    try:
        with requests.Session() as session:
            response = safe_request(
                'HEAD', portrait, validator=validate_user_outbound_http_url,
                session=session, timeout=timeout,
            )
        content_type = (response.headers.get('content-type') or '').lower()
        if response.status_code == 200 and content_type.startswith('image/'):
            return portrait
    except requests.RequestException:
        logger.info('Steam portrait check failed for app %s', app)
    except Exception:  # noqa: BLE001 — a cover check must never fail identify
        logger.info('Steam portrait check refused for app %s', app, exc_info=True)
    return header


# --- Batched 2:3 portrait lookup -------------------------------------------
#
# Steam moved store art under hashed folders for newer apps, so the old
# ``/steam/apps/<id>/library_600x900.jpg`` guess 404s for many current titles
# even though they do have a tall capsule. The store-browse API returns the
# real path, for many apps in one call. Discover's free-games and deals rows
# used the guess, fell back to the wide header, and letterboxed it: the
# "not 2x3" tiles.

_STORE_BROWSE_URL = 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/'
_STORE_ITEM_ASSETS = 'https://shared.cloudflare.steamstatic.com/store_item_assets/'
_PORTRAIT_TTL_SEC = 30 * 24 * 3600
_PORTRAIT_BATCH = 50
#: appid → (portrait url or None when Steam has none, monotonic time cached)
_portrait_cache: dict[str, tuple[str | None, float]] = {}


def clear_portrait_cache() -> None:
    """Test helper: drop memoized portrait lookups."""
    _portrait_cache.clear()


def _portrait_from_assets(assets) -> str | None:
    if not isinstance(assets, dict):
        return None
    fmt = str(assets.get('asset_url_format') or '').strip()
    name = str(assets.get('library_capsule_2x') or assets.get('library_capsule') or '').strip()
    if not fmt or not name or '${FILENAME}' not in fmt:
        return None
    path = fmt.replace('${FILENAME}', name).lstrip('/')
    if path.startswith(('http://', 'https://')) or '..' in path:
        return None
    return _STORE_ITEM_ASSETS + path


def _fetch_portrait_batch(appids: list[str], *, timeout: float) -> dict[str, str | None] | None:
    """One store-browse call. ``None`` means the call failed (cache nothing)."""
    import json
    import os

    if os.environ.get('PYTEST_CURRENT_TEST'):
        return None  # tests never reach Steam; they patch this function

    payload = {
        'ids': [{'appid': int(a)} for a in appids],
        'context': {'language': 'english', 'country_code': 'US'},
        'data_request': {'include_assets': True},
    }
    try:
        resp = safe_request(
            'GET', _STORE_BROWSE_URL, validator=validate_user_outbound_http_url,
            params={'input_json': json.dumps(payload, separators=(',', ':'))},
            timeout=timeout, headers=_STEAM_HEADERS,
        )
        if resp.status_code != 200:
            return None
        items = ((resp.json() or {}).get('response') or {}).get('store_items') or []
    except (requests.RequestException, ValueError, TypeError, AttributeError):
        logger.info('Steam portrait batch failed for %d apps', len(appids))
        return None
    except Exception:  # noqa: BLE001 — art lookup must never fail a feed
        logger.info('Steam portrait batch refused', exc_info=True)
        return None
    found: dict[str, str | None] = {a: None for a in appids}
    for item in items if isinstance(items, list) else []:
        if not isinstance(item, dict):
            continue
        appid = str(item.get('appid') or item.get('id') or '')
        if appid in found:
            found[appid] = _portrait_from_assets(item.get('assets'))
    return found


def steam_portraits_for_apps(appids, *, timeout: float = 8.0) -> dict[str, str | None]:
    """The real 2:3 library capsule URL per Steam app id.

    Value is the URL, or ``None`` when Steam answered and the app has no tall
    capsule (callers then look elsewhere, e.g. IGDB). Apps missing from the
    result are ones we could not ask about (network failure): callers keep
    whatever they had. Memoized for a month per app, misses included.
    """
    wanted = [str(a).strip() for a in appids or []]
    wanted = list(dict.fromkeys(a for a in wanted if a.isdigit() and int(a) > 0))
    out: dict[str, str | None] = {}
    now = time.monotonic()
    missing = []
    for appid in wanted:
        hit = _portrait_cache.get(appid)
        if hit and now - hit[1] < _PORTRAIT_TTL_SEC:
            out[appid] = hit[0]
        else:
            missing.append(appid)
    if not missing:
        return out
    for start in range(0, len(missing), _PORTRAIT_BATCH):
        batch = missing[start:start + _PORTRAIT_BATCH]
        found = _fetch_portrait_batch(batch, timeout=timeout)
        if found is None:
            continue
        stamp = time.monotonic()
        for appid, url in found.items():
            _portrait_cache[appid] = (url, stamp)
            out[appid] = url
    return out
