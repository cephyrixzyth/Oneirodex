"""The signed-in member's theme for the current request.

Request auth records it here, so server-side art that follows the member's
theme (stock avatars, per-game placeholder covers) does not depend on a
Flask-Login proxy the served app no longer has.
"""
from __future__ import annotations

import re
from contextvars import ContextVar
from typing import Mapping, Optional

_REQUEST_THEME: ContextVar[Optional[str]] = ContextVar('oneirodex_request_theme', default=None)


# Set by the page when this device picks its theme by daylight or season:
# ``<user id>.<theme slug>``. It names a theme and nothing else.
THEME_NOW_COOKIE = 'od_theme_now'
_THEME_NOW = re.compile(r'(\d{1,18})\.([A-Za-z0-9][A-Za-z0-9_-]{0,63})')


def _device_theme(user, cookies: Optional[Mapping[str, str]]) -> Optional[str]:
    """The theme this device shows now, when it is this member's and installed."""
    match = _THEME_NOW.fullmatch(str((cookies or {}).get(THEME_NOW_COOKIE) or ''))
    if match is None or match.group(1) != str(getattr(user, 'id', None)):
        return None
    from pathlib import Path

    from oneirodex.utils.library_paths import library_dir
    from oneirodex.utils.preset_themes import canonical_theme_slug

    slug = canonical_theme_slug(match.group(2))
    return slug if (Path(library_dir()) / 'themes' / slug).is_dir() else None


def theme_for_user(user) -> str:
    """The theme to draw for *user*: this device's pick, else the saved one."""
    from oneirodex.utils.preset_themes import canonical_theme_slug

    device = getattr(user, '_od_device_theme', None)
    if isinstance(device, str):
        return device
    return canonical_theme_slug(getattr(getattr(user, 'preferences', None), 'theme', None))


def set_request_theme_from_user(user, cookies: Optional[Mapping[str, str]] = None) -> None:
    theme = None
    try:
        device = _device_theme(user, cookies) if user is not None else None
        if user is not None:
            # On the member too: page shells render outside this context.
            user._od_device_theme = device
        if device:
            _REQUEST_THEME.set(device)
            return
    except Exception:  # noqa: BLE001 — fall back to the saved theme
        pass
    try:
        prefs = getattr(user, 'preferences', None) if user is not None else None
        raw = getattr(prefs, 'theme', None) if prefs is not None else None
        if raw:
            from oneirodex.utils.preset_themes import canonical_theme_slug

            theme = canonical_theme_slug(raw)
    except Exception:  # noqa: BLE001 — a missing preference row is just "default"
        theme = None
    _REQUEST_THEME.set(theme)


def request_theme() -> Optional[str]:
    """The current request's member theme slug, or None outside a signed-in request."""
    return _REQUEST_THEME.get()
