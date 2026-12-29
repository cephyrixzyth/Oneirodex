"""How many people can play a game, from IGDB, kept so it is asked once.

IGDB lists a maximum per platform. The largest one counts, because the library
may hold any of them. Many games have no numbers there at all.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from oneirodex.models import GamePlayerCount
from oneirodex.runtime_native.db_session import native_db as db

logger = logging.getLogger(__name__)

URL = 'https://api.igdb.com/v4/multiplayer_modes'
#: IGDB answers at most 500 rows, and a game has one per platform.
BATCH = 100
MAX_ROWS = 500
REFRESH_AFTER = timedelta(days=90)
CUSTOM_IDS_FROM = 2000000420


def known(igdb_ids) -> dict[int, GamePlayerCount]:
    ids = [value for value in set(igdb_ids) if value]
    if not ids:
        return {}
    return {row.igdb_id: row for row in db.session.execute(
        select(GamePlayerCount).where(GamePlayerCount.igdb_id.in_(ids))).scalars()}


def _largest(rows: list[dict], *fields: str) -> int | None:
    values = [row[field] for row in rows for field in fields
              if isinstance(row.get(field), int) and 0 < row[field] < 10000]
    # A split screen or shared couch without a number still means two.
    if 'offlinemax' in fields and any(row.get('splitscreen') or row.get('offlinecoop') for row in rows):
        values.append(2)
    return max(values, default=None)


def look_up(igdb_ids) -> int:
    """Ask IGDB about games nobody asked about lately. It not answering is not an error."""
    from oneirodex.utils.igdb_api import make_igdb_api_request

    now = datetime.now(timezone.utc)
    fresh = {key for key, row in known(igdb_ids).items() if row.checked_at > now - REFRESH_AFTER}
    ids = sorted({value for value in igdb_ids if value and 0 < value < CUSTOM_IDS_FROM} - fresh)[:BATCH]
    if not ids:
        return 0
    try:
        answer = make_igdb_api_request(
            URL, 'fields game,offlinemax,offlinecoopmax,onlinemax,onlinecoopmax,splitscreen,offlinecoop;'
                 f" where game = ({','.join(map(str, ids))}); limit {MAX_ROWS};")
    except Exception as exc:  # noqa: BLE001 -- whatever it was, IGDB did not answer
        logger.info('Player counts: IGDB lookup failed: %s', type(exc).__name__)
        return 0
    if not isinstance(answer, list):
        return 0
    by_game: dict[int, list[dict]] = {}
    for row in answer:
        if isinstance(row, dict) and isinstance(row.get('game'), int):
            by_game.setdefault(row['game'], []).append(row)
    for igdb_id in ids:
        rows = by_game.get(igdb_id, [])
        db.session.merge(GamePlayerCount(
            igdb_id=igdb_id, checked_at=now,
            offline_max=_largest(rows, 'offlinemax', 'offlinecoopmax'),
            online_max=_largest(rows, 'onlinemax', 'onlinecoopmax')))
    db.session.commit()
    return len(ids)
