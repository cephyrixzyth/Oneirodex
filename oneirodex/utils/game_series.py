"""Series pages: which games of a series are in the library, and which are missing.

IGDB says which series a game belongs to and what else is in it. Both answers
are kept, so a page never waits for IGDB. A game matched to something else
later is looked up again.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, or_, select

from oneirodex.models import Game, GameSeries, GameSeriesLookup
from oneirodex.runtime_native.db_session import native_db as db

logger = logging.getLogger(__name__)

GAMES_URL = 'https://api.igdb.com/v4/games'
#: Ids from here on are Oneirodex's own, for games IGDB does not have.
CUSTOM_IDS_FROM = 2000000420
BATCH = 200
#: IGDB answers at most 500 rows at a time.
ENTRY_PAGE = 500
MAX_ENTRIES = 1500
REFRESH_AFTER = timedelta(days=30)
REFRESH_AT_ONCE = 20
#: Main games, standalone expansions, remakes, remasters and expanded editions.
#: Ports, bundles, DLC, mods and episodes would bury what is really missing.
GAME_TYPES = (0, 4, 8, 9, 10)


class SeriesError(ValueError):
    pass


def _ask(query: str) -> list[dict]:
    from oneirodex.utils.igdb_api import make_igdb_api_request

    try:
        answer = make_igdb_api_request(GAMES_URL, query)
    except Exception as exc:  # noqa: BLE001 -- whatever it was, IGDB did not answer
        logger.warning('Series: IGDB lookup failed: %s', type(exc).__name__)
        answer = None
    if not isinstance(answer, list):
        raise SeriesError('IGDB did not answer. Check the IGDB settings and try again.')
    return [row for row in answer if isinstance(row, dict)]


def _ids(values) -> str:
    return ','.join(str(int(value)) for value in values)


def _series_of(row: dict) -> list[tuple[str, str, list[int]]]:
    """(key, name, member ids): IGDB's series, or its franchises when it names no series."""
    for field, letter in (('collections', 'c'), ('franchises', 'f')):
        found = [
            (f"{letter}{item['id']}", str(item['name'])[:255], [g for g in item.get('games') or () if type(g) is int])
            for item in row.get(field) or () if isinstance(item, dict) and item.get('id') and item.get('name')
        ]
        if found:
            return found
    return []


def _entry(row: dict) -> dict:
    stamp, cover = row.get('first_release_date'), row.get('cover')
    released = datetime.fromtimestamp(stamp, tz=timezone.utc).date().isoformat() \
        if isinstance(stamp, (int, float)) else None
    return {'igdb_id': row['id'], 'name': str(row.get('name') or ''), 'date': released,
            'cover': cover.get('image_id') if isinstance(cover, dict) else None}


def _fetch_entries(members: list[int]) -> list[dict]:
    entries = []
    members = sorted(set(members))[:MAX_ENTRIES]
    for start in range(0, len(members), ENTRY_PAGE):
        page = members[start:start + ENTRY_PAGE]
        entries += [_entry(row) for row in _ask(
            f'fields name,first_release_date,cover.image_id; where id = ({_ids(page)}) & version_parent = null'
            f' & game_type = ({_ids(GAME_TYPES)}); limit {ENTRY_PAGE};') if row.get('id') and row.get('name')]
    # Undated games are usually unreleased, so they come last.
    return sorted(entries, key=lambda item: (item['date'] or '9999', item['name']))


def _store(key: str, name: str, members: list[int]) -> None:
    entries = _fetch_entries(members)
    row = db.session.execute(select(GameSeries).filter_by(igdb_key=key)).scalars().first()
    if row is None:
        row = GameSeries(igdb_key=key)
        db.session.add(row)
    row.name, row.entries, row.fetched_at = name, entries, datetime.now(timezone.utc)
    db.session.flush()


def _waiting():
    return (
        select(Game.uuid, Game.igdb_id)
        .outerjoin(GameSeriesLookup, GameSeriesLookup.game_uuid == Game.uuid)
        .where(Game.igdb_id.isnot(None), Game.igdb_id > 0, Game.igdb_id < CUSTOM_IDS_FROM,
               or_(GameSeriesLookup.game_uuid.is_(None), GameSeriesLookup.igdb_id != Game.igdb_id))
    )


def waiting() -> int:
    return int(db.session.execute(select(func.count()).select_from(_waiting().subquery())).scalar_one())


def look_up_some(limit: int = BATCH) -> dict:
    """One step: ask about games nobody asked about yet, then refresh old series."""
    games = db.session.execute(_waiting().order_by(Game.id).limit(max(1, min(limit, ENTRY_PAGE)))).all()
    now = datetime.now(timezone.utc)
    if games:
        rows = _ask('fields collections.name,collections.games,franchises.name,franchises.games;'
                    f' where id = ({_ids({igdb_id for _uuid, igdb_id in games})}); limit {ENTRY_PAGE};')
        by_id = {row.get('id'): _series_of(row) for row in rows}
        fresh = {row.igdb_key for row in db.session.execute(
            select(GameSeries.igdb_key).where(GameSeries.fetched_at > now - REFRESH_AFTER))}
        for key, (name, members) in {
            key: (name, members) for found in by_id.values() for key, name, members in found
        }.items():
            if key not in fresh:
                _store(key, name, members)
        for uuid, igdb_id in games:
            db.session.merge(GameSeriesLookup(
                game_uuid=uuid, igdb_id=igdb_id, series_keys=[key for key, *_rest in by_id.get(igdb_id, ())]))
    else:
        _refresh_old(now)
    db.session.commit()
    return {'looked_up': len(games), 'waiting': waiting()}


def _refresh_old(now: datetime) -> None:
    """New games join old series, so ask again now and then."""
    old = db.session.execute(
        select(GameSeries).where(GameSeries.fetched_at <= now - REFRESH_AFTER)
        .order_by(GameSeries.fetched_at).limit(REFRESH_AT_ONCE)).scalars().all()
    for letter, field in (('c', 'collections'), ('f', 'franchises')):
        for row in [row for row in old if row.igdb_key[0] == letter]:
            number = int(row.igdb_key[1:])
            entries, offset = [], 0
            while offset < MAX_ENTRIES:
                page = _ask(f'fields id; where {field} = ({number}); limit {ENTRY_PAGE}; offset {offset};')
                entries += [item['id'] for item in page if item.get('id')]
                offset += ENTRY_PAGE
                if len(page) < ENTRY_PAGE:
                    break
            _store(row.igdb_key, row.name, entries)


# -- pages -------------------------------------------------------------------

def _owned(user) -> dict[int, dict]:
    """IGDB id -> the library's game, for games this member can see."""
    from oneirodex.utils.library_acl import apply_game_access_filters

    rows = db.session.execute(apply_game_access_filters(
        select(Game.uuid, Game.name, Game.igdb_id).where(Game.igdb_id.isnot(None)), user).order_by(Game.id))
    owned: dict[int, dict] = {}
    for row in rows:
        owned.setdefault(row.igdb_id, {'uuid': row.uuid, 'name': row.name})
    return owned


def _covers(uuids) -> dict[str, str]:
    from oneirodex.utils.cover_url import game_cover_urls

    return game_cover_urls(db.session.execute(select(Game).where(Game.uuid.in_(list(uuids)))).scalars())


def _may_see_missing(user) -> bool:
    """A child's page leaves out what the household does not have: nobody has vetted it for them."""
    from oneirodex.utils.role_catalog import normalize_role

    return normalize_role(getattr(user, 'role', None)) != 'child'


def _released(entry: dict, today: str) -> bool:
    return bool(entry['date']) and entry['date'] <= today


def _counts(series: GameSeries, owned: dict[int, dict], user) -> dict:
    today = datetime.now(timezone.utc).date().isoformat()
    have = [entry for entry in series.entries if entry['igdb_id'] in owned]
    out = [entry for entry in series.entries if entry['igdb_id'] not in owned and _released(entry, today)]
    return {'id': series.id, 'name': series.name, 'have': len(have),
            'missing': len(out) if _may_see_missing(user) else 0}


def list_series(user) -> list[dict]:
    """Series with at least one game here and more than one game in all."""
    owned = _owned(user)
    found = []
    for series in db.session.execute(select(GameSeries).order_by(func.lower(GameSeries.name))).scalars():
        if len(series.entries) < 2:
            continue
        counts = _counts(series, owned, user)
        if counts['have']:
            covers = [owned[entry['igdb_id']]['uuid'] for entry in series.entries if entry['igdb_id'] in owned]
            found.append({**counts, 'cover_of': covers[0]})
    urls = _covers(item['cover_of'] for item in found)
    return [{**item, 'cover_url': urls.get(item.pop('cover_of'))} for item in found]


def series_page(user, series_id: int) -> dict:
    series = db.session.get(GameSeries, series_id)
    owned = _owned(user)
    if series is None or not any(entry['igdb_id'] in owned for entry in series.entries):
        raise LookupError('Series not found')
    urls = _covers(owned[entry['igdb_id']]['uuid'] for entry in series.entries if entry['igdb_id'] in owned)
    today = datetime.now(timezone.utc).date().isoformat()
    games = []
    for entry in series.entries:
        game = owned.get(entry['igdb_id'])
        if game is None and not _may_see_missing(user):
            continue
        art = f"https://images.igdb.com/igdb/image/upload/t_cover_big/{entry['cover']}.jpg" if entry['cover'] else None
        games.append({
            'igdb_id': entry['igdb_id'], 'name': game['name'] if game else entry['name'], 'date': entry['date'],
            'state': 'have' if game else 'missing' if _released(entry, today) else 'upcoming',
            'uuid': game['uuid'] if game else None, 'cover_url': urls.get(game['uuid']) if game else art,
        })
    return {**_counts(series, owned, user), 'games': games}


def series_for_game(user, game) -> list[dict]:
    lookup = db.session.get(GameSeriesLookup, game.uuid)
    if lookup is None or lookup.igdb_id != game.igdb_id or not lookup.series_keys:
        return []
    owned = _owned(user)
    rows = db.session.execute(select(GameSeries).where(GameSeries.igdb_key.in_(lookup.series_keys))
                              .order_by(GameSeries.name)).scalars().all()
    return [_counts(row, owned, user) for row in rows if len(row.entries) > 1]
