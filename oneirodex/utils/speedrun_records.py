"""The world records for a game, read from speedrun.com when somebody asks.

Off unless ``ENABLE_SPEEDRUN_RECORDS`` is true: the game's name goes to that
site. Answers are kept for a day. Its data is CC BY-NC 4.0, so every record is
shown with a link to its run.
"""
from __future__ import annotations

import os
import re
import threading
import time

from oneirodex.utils.title_grouping import normalize_title

API = 'https://www.speedrun.com/api/v1'
SITE = 'https://www.speedrun.com/'
KEEP = 24 * 3600
KEEP_FAILED = 600
MAX_RECORDS = 12
_HEADERS = {'User-Agent': 'Oneirodex/1.0', 'Accept': 'application/json'}

_kept: dict[str, tuple[float, dict]] = {}
_lock = threading.Lock()


def enabled() -> bool:
    return str(os.getenv('ENABLE_SPEEDRUN_RECORDS', '')).strip().lower() in ('1', 'true', 'yes', 'on')


def _get(path: str, params: dict):
    from oneirodex.utils.http_safe import safe_get
    from oneirodex.utils.security import validate_user_outbound_http_url

    response = safe_get(f'{API}/{path}', validator=validate_user_outbound_http_url, params=params, timeout=12,
                        headers=_HEADERS)
    response.raise_for_status()
    return response.json().get('data') or []


def _link(value) -> str | None:
    return value if isinstance(value, str) and value.startswith(SITE) else None


def _record(board: dict) -> dict | None:
    runs = board.get('runs') or []
    run = (runs[0] or {}).get('run') if runs else None
    seconds = ((run or {}).get('times') or {}).get('primary_t')
    category = ((board.get('category') or {}).get('data') or {}).get('name')
    if not run or not isinstance(seconds, (int, float)) or seconds <= 0 or not category:
        return None
    people = []
    for player in (board.get('players') or {}).get('data') or []:
        name = ((player.get('names') or {}).get('international')) or player.get('name')
        if name:
            people.append(str(name)[:60])
    return {'category': str(category)[:80], 'ms': round(seconds * 1000), 'by': ', '.join(people[:4]) or None,
            'date': str(run.get('date') or '')[:10] or None, 'url': _link(run.get('weblink'))}


def look_up(title: str, *, get=_get) -> dict:
    """``{'url', 'records'}`` for the game with exactly this name, or no records."""
    wanted = normalize_title(title)
    found = get('games', {'name': title[:120], 'max': 20})
    game = next((row for row in found if normalize_title(str((row.get('names') or {}).get('international') or ''))
                 == wanted), None)
    if not wanted or game is None or not re.fullmatch(r'[a-z0-9]{4,12}', str(game.get('id') or '')):
        return {'url': None, 'records': []}
    boards = get(f'games/{game["id"]}/records', {'top': 1, 'scope': 'full-game', 'skip-empty': 'yes', 'max': 30,
                                                 'embed': 'category,players'})
    records = [row for row in map(_record, boards) if row]
    return {'url': _link(game.get('weblink')), 'records': records[:MAX_RECORDS]}


def for_game(game, *, get=_get) -> dict:
    if not enabled():
        return {'enabled': False, 'url': None, 'records': []}
    key, now = normalize_title(game.name), time.monotonic()
    with _lock:
        until, answer = _kept.get(key, (0, None))
    if answer is None or until < now:
        try:
            answer, keep = look_up(game.name, get=get), KEEP
        except Exception:  # noqa: BLE001 - another site being down is not an error here
            answer, keep = {'url': None, 'records': [], 'failed': True}, KEEP_FAILED
        with _lock:
            if len(_kept) > 2000:
                _kept.clear()
            _kept[key] = (now + keep, answer)
    return {'enabled': True, **answer}
