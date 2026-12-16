"""In-process login / auth endpoint rate limiting (Wave polish).

No Redis required — suitable for single-container Unraid/Compose installs.
Keys are IP (+ optional username); password-reset requests also use an HMAC-keyed
recipient bucket. Failed attempts lock the key; success clears it.
"""

from __future__ import annotations

import hashlib
import hmac
import math
import os
import threading
import time
from collections import deque
from typing import Deque

_lock = threading.Lock()
_hits: dict[str, Deque[float]] = {}
_MAX_KEYS = 50_000
_last_capacity_sweep = float('-inf')


def _defaults() -> tuple[int, float]:
    max_attempts = 10
    window = 300.0
    try:
        from flask import current_app, has_app_context

        if has_app_context():
            max_attempts = int(current_app.config.get('LOGIN_RATE_LIMIT_ATTEMPTS') or max_attempts)
            window = float(current_app.config.get('LOGIN_RATE_LIMIT_WINDOW_SECONDS') or window)
        else:
            max_attempts = int(os.getenv('LOGIN_RATE_LIMIT_ATTEMPTS', str(max_attempts)) or max_attempts)
            window = float(os.getenv('LOGIN_RATE_LIMIT_WINDOW_SECONDS', str(window)) or window)
    except (ValueError, TypeError, Exception):
        try:
            max_attempts = int(os.getenv('LOGIN_RATE_LIMIT_ATTEMPTS', '10') or '10')
            window = float(os.getenv('LOGIN_RATE_LIMIT_WINDOW_SECONDS', '300') or '300')
        except ValueError:
            max_attempts, window = 10, 300.0
    return max(1, min(max_attempts, 100)), max(30.0, min(window, 3600.0))


def rate_limit_enabled() -> bool:
    try:
        from flask import current_app, has_app_context

        if has_app_context():
            return bool(current_app.config.get('ENABLE_LOGIN_RATE_LIMIT', True))
    except Exception:
        pass
    return os.getenv('ENABLE_LOGIN_RATE_LIMIT', 'true').lower() in (
        '1', 'true', 'yes', 'on',
    )


_PROXY_WARNED = False


def _warn_if_behind_an_untrusted_proxy(request) -> None:
    """Say once, in the log, when requests carry X-Forwarded-For but
    proxy identity is not configured: visitors may share the proxy's address,
    so one person's failed logins can lock everyone out of the per-address limit."""
    global _PROXY_WARNED
    if _PROXY_WARNED or not request.headers.get('X-Forwarded-For'):
        return
    try:
        from flask import current_app

        if (
            int(current_app.config.get('TRUSTED_PROXIES') or 0) > 0
            and current_app.config.get('TRUSTED_PROXY_CIDRS')
        ):
            return
        current_app.logger.warning(
            'Requests carry X-Forwarded-For but trusted proxy identity is not fully configured: the login '
            'rate limit sees the proxy as the client, so one visitor can lock '
            'everyone out. Set TRUSTED_PROXIES and TRUSTED_PROXY_CIDRS.'
        )
    except Exception:  # noqa: BLE001 — a warning must never break login
        return
    _PROXY_WARNED = True


def _prune(bucket: Deque[float], now: float, window: float) -> None:
    while bucket and (now - bucket[0]) > window:
        bucket.popleft()


def is_rate_limited(key: str, *, now: float | None = None, scale: int = 1) -> bool:
    """``scale`` multiplies the attempt limit (address-wide guards use a larger one)."""
    if not rate_limit_enabled():
        return False
    max_attempts, window = _defaults()
    max_attempts *= max(1, scale)
    stamp = time.monotonic() if now is None else now
    with _lock:
        bucket = _hits.get(key)
        if bucket is None:
            return False
        _prune(bucket, stamp, window)
        if not bucket:
            _hits.pop(key, None)
            return False
        return len(bucket) >= max_attempts


def _make_room_for_key(now: float, window: float) -> None:
    """Prune expired keys periodically, then evict oldest insertions at cap."""
    global _last_capacity_sweep
    if len(_hits) >= _MAX_KEYS and now - _last_capacity_sweep >= window:
        for key, bucket in list(_hits.items()):
            _prune(bucket, now, window)
            if not bucket:
                _hits.pop(key, None)
        _last_capacity_sweep = now
    while len(_hits) >= _MAX_KEYS:
        _hits.pop(next(iter(_hits)))


def record_failure(key: str, *, now: float | None = None, scale: int = 1) -> int:
    """Record a failed attempt; returns current count in window."""
    if not rate_limit_enabled():
        return 0
    max_attempts, window = _defaults()
    max_attempts *= max(1, scale)
    stamp = time.monotonic() if now is None else now
    with _lock:
        bucket = _hits.get(key)
        if bucket is not None:
            _prune(bucket, stamp, window)
            if not bucket:
                _hits.pop(key, None)
                bucket = None
        if bucket is None:
            _make_room_for_key(stamp, window)
            bucket = deque()
            _hits[key] = bucket
        bucket.append(stamp)
        # Cap memory
        while len(bucket) > max_attempts + 5:
            bucket.popleft()
        return len(bucket)


def retry_after_seconds(key: str, *, now: float | None = None, scale: int = 1) -> int:
    """Seconds until ``key`` may try again; 0 when it is not limited."""
    if not rate_limit_enabled():
        return 0
    max_attempts, window = _defaults()
    max_attempts *= max(1, scale)
    stamp = time.monotonic() if now is None else now
    with _lock:
        bucket = _hits.get(key)
        if not bucket:
            return 0
        _prune(bucket, stamp, window)
        if len(bucket) < max_attempts:
            return 0
        # Unlocks once enough of the oldest failures age out of the window
        # to leave fewer than max_attempts behind.
        unlock_at = bucket[len(bucket) - max_attempts] + window
    return max(1, math.ceil(unlock_at - stamp))


def attempts_left(key: str, *, now: float | None = None) -> int | None:
    """Failed tries ``key`` has before it is paused; None when limiting is off."""
    if not rate_limit_enabled():
        return None
    max_attempts, window = _defaults()
    stamp = time.monotonic() if now is None else now
    with _lock:
        bucket = _hits.get(key)
        if bucket is not None:
            _prune(bucket, stamp, window)
        used = len(bucket) if bucket else 0
    return max(0, max_attempts - used)


def lockout_seconds() -> int:
    """How long a full pause lasts, for messages shown before it starts."""
    return int(_defaults()[1])


def describe_wait(seconds: float) -> str:
    """Human wording for a wait: "45 seconds", "1 minute", "5 minutes"."""
    seconds = max(1, int(math.ceil(seconds)))
    if seconds < 60:
        return f'{seconds} second{"s" if seconds != 1 else ""}'
    minutes = math.ceil(seconds / 60)
    return f'{minutes} minute{"s" if minutes != 1 else ""}'


def clear_failures(key: str) -> None:
    with _lock:
        _hits.pop(key, None)


def reset_for_tests() -> None:
    global _last_capacity_sweep
    with _lock:
        _hits.clear()
        _last_capacity_sweep = float('-inf')


# An address may fail this many times the per-account limit before every
# sign-in from it pauses: a guard against guessing across many accounts that
# a household behind one proxy address does not normally reach.
ADDRESS_GUARD_SCALE = 5


def account_rate_key(username: str | None) -> str:
    """Failed sign-ins for one account, from any address."""
    user_part = (username or '').strip().casefold()[:64] or '-'
    return f'login-account:{user_part}'


def login_rate_key(ip: str, username: str | None = None) -> str:
    user_part = (username or '').strip().casefold()[:64] or '-'
    return f'login:{ip}:{user_part}'


def auth_endpoint_key(endpoint: str, ip: str) -> str:
    return f'{endpoint}:{ip}'


def password_reset_email_key(email: str, secret_key: str) -> str:
    """Build a non-reversible, cross-IP bucket for password-reset recipients."""
    normalized = (email or '').strip().lower().encode('utf-8')
    secret = str(secret_key or '').encode('utf-8')
    digest = hmac.new(secret, normalized, hashlib.sha256).hexdigest()
    return f'pwd_reset_email:{digest}'
