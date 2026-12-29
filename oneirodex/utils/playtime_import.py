"""Hours played elsewhere, read from a file another tracker or launcher made.

A game's hours from a file are kept apart from play this server timed: reading a
newer file changes them to what it says instead of adding them twice, and they
can be taken out again. They count in a game's total. They are not spread over
the calendar, because nobody knows which days they belong to.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone

from sqlalchemy import func, select, update

from oneirodex.models import ImportedPlayTime, UserGameProgress
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import sheets

MAX_SECONDS = 50_000 * 3600
UNITS = {'hours': 3600, 'minutes': 60, 'seconds': 1}
_TITLE = ('game name', 'title', 'name', 'game', 'game title')
_SYSTEM = ('system', 'platform', 'console', 'platforms')
_TIME = {
    None: ('playtime', 'play time', 'time played', 'time', 'total playtime', 'total time', 'total play time'),
    'hours': ('hours', 'hours played', 'playtime hours', 'play time hours', 'total hours', 'playtime h', 'hrs'),
    'minutes': ('minutes', 'minutes played', 'playtime minutes', 'playtime mins', 'playtime forever', 'mins',
                'playtime m'),
    'seconds': ('seconds', 'playtime seconds', 'play time seconds', 'seconds played', 'playtime s'),
}
_LAST = ('last played', 'last played at', 'last played date', 'last played on', 'last activity', 'lastplayed')


def seconds_of(text: str, unit: str | None) -> int | None:
    """``12h 30m``, ``12:30:00`` and ``12:30`` read themselves; a bare number needs its unit."""
    plain = text.strip().lower().replace('\xa0', ' ')
    if not plain:
        return None
    parts = re.findall(r'(\d+(?:[.,]\d+)?)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b', plain)
    if parts and not re.sub(r'(\d+(?:[.,]\d+)?)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b|[\s,]|and',
                            '', plain):
        size = {'d': 86400, 'h': 3600, 'm': 60, 's': 1}
        total = sum(float(number.replace(',', '.')) * size[word[0]] for number, word in parts)
    elif re.fullmatch(r'\d{1,6}:\d{2}(:\d{2})?', plain):
        clock = [int(part) for part in plain.split(':')]
        total = clock[0] * 3600 + clock[1] * 60 + (clock[2] if len(clock) == 3 else 0)
    elif unit and re.fullmatch(r'\d{1,9}(?:[.,]\d{1,6})?', plain):
        total = float(plain.replace(',', '.')) * UNITS[unit]
    else:
        return None
    return int(round(total)) if 0 <= total <= MAX_SECONDS else None


def _when(text: str) -> datetime | None:
    if re.fullmatch(r'\d{9,10}', text or ''):
        moment = datetime.fromtimestamp(int(text), tz=timezone.utc)
    else:
        try:
            moment = datetime.fromisoformat((text or '').strip().replace('/', '-'))
        except ValueError:
            return None
        moment = moment.astimezone(timezone.utc) if moment.tzinfo else moment.replace(tzinfo=timezone.utc)
    return moment.replace(tzinfo=None) if 1970 < moment.year and moment <= datetime.now(timezone.utc) else None


def _columns(names: list[str]) -> tuple[str, str | None, str | None, str | None, str | None]:
    title = sheets.pick(names, *_TITLE)
    if title is None:
        raise ValueError('The file needs a column called Title or Name')
    for unit in ('hours', 'minutes', 'seconds', None):
        column = sheets.pick(names, *_TIME[unit])
        if column:
            return title, sheets.pick(names, *_SYSTEM), column, unit, sheets.pick(names, *_LAST)
    raise ValueError('The file needs a column with the time played, such as Playtime or Hours')


def plan(user, text, unit: str | None = None) -> dict:
    if unit not in (None, *UNITS):
        raise ValueError('The unit is hours, minutes or seconds')
    names, rows = sheets.read(text)
    title_at, system_at, time_at, told, last_at = _columns(names)
    unit = unit or told
    finder = sheets.Finder(user)
    before = dict(db.session.execute(select(ImportedPlayTime.game_uuid, ImportedPlayTime.seconds)
                                     .where(ImportedPlayTime.user_id == user.id)).all())
    totals: dict[str, dict] = {}
    skipped, needs_unit = [], False
    for number, row in enumerate(rows, start=2):
        title, clock = row.get(title_at) or '', row.get(time_at) or ''
        seconds = seconds_of(clock, unit)
        if not title or seconds in (None, 0):
            if title and seconds is None and re.fullmatch(r'\d+(?:[.,]\d+)?', clock):
                needs_unit = True
            if title and seconds is None and clock:
                skipped.append({'row': number, 'title': title[:255], 'why': f'Cannot read the time “{clock[:30]}”'})
            continue
        system = sheets.system_of(row.get(system_at) if system_at else None)
        found = (finder.find(title, system) if system else []) or finder.find(title)
        if not found:
            skipped.append({'row': number, 'title': title[:255], 'why': 'Not in the library'})
            continue
        if len(found) > 1:
            skipped.append({'row': number, 'title': title[:255], 'why': 'In the library for more than one system'})
            continue
        uuid, name, platform = found[0]
        kept = totals.setdefault(uuid, {'game_uuid': uuid, 'title': name, 'system': platform.value, 'seconds': 0,
                                        'last_played_at': None, 'before': before.get(uuid, 0)})
        kept['seconds'] = min(kept['seconds'] + seconds, MAX_SECONDS)
        last = _when(row.get(last_at) or '') if last_at else None
        kept['last_played_at'] = max(filter(None, (kept['last_played_at'], last)), default=None)
    return {'games': list(totals.values()), 'skipped': skipped, 'unit': unit, 'needs_unit': needs_unit,
            'columns': {'title': title_at, 'system': system_at, 'time': time_at, 'last_played': last_at}}


def _summary(planned: dict) -> dict:
    games = planned['games']
    return {**planned, 'total': len(games), 'changed': sum(1 for row in games if row['seconds'] != row['before']),
            'seconds': sum(row['seconds'] for row in games), 'skipping': len(planned['skipped']),
            'skipped': planned['skipped'][:200],
            'games': [{**row, 'last_played_at': row['last_played_at'].isoformat() if row['last_played_at'] else None}
                      for row in sorted(games, key=lambda row: -row['seconds'])[:200]]}


def preview(user, text, unit=None) -> dict:
    return _summary(plan(user, text, unit))


def _progress(user_id: int, game_uuid: str, change: int, last: datetime | None) -> None:
    from sqlalchemy.dialects.postgresql import insert as pg_insert

    insert = pg_insert(UserGameProgress).values(
        user_id=user_id, game_uuid=game_uuid, total_seconds=max(change, 0), session_count=0, last_played_at=last)
    db.session.execute(insert.on_conflict_do_update(constraint='uq_user_game_progress', set_={
        'total_seconds': func.greatest(UserGameProgress.total_seconds + change, 0),
        'last_played_at': func.greatest(UserGameProgress.last_played_at, insert.excluded.last_played_at),
    }))


def apply(user, text, unit=None) -> dict:
    from oneirodex.utils import auto_play_status

    planned = plan(user, text, unit)
    if planned['needs_unit']:
        raise ValueError('Say whether the times are hours, minutes or seconds')
    kept = {row.game_uuid: row for row in db.session.execute(
        select(ImportedPlayTime).where(ImportedPlayTime.user_id == user.id).with_for_update()).scalars()}
    for game in planned['games']:
        row = kept.get(game['game_uuid'])
        if row is None:
            row = ImportedPlayTime(user_id=user.id, game_uuid=game['game_uuid'], seconds=0)
            db.session.add(row)
        change = game['seconds'] - row.seconds
        row.seconds = game['seconds']
        _progress(user.id, game['game_uuid'], change, game['last_played_at'])
        auto_play_status.apply(user.id, game['game_uuid'], auto_play_status.PLAYING)
    db.session.commit()
    return _summary(planned)


def remove(user) -> int:
    """Take every hour a file brought out again."""
    rows = db.session.execute(
        select(ImportedPlayTime).where(ImportedPlayTime.user_id == user.id).with_for_update()).scalars().all()
    for row in rows:
        db.session.execute(update(UserGameProgress).where(
            UserGameProgress.user_id == user.id, UserGameProgress.game_uuid == row.game_uuid,
        ).values(total_seconds=func.greatest(UserGameProgress.total_seconds - row.seconds, 0))
            .execution_options(synchronize_session=False))
        db.session.delete(row)
    db.session.commit()
    return len(rows)


def kept(user_id: int) -> dict:
    games, seconds = db.session.execute(select(func.count(), func.coalesce(func.sum(ImportedPlayTime.seconds), 0))
                                        .where(ImportedPlayTime.user_id == user_id)).one()
    return {'games': games, 'seconds': int(seconds)}
