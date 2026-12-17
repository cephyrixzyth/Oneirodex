# File: /oneirodex/igdb_api.py
# This file contains functions for interacting with the IGDB API extracted from routes.py

import logging
import requests
import time
import threading
from contextlib import contextmanager
from oneirodex.utils.global_settings import global_settings_row

from oneirodex.utils.http_safe import safe_request_limited
from oneirodex.utils.security import validate_outbound_http_url

MAX_IGDB_RESPONSE_BYTES = 16 * 1024 * 1024
MAX_TWITCH_TOKEN_RESPONSE_BYTES = 64 * 1024


logger = logging.getLogger(__name__)

def _validate_igdb_url(url):
    """Keep the configurable endpoint on Twitch's documented IGDB API host."""
    return validate_outbound_http_url(url, allowed_hostnames={'api.igdb.com'})


def _validate_twitch_url(url):
    return validate_outbound_http_url(url, allowed_hostnames={'id.twitch.tv'})


# A slow or briefly unreachable IGDB answer is retried before a scan gives up on
# the folder: one 20 s read timeout used to cost the match until the next scan.
IGDB_REQUEST_ATTEMPTS = 3
_IGDB_RETRY_DELAYS = (2.0, 5.0)


def _post_igdb_with_retry(endpoint_url, headers, query_params, *, sleep=time.sleep):
    for attempt in range(IGDB_REQUEST_ATTEMPTS):
        _igdb_pacer.wait(background=is_igdb_background())
        try:
            with requests.Session() as session:
                response = safe_request_limited(
                    'POST', endpoint_url, validator=_validate_igdb_url,
                    max_response_bytes=MAX_IGDB_RESPONSE_BYTES, session=session,
                    headers=headers, data=query_params, timeout=20,
                )
        except (requests.Timeout, requests.ConnectionError):
            if attempt + 1 >= IGDB_REQUEST_ATTEMPTS:
                raise
            sleep(_IGDB_RETRY_DELAYS[min(attempt, len(_IGDB_RETRY_DELAYS) - 1)])
            continue
        if response.status_code == 429 and attempt + 1 < IGDB_REQUEST_ATTEMPTS:
            sleep(_IGDB_RETRY_DELAYS[min(attempt, len(_IGDB_RETRY_DELAYS) - 1)])
            continue
        return response
    return response


# IGDB allows 4 requests a second per client ID, shared by everything this
# server does. A scan used to spend all four, so a person searching IGDB from
# Manual identify or a Fix match dialog during a scan hit 429s, waited through
# the retries and then saw "IGDB search failed". Every call now goes through
# one process-wide pacer, and background work (scans) may use only three of
# the four slots: the fourth is always left for someone at the screen.
IGDB_REQUESTS_PER_SECOND = 4
IGDB_BACKGROUND_REQUESTS_PER_SECOND = 3

_background = threading.local()


@contextmanager
def igdb_background():
    """Mark IGDB calls made on this thread as background work (scans)."""
    previous = getattr(_background, 'active', False)
    _background.active = True
    try:
        yield
    finally:
        _background.active = previous


def is_igdb_background():
    return bool(getattr(_background, 'active', False))


class IGDBPacer:
    """A sliding one-second window over every IGDB request in the process."""

    def __init__(self, per_second=IGDB_REQUESTS_PER_SECOND,
                 background_per_second=IGDB_BACKGROUND_REQUESTS_PER_SECOND,
                 *, clock=time.monotonic, sleep=time.sleep):
        self.per_second = per_second
        self.background_per_second = min(background_per_second, per_second)
        self._clock = clock
        self._sleep = sleep
        self._lock = threading.Lock()
        self._sent = []

    def wait(self, *, background=False):
        limit = self.background_per_second if background else self.per_second
        while True:
            with self._lock:
                now = self._clock()
                self._sent = [stamp for stamp in self._sent if now - stamp < 1.0]
                if len(self._sent) < limit:
                    self._sent.append(now)
                    return
                # The window drops below the limit once this entry ages out.
                delay = self._sent[len(self._sent) - limit] + 1.0 - now
            self._sleep(max(delay, 0.01))


_igdb_pacer = IGDBPacer()


def make_igdb_api_request(endpoint_url, query_params):
    # Get IGDB settings from database
    settings = global_settings_row()
    from oneirodex.utils.secret_store import read_global_secret
    secret = read_global_secret(settings, 'igdb_client_secret') if settings else None
    client_id = (settings.igdb_client_id or '').strip() if settings else ''
    secret = (secret or '').strip()
    if not settings or not client_id or not secret:
        return {"error": "IGDB settings not configured in database"}

    access_token = get_access_token(client_id, secret)

    if not access_token:
        return {"error": last_token_error(client_id, secret) or "Failed to retrieve access token"}

    headers = {
        'Client-ID': client_id,
        'Authorization': f"Bearer {access_token}"
    }

    try:
        response = _post_igdb_with_retry(endpoint_url, headers, query_params)
        if response.status_code in (401, 403):
            # A token minted for another app, or one Twitch revoked after the
            # secret was regenerated: drop it so the next call asks again.
            forget_access_tokens(client_id)
            return {"error": IGDB_AUTH_REJECTED}
        response.raise_for_status()
        return response.json()

    except requests.RequestException as e:
        return {"error": f"make_igdb_api_request API Request failed: {e}"}

    except ValueError:
        return {"error": "make_igdb_api_request Invalid JSON in response"}

    except Exception as e:
        return {"error": f"make_igdb_api_request An unexpected error occurred: {e}"}


TWITCH_BAD_SECRET = (
    'Twitch rejected the client secret. Copy the newest secret from the Twitch '
    'Developer Console (each "New Secret" replaces the old one), paste it and save.'
)
TWITCH_BAD_CLIENT = (
    'Twitch does not recognise this client ID. Copy it again from the Twitch '
    'Developer Console.'
)
TWITCH_UNREACHABLE = (
    'Could not get a sign-in token from Twitch. Check the server\'s internet '
    'access and try again.'
)
IGDB_AUTH_REJECTED = (
    'IGDB refused the sign-in. Make sure the client ID and secret come from the '
    'same Twitch application.'
)


def credential_error_text(error):
    """Turn an IGDB request error into one sentence an admin can act on."""
    text = str(error or '').strip()
    if text in {TWITCH_BAD_SECRET, TWITCH_BAD_CLIENT, TWITCH_UNREACHABLE, IGDB_AUTH_REJECTED}:
        return text
    if 'not configured' in text:
        return 'Save a client ID and secret first.'
    return 'IGDB did not answer as expected. Try again in a minute.'


# Twitch client-credentials tokens last ~60m; cache with a safety margin.
_token_lock = threading.Lock()
_token_cache: dict[tuple[str, str], tuple[str, float]] = {}
# Why the last token request for a client ID/secret pair failed, so the admin
# connection test can say "wrong secret" instead of "invalid response".
_token_errors: dict[tuple[str, str], str] = {}
_TOKEN_REFRESH_SKEW_SEC = 60


def _token_key(client_id, client_secret):
    return (str(client_id or '').strip(), str(client_secret or '').strip())


def last_token_error(client_id, client_secret):
    with _token_lock:
        return _token_errors.get(_token_key(client_id, client_secret))


def clear_access_token_cache():
    """Test helper — drop cached Twitch tokens."""
    with _token_lock:
        _token_cache.clear()
        _token_errors.clear()


def forget_access_tokens(client_id=None):
    """Drop cached tokens for one client ID (or all), e.g. after new credentials are saved."""
    with _token_lock:
        if client_id is None:
            _token_cache.clear()
            _token_errors.clear()
            return
        wanted = str(client_id).strip()
        for store in (_token_cache, _token_errors):
            for key in [key for key in store if key[0] == wanted]:
                store.pop(key, None)


def _twitch_error_text(response):
    try:
        body = response.json()
    except ValueError:
        body = None
    message = str(body.get('message') or '').lower() if isinstance(body, dict) else ''
    if 'secret' in message:
        return TWITCH_BAD_SECRET
    if 'client' in message or response.status_code == 404:
        return TWITCH_BAD_CLIENT
    if response.status_code in (400, 401, 403):
        return TWITCH_BAD_SECRET
    return TWITCH_UNREACHABLE


def fetch_access_token(client_id, client_secret):
    """Return ``(token, None)`` or ``(None, reason)`` for Twitch client credentials."""
    key = _token_key(client_id, client_secret)
    client_id, client_secret = key
    now = time.time()
    with _token_lock:
        cached = _token_cache.get(key)
        if cached and cached[1] > now + _TOKEN_REFRESH_SKEW_SEC:
            return cached[0], None

    url = "https://id.twitch.tv/oauth2/token"
    params = {
        'client_id': client_id,
        'client_secret': client_secret,
        'grant_type': 'client_credentials'
    }
    try:
        with requests.Session() as session:
            response = safe_request_limited(
                'POST', url, validator=_validate_twitch_url,
                max_response_bytes=MAX_TWITCH_TOKEN_RESPONSE_BYTES, session=session,
                data=params, timeout=15,
            )
    except requests.RequestException:
        # Keep transport exception text out of the request-level traceback log.
        logger.warning('Failed to obtain access token')
        return _remember_failure(key, TWITCH_UNREACHABLE)
    if response.status_code == 200:
        try:
            payload = response.json()
        except ValueError:
            payload = {}
        token = payload.get('access_token') if isinstance(payload, dict) else None
        if not token:
            print("Failed to obtain access token")
            return _remember_failure(key, TWITCH_UNREACHABLE)
        expires_in = int(payload.get('expires_in') or 3600)
        with _token_lock:
            _token_cache[key] = (token, now + max(120, expires_in))
            _token_errors.pop(key, None)
        return token, None
    print("Failed to obtain access token")
    return _remember_failure(key, _twitch_error_text(response))


def _remember_failure(key, reason):
    with _token_lock:
        _token_errors[key] = reason
    return None, reason


def get_access_token(client_id, client_secret):
    token, _reason = fetch_access_token(client_id, client_secret)
    return token


def get_cover_thumbnail_url(igdb_id):
    """
    Takes an IGDB ID number and returns the URL to the cover thumbnail.

    Parameters:
    igdb_id (int): The IGDB ID of the game.

    Returns:
    str: The URL of the cover thumbnail, or None if not found.
    """
    cover_query = f'fields url; where game={igdb_id};'
    response = make_igdb_api_request('https://api.igdb.com/v4/covers', cover_query)

    if response and 'error' not in response and len(response) > 0:
        cover_url = response[0].get('url')
        if cover_url:

            return 'https:' + cover_url
        else:
            print(f"No cover URL found for IGDB ID {igdb_id}.")
    else:
        print(f"Failed to retrieve cover for IGDB ID {igdb_id}. Response: {response}")

    return None
    


class IGDBRateLimiter:
    """
    Rate limiter for IGDB API scanning operations.
    Ensures compliance with IGDB rate limits: 4 requests/second, max 8 concurrent requests.
    """
    def __init__(self, max_requests_per_second=4, max_concurrent_requests=8):
        self.max_requests_per_second = max_requests_per_second
        self.max_concurrent_requests = max_concurrent_requests
        self.request_times = []
        self.concurrent_requests = 0
        self.lock = threading.Lock()
        
    def acquire(self):
        """Acquire permission to make an IGDB API request.

        Sleeps outside the lock so release() from other threads can proceed
        (sleeping while holding the lock deadlocks when concurrent slots are full).
        """
        while True:
            rate_sleep = None
            with self.lock:
                if self.concurrent_requests >= self.max_concurrent_requests:
                    rate_sleep = 0.05
                else:
                    current_time = time.time()
                    self.request_times = [
                        req_time for req_time in self.request_times
                        if current_time - req_time < 1.0
                    ]
                    if len(self.request_times) >= self.max_requests_per_second:
                        rate_sleep = max(0.0, 1.0 - (current_time - self.request_times[0]))
                    else:
                        self.request_times.append(current_time)
                        self.concurrent_requests += 1
                        return

            if rate_sleep is not None and rate_sleep > 0:
                time.sleep(rate_sleep)

            # After waiting out a rate window, grant a slot (same as pre-fix behavior).
            if rate_sleep is not None and rate_sleep != 0.05:
                with self.lock:
                    if self.concurrent_requests >= self.max_concurrent_requests:
                        continue
                    current_time = time.time()
                    self.request_times = [
                        req_time for req_time in self.request_times
                        if current_time - req_time < 1.0
                    ]
                    self.request_times.append(current_time)
                    self.concurrent_requests += 1
                    return
            
    def release(self):
        """Release a concurrent request slot."""
        with self.lock:
            self.concurrent_requests = max(0, self.concurrent_requests - 1)

