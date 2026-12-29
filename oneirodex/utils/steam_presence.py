"""Steam "now playing" for friends.

A member who linked Steam (for ownership sync) and shares activity shows up
as playing their current Steam game in friends' presence, the same way a play
session inside Oneirodex does. One GetPlayerSummaries call covers up to 100
members and answers are kept for a minute, so opening the friends list never
fans out into many Steam requests. Needs the server's Steam Web API key and a
Steam profile whose game details are public; otherwise nothing shows.
``ONEIRODEX_STEAM_PRESENCE=false`` turns it off.
"""
from __future__ import annotations

import logging
import os
import threading
import time

from sqlalchemy import select

from oneirodex.models import StoreAccount, UserOwnedTitle, UserPreference
from oneirodex.runtime_native.db_session import native_db as db

logger = logging.getLogger(__name__)

CACHE_SECONDS = 60
BATCH = 100
SUMMARIES_URL = 'https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v0002/'

_cache: dict[str, tuple[float, dict | None]] = {}
_lock = threading.Lock()


def enabled() -> bool:
    return (os.getenv('ONEIRODEX_STEAM_PRESENCE') or 'true').strip().lower() not in (
        '0', 'false', 'no', 'off')


def _fetch(steam_ids: list[str], api_key: str) -> dict[str, dict | None]:
    from oneirodex.utils.store_ownership_common import _outbound

    out: dict[str, dict | None] = {steam_id: None for steam_id in steam_ids}
    resp = _outbound('GET', SUMMARIES_URL, params={'key': api_key, 'steamids': ','.join(steam_ids)},
                     timeout=6)
    if resp.status_code != 200:
        raise RuntimeError(f'HTTP {resp.status_code}')
    players = ((resp.json() or {}).get('response') or {}).get('players') or []
    for player in players:
        steam_id = str(player.get('steamid') or '')
        game_id = str(player.get('gameid') or '').strip()
        name = str(player.get('gameextrainfo') or '').strip()
        if steam_id in out and (game_id or name):
            out[steam_id] = {'app_id': game_id or None, 'name': name[:200] or 'a Steam game'}
    return out


def _summaries(steam_ids: list[str], *, fetch=_fetch, now: float | None = None) -> dict[str, dict | None]:
    from oneirodex.utils.store_ownership_common import get_steam_web_api_key

    now = time.monotonic() if now is None else now
    result: dict[str, dict | None] = {}
    stale = []
    with _lock:
        for steam_id in steam_ids:
            hit = _cache.get(steam_id)
            if hit and now - hit[0] < CACHE_SECONDS:
                result[steam_id] = hit[1]
            else:
                stale.append(steam_id)
    if not stale:
        return result
    api_key = get_steam_web_api_key()
    if not api_key:
        return result
    for index in range(0, len(stale), BATCH):
        chunk = stale[index:index + BATCH]
        try:
            fresh = fetch(chunk, api_key)
        except Exception as exc:  # noqa: BLE001 - presence never fails because Steam did
            # The request URL holds the server key: log the type, never the text.
            logger.info('Steam presence lookup failed: %s', type(exc).__name__)
            fresh = {steam_id: None for steam_id in chunk}
        with _lock:
            for steam_id, value in fresh.items():
                _cache[steam_id] = (now, value)
        result.update(fresh)
    return result


def steam_now_playing(user_ids, *, fetch=_fetch, now: float | None = None) -> dict[int, dict]:
    """``{user_id: {'app_id', 'name'}}`` for members playing on Steam right now."""
    ids = sorted({int(uid) for uid in user_ids if uid is not None})
    if not ids or not enabled():
        return {}
    accounts = db.session.execute(
        select(StoreAccount.user_id, StoreAccount.external_account_id)
        .where(StoreAccount.user_id.in_(ids), StoreAccount.store == 'steam',
               StoreAccount.external_account_id.isnot(None))
    ).all()
    if not accounts:
        return {}
    hidden = set(db.session.execute(
        select(UserPreference.user_id).where(
            UserPreference.user_id.in_([row[0] for row in accounts]),
            UserPreference.share_activity.is_(False),
        )
    ).scalars().all())
    by_steam = {str(steam_id): uid for uid, steam_id in accounts
                if uid not in hidden and str(steam_id or '').isdigit()}
    if not by_steam:
        return {}
    summaries = _summaries(sorted(by_steam), fetch=fetch, now=now)
    return {by_steam[steam_id]: value for steam_id, value in summaries.items()
            if value and steam_id in by_steam}


def apply_to_presence(rows: list[dict], *, viewer=None, fetch=_fetch, now: float | None = None) -> list[dict]:
    """Mark rows that are not already in-game with the member's Steam game."""
    from oneirodex.models import Game
    from oneirodex.utils.library_acl import user_can_access_game
    from oneirodex.utils.private_games import is_private

    waiting = [row for row in rows if row.get('status') != 'in-game']
    if not waiting:
        return rows
    playing = steam_now_playing([row.get('user_id') for row in waiting], fetch=fetch, now=now)
    for row in waiting:
        current = playing.get(row.get('user_id'))
        if not current:
            continue
        row['status'] = 'in-game'
        row['game_name'] = current['name']
        row['game_uuid'] = None
        row['via'] = 'steam'
        if current.get('app_id'):
            game_uuid = db.session.execute(
                select(UserOwnedTitle.matched_game_uuid).where(
                    UserOwnedTitle.user_id == row['user_id'], UserOwnedTitle.store == 'steam',
                    UserOwnedTitle.external_app_id == current['app_id'],
                    UserOwnedTitle.matched_game_uuid.isnot(None),
                )
            ).scalar()
            if game_uuid and (viewer is None or viewer.id != row['user_id']) and is_private(row['user_id'], game_uuid):
                row.update(status='online', game_name=None)
                row.pop('via')
                continue
            if game_uuid:
                game = db.session.execute(select(Game).filter_by(uuid=game_uuid)).scalars().first()
                if game is not None and (viewer is None or user_can_access_game(viewer, game)):
                    row['game_uuid'] = game_uuid
    return rows


def clear_cache() -> None:
    with _lock:
        _cache.clear()
