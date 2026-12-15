import time
import random
import threading
import requests

from oneirodex.utils.http_safe import BlockedOutboundUrl, safe_get
from oneirodex.utils.security import validate_user_outbound_http_url

_last_request_at = {}
_lock = threading.Lock()
_MIN_INTERVAL_SEC = {
    'steam': 1.0,
    'rawg': 1.0,
    'gog': 1.0,
    'epic': 1.0,
    'itch': 1.0,
    'giantbomb': 1.0,
    # MobyGames non-commercial: max ~1 req/sec (720/hr).
    'mobygames': 1.0,
    # TheGamesDB free tier is monthly-quota limited — keep polite spacing.
    'thegamesdb': 1.0,
    # ProtonDB summaries are a static CDN file per app, but be polite.
    'protondb': 1.0,
    # Wikidata Query Service is shared public infrastructure — be gentle.
    'wikidata': 2.0,
    # VNDB Kana API asks for at most a few requests per second.
    'vndb': 1.0,
    # CheapShark public deals API — keep polite spacing.
    'cheapshark': 1.0,
    'isthereanydeal': 1.0,
    # Meta Quest store product pages (public HTML, one page per lookup).
    'meta_store': 1.5,
    # Brave Search API (Meta store search fallback): free plans allow 1 req/sec.
    'brave_search': 1.1,
}


def _reserve_slot(host_key):
    """Book this host's next request time, then wait for it outside the lock.

    The lock only guards the bookkeeping. Sleeping while holding it made every
    host wait behind the slowest one: a 1.5 s Meta store gap also stalled IGDB
    and Steam lookups in parallel scans.
    """
    min_interval = _MIN_INTERVAL_SEC.get(host_key, 0.5)
    with _lock:
        now = time.monotonic()
        slot = max(now, _last_request_at.get(host_key, 0.0) + min_interval)
        _last_request_at[host_key] = slot
    wait = slot - now
    if wait > 0:
        time.sleep(wait)


def throttle(host_key):
    """Wait out the per-host minimum interval (for callers that are not GETs)."""
    _reserve_slot(host_key)


def request_with_backoff(url, *, host_key, params=None, timeout=5, max_retries=3, headers=None):
    """GET with per-host min interval and exponential backoff on 429/5xx/timeout."""
    last_exc = None

    for attempt in range(max_retries):
        _reserve_slot(host_key)

        try:
            # Every host_key here is a public metadata/store provider, so the
            # never-LAN validator is the right one — and it now applies to
            # redirect hops too, not just the URL we were handed.
            resp = safe_get(
                url,
                validator=validate_user_outbound_http_url,
                params=params,
                timeout=timeout,
                headers=headers,
            )
        except BlockedOutboundUrl as exc:
            # A blocked hop is a policy decision, not a transient failure —
            # retrying only repeats it.
            print(f"http_retry blocked for {host_key}: {exc.reason}")
            return None
        except requests.RequestException as exc:
            last_exc = exc
            time.sleep((2 ** attempt) + random.uniform(0, 0.25))
            continue

        if resp.status_code == 200:
            return resp
        if resp.status_code == 429 or resp.status_code >= 500:
            time.sleep((2 ** attempt) + random.uniform(0, 0.25))
            continue
        return None

    if last_exc:
        # Request exceptions often include the fully prepared URL. Some public
        # metadata providers accept API keys in query parameters, so logging
        # the exception here can persist those credentials in container logs.
        print(
            f"http_retry exhausted for {host_key}: "
            f"{type(last_exc).__name__}"
        )
    return None
