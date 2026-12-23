"""Playmatch: a keyless community index from ROM checksums to catalogue ids.

Playmatch (https://github.com/RetroRealm/playmatch) answers a file's CRC / MD5
/ SHA-1 with the ids other catalogues use for that dump: IGDB first of all.
It carries no titles of its own, so it is useful in two places:

* a scan whose IGDB title search missed asks it for the IGDB id, and takes the
  title from the IGDB entry that id names (:func:`playmatch_identify_hit`);
* the pass that moves games added without IGDB onto IGDB uses the id instead
  of a title search (``match_audit._igdb_payload_from_checksums``).

Rules, the same as the other hash source:

* **Checksums only.** Playmatch can also answer on a file name and size; that
  is a guess, not an identity, and is treated as a miss.
* **Every failure is a miss.** Disabled, offline, rate-limited, an unknown
  answer shape: ``None``.
* **Off under pytest** unless a test sets ``PLAYMATCH_IN_TESTS=1``.
* **Opt in.** The request carries the checksums, the file's name and its
  size to a community service, so it is off until ``ENABLE_PLAYMATCH=true``.
  ``PLAYMATCH_API_URL`` points at a self-hosted instance.
"""

from __future__ import annotations

import logging
import os
import sys
import threading
import time
from typing import Any
from urllib.parse import urlparse

logger = logging.getLogger(__name__)

SOURCE_ID = 'playmatch'
DEFAULT_API_URL = 'https://playmatch.retrorealm.dev/api/v2'
IDENTIFY_PATH = '/identify/ids'
TIMEOUT_SECONDS = 10
# The public instance allows a few requests a second for each address.
MIN_SECONDS_BETWEEN_REQUESTS = 0.3
# Answers that name the exact dump. ``FileNameAndSize`` is not one of them.
CHECKSUM_MATCH_TYPES = {'SHA256': 'sha256', 'SHA1': 'sha1', 'MD5': 'md5', 'CRC': 'crc'}
# Playmatch provider names to the keys this module returns.
PROVIDER_KEYS = {
    'IGDB': 'igdb_id',
    'MOBYGAMES': 'mobygames_id',
    'SCREENSCRAPER': 'screenscraper_id',
    'LAUNCHBOX': 'launchbox_id',
}

_pace_lock = threading.Lock()
_last_request_at = 0.0


def _env(name: str) -> str:
    return (os.environ.get(name) or '').strip()


def api_url() -> str:
    return (_env('PLAYMATCH_API_URL') or DEFAULT_API_URL).rstrip('/')


def service_host() -> str:
    try:
        return urlparse(api_url()).hostname or api_url()
    except ValueError:
        return api_url()


def _testing() -> bool:
    if 'pytest' in sys.modules or 'PYTEST_CURRENT_TEST' in os.environ:
        return True
    from oneirodex.utils.runtime_config import get_runtime_config

    return bool((get_runtime_config() or {}).get('TESTING'))


def is_enabled() -> bool:
    """Off unless ``ENABLE_PLAYMATCH=true``; off under pytest."""
    if _env('ENABLE_PLAYMATCH').lower() not in ('1', 'true', 'yes', 'on'):
        return False
    if _testing() and _env('PLAYMATCH_IN_TESTS').lower() not in ('1', 'true', 'yes'):
        return False
    return bool(api_url())


def _pace() -> None:
    """Keep requests from this process under the service's rate limit."""
    global _last_request_at
    with _pace_lock:
        wait = _last_request_at + MIN_SECONDS_BETWEEN_REQUESTS - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        _last_request_at = time.monotonic()


def parse_ids(body: Any) -> dict | None:
    """Reduce an answer to ``{match_method, igdb_id, ...}``; None unless a checksum matched."""
    if not isinstance(body, dict):
        return None
    method = CHECKSUM_MATCH_TYPES.get(str(body.get('gameMatchType') or '').strip().upper())
    if method is None:
        return None
    found: dict[str, Any] = {}
    rows = body.get('externalMetadata')
    for row in rows if isinstance(rows, list) else ():
        if not isinstance(row, dict):
            continue
        key = PROVIDER_KEYS.get(str(row.get('providerName') or '').strip().upper())
        if key is None or key in found:
            continue
        try:
            value = int(row.get('providerId'))
        except (TypeError, ValueError):
            continue
        if value > 0:
            found[key] = value
    if not found:
        return None
    found['match_method'] = method
    return found


def lookup_ids(hashes: dict | None, *, file_name: str | None = None, size: int | None = None) -> dict | None:
    """Catalogue ids for a file's checksums, or None on any miss or failure."""
    if not hashes or not is_enabled():
        return None
    params: dict[str, str] = {}
    for key in ('md5', 'sha1', 'crc'):
        value = (hashes.get(key) or '').strip().lower()
        if value:
            params[key] = value
    if not params:
        return None
    # The service requires both; an unknown size still matches on MD5 and SHA-1.
    params['fileName'] = file_name or 'rom'
    params['fileSize'] = str(int(size or 0))

    from oneirodex.utils.http_safe import safe_request
    from oneirodex.utils.security import validate_user_outbound_http_url

    _pace()
    try:
        response = safe_request(
            'GET',
            api_url() + IDENTIFY_PATH,
            params=params,
            validator=validate_user_outbound_http_url,
            timeout=TIMEOUT_SECONDS,
            headers={'Accept': 'application/json', 'User-Agent': 'Oneirodex'},
        )
    except Exception as exc:  # noqa: BLE001 -- blocked URL, DNS, timeout: a miss
        logger.info('Playmatch lookup failed: %s', type(exc).__name__)
        return None
    if response.status_code != 200:
        if response.status_code != 404:
            logger.info('Playmatch answered HTTP %s', response.status_code)
        return None
    try:
        return parse_ids(response.json())
    except ValueError:
        return None


def playmatch_identify_hit(
    hashes: dict | None,
    *,
    file_name: str | None = None,
    size: int | None = None,
) -> dict | None:
    """The DAT-hit shape ``try_dat_hash_identify`` consumes, or None.

    Playmatch gives an IGDB id, IGDB gives the title. Without IGDB there is no
    title to give the game, so that is a miss (and no request is made).
    """
    if not hashes or not is_enabled():
        return None
    from oneirodex.utils.match_audit import igdb_is_configured

    if not igdb_is_configured():
        return None
    found = lookup_ids(hashes, file_name=file_name, size=size)
    igdb_id = (found or {}).get('igdb_id')
    if not igdb_id:
        return None
    try:
        from oneirodex.utils.services.scan_identify import fetch_game_by_igdb_id

        payload = fetch_game_by_igdb_id(igdb_id)
    except Exception:  # noqa: BLE001 -- IGDB down: nothing to name the game with
        logger.info('IGDB entry %s named by Playmatch not fetched', igdb_id, exc_info=True)
        return None
    game = payload[0] if isinstance(payload, list) and payload and isinstance(payload[0], dict) else None
    name = (game or {}).get('name')
    if not isinstance(name, str) or not name.strip():
        return None
    return {
        'name': name.strip(),
        'match_method': found['match_method'],
        'source': SOURCE_ID,
        'set_name': service_host(),
        'igdb_id': igdb_id,
    }
