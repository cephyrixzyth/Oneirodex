"""What a wished-for game costs on Steam now, and whether it has a demo.

Looked up when the member presses the button, one wish at a time. Only the
game's name goes out, as it does when the library is matched with Steam.
"""
from __future__ import annotations

import os
import re
import threading
import time

from oneirodex.models import GameRequest
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.title_grouping import normalize_title

SEARCH = 'https://store.steampowered.com/api/storesearch/'
DETAILS = 'https://store.steampowered.com/api/appdetails'
APP = 'https://store.steampowered.com/app/'
KEEP = 6 * 3600

_kept: dict[tuple[str, str], tuple[float, dict]] = {}
_lock = threading.Lock()


def _country() -> str:
    for name in ('SUBSCRIPTION_MARKET', 'ITAD_COUNTRY'):
        value = str(os.getenv(name, '')).strip().upper()
        if re.fullmatch(r'[A-Z]{2}', value):
            return value
    return 'US'


def _get(url: str, params: dict):
    from oneirodex.utils.http_safe import safe_get
    from oneirodex.utils.security import validate_user_outbound_http_url

    response = safe_get(url, validator=validate_user_outbound_http_url, params=params, timeout=10,
                        headers={'User-Agent': 'Oneirodex/1.0'})
    response.raise_for_status()
    return response.json()


def _money(cents) -> str | None:
    return f'{cents / 100:.2f}' if isinstance(cents, int) and cents >= 0 else None


def look_up(title: str, country: str, *, get=_get) -> dict:
    nothing = {'found': False, 'price': None, 'before': None, 'currency': None, 'free': False, 'url': None,
               'demo_url': None}
    wanted = normalize_title(title)
    items = (get(SEARCH, {'term': title[:120], 'cc': country, 'l': 'english'}) or {}).get('items') or []
    app = next((item for item in items if isinstance(item, dict) and isinstance(item.get('id'), int)
                and wanted and normalize_title(str(item.get('name') or '')) == wanted), None)
    if app is None:
        return nothing
    about = ((get(DETAILS, {'appids': app['id'], 'cc': country, 'filters': 'basic,price_overview,demos'}) or {})
             .get(str(app['id'])) or {}).get('data') or {}
    price = about.get('price_overview') or app.get('price') or {}
    now, before = price.get('final'), price.get('initial')
    demo = next((row.get('appid') for row in about.get('demos') or [] if str(row.get('appid') or '').isdigit()), None)
    return {
        'found': True, 'price': _money(now), 'before': _money(before) if before != now else None,
        'currency': str(price.get('currency') or '')[:3] or None, 'free': about.get('is_free') is True,
        'url': f'{APP}{app["id"]}/', 'demo_url': f'{APP}{demo}/' if demo else None,
    }


def of_wish(user, request_id: int, *, get=_get) -> dict:
    row = db.session.get(GameRequest, request_id)
    if row is None or row.user_id != user.id:
        raise LookupError('Wish not found')
    title, country = row.title, _country()
    key, now = (normalize_title(title), country), time.monotonic()
    with _lock:
        until, answer = _kept.get(key, (0, None))
    if answer is None or until < now:
        # The connection goes back to the pool while the shop answers.
        db.session.commit()
        try:
            answer = look_up(title, country, get=get)
        except Exception:  # noqa: BLE001 - the shop being down is not an error here
            raise ValueError('Steam did not answer. Try again in a few minutes.') from None
        with _lock:
            if len(_kept) > 2000:
                _kept.clear()
            _kept[key] = (now + KEEP, answer)
    return answer
