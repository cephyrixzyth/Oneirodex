"""Year in review: a member's year of play, worked out from play sessions.

Nothing to fill in. Every number comes from ended play sessions (browser
play, the companion, and store playtime that Steam / PlayStation / Xbox syncs
credit as sessions), play status changes, and the member's own ratings. The
browser sends its UTC offset so a late-night session counts on the evening it
was played.
"""
from __future__ import annotations

import html
from calendar import month_name
from datetime import date, datetime, time, timedelta, timezone
from xml.sax.saxutils import escape

from sqlalchemy import extract, select

from oneirodex.models import Game, Library, PlaySession, UserGameRating, user_game_status
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.play_habits import _clamp_offset
from oneirodex.utils.stats_share import format_duration

TOP_GAMES = 5
WEEKDAYS = ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday')


def _aware(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _cover(game) -> str | None:
    try:
        from oneirodex.utils.cover_url import resolve_game_cover_url

        return resolve_game_cover_url(game)
    except Exception:  # noqa: BLE001 - a missing cover never hides a game
        return None


def years_played(user) -> list[int]:
    rows = db.session.execute(
        select(extract('year', PlaySession.started_at)).where(
            PlaySession.user_id == user.id, PlaySession.duration_seconds > 0,
        ).distinct()
    ).scalars().all()
    return sorted({int(year) for year in rows if year}, reverse=True)


def build(user, year: int | None = None, *, month: int | None = None, offset_minutes=0,
          now: datetime | None = None) -> dict:
    """One year, or one month of it."""
    from oneirodex.utils.library_acl import user_can_access_game

    now = now or datetime.now(timezone.utc)
    shift = timedelta(minutes=_clamp_offset(offset_minutes))
    year = int(year or (now + shift).year)
    first_day = date(year, month or 1, 1)
    next_day = date(year + 1, 1, 1) if month in (None, 12) else date(year, month + 1, 1)
    start = datetime.combine(first_day, time(), timezone.utc) - shift - timedelta(days=1)
    end = datetime.combine(next_day, time(), timezone.utc) - shift + timedelta(days=1)

    rows = db.session.execute(
        select(PlaySession.started_at, PlaySession.duration_seconds, PlaySession.game_uuid,
               PlaySession.client)
        .where(PlaySession.user_id == user.id, PlaySession.duration_seconds > 0,
               PlaySession.started_at >= start.replace(tzinfo=None),
               PlaySession.started_at < end.replace(tzinfo=None))
    ).all()

    games: dict[str, tuple] = {}
    if rows:
        for game, platform in db.session.execute(
            select(Game, Library.platform)
            .join(Library, Library.uuid == Game.library_uuid)
            .where(Game.uuid.in_({row[2] for row in rows}))
        ).all():
            if user_can_access_game(user, game):
                games[game.uuid] = (game, platform.value if platform is not None else 'Other')

    per_game: dict[str, dict] = {}
    per_day: dict[date, int] = {}
    per_month = [0] * 12
    per_weekday = [0] * 7
    per_platform: dict[str, int] = {}
    longest = None
    first = None
    for started_at, seconds, game_uuid, client in rows:
        if game_uuid not in games:
            continue
        local = _aware(started_at) + shift
        if not first_day <= local.date() < next_day:
            continue
        seconds = int(seconds or 0)
        day = local.date()
        game, platform = games[game_uuid]
        entry = per_game.setdefault(game_uuid, {'seconds': 0, 'sessions': 0})
        entry['seconds'] += seconds
        entry['sessions'] += 1
        per_day[day] = per_day.get(day, 0) + seconds
        per_month[local.month - 1] += seconds
        per_weekday[local.weekday()] += seconds
        per_platform[platform] = per_platform.get(platform, 0) + seconds
        # Store syncs credit a lump of hours on one day; it is real play but
        # not one sitting, so it never counts as the longest session.
        if client not in ('steam', 'psn', 'xbox') and (longest is None or seconds > longest[0]):
            longest = (seconds, game_uuid, day)
        if first is None or local < first[0]:
            first = (local, game_uuid)

    def card(game_uuid: str, **extra) -> dict:
        game = games[game_uuid][0]
        return {'uuid': game.uuid, 'name': game.name, 'cover_url': _cover(game), **extra}

    top = sorted(per_game.items(), key=lambda item: (-item[1]['seconds'], games[item[0]][0].name or ''))
    total = sum(per_day.values())

    best_run = run = 0
    cursor = first_day
    while cursor < next_day:
        run = run + 1 if per_day.get(cursor) else 0
        best_run = max(best_run, run)
        cursor += timedelta(days=1)
    busiest_day = max(per_day.items(), key=lambda item: item[1]) if per_day else None

    finished = db.session.execute(
        select(user_game_status.c.game_uuid, user_game_status.c.status, user_game_status.c.updated_at)
        .where(user_game_status.c.user_id == user.id,
               user_game_status.c.status.in_(('beaten', 'completed')),
               user_game_status.c.updated_at >= start.replace(tzinfo=None),
               user_game_status.c.updated_at < end.replace(tzinfo=None))
    ).all()
    finished_cards = []
    finished_ids = [uuid for uuid, _status, updated in finished
                    if updated and first_day <= (_aware(updated) + shift).date() < next_day]
    if finished_ids:
        for game in db.session.execute(select(Game).where(Game.uuid.in_(finished_ids))).scalars():
            if user_can_access_game(user, game):
                games.setdefault(game.uuid, (game, None))
                finished_cards.append(card(game.uuid))
    finished_cards.sort(key=lambda item: (item['name'] or '').lower())

    favorite = db.session.execute(
        select(UserGameRating.game_uuid, UserGameRating.rating)
        .where(UserGameRating.user_id == user.id, UserGameRating.game_uuid.in_(list(per_game) or ['']))
        .order_by(UserGameRating.rating.desc())
    ).first()

    month_index = max(range(12), key=lambda index: per_month[index]) if total else None
    weekday_index = max(range(7), key=lambda index: per_weekday[index]) if total else None
    return {
        'year': year,
        'month': month_name[month] if month else None,
        'years': sorted(set(years_played(user)) | {year}, reverse=True),
        'total_seconds': total,
        'sessions': sum(entry['sessions'] for entry in per_game.values()),
        'games_played': len(per_game),
        'active_days': len(per_day),
        'longest_streak': best_run,
        'top_games': [
            card(uuid, seconds=entry['seconds'], sessions=entry['sessions'])
            for uuid, entry in top[:TOP_GAMES]
        ],
        'months': [{'month': month_name[index + 1], 'seconds': per_month[index]} for index in range(12)],
        'busiest_month': month_name[month_index + 1] if month_index is not None else None,
        'favorite_weekday': WEEKDAYS[weekday_index] if weekday_index is not None else None,
        'busiest_day': {'date': busiest_day[0].isoformat(), 'seconds': busiest_day[1]} if busiest_day else None,
        'longest_session': card(longest[1], seconds=longest[0], date=longest[2].isoformat()) if longest else None,
        'first_game': card(first[1], date=first[0].date().isoformat()) if first else None,
        'platforms': [
            {'platform': name, 'seconds': seconds}
            for name, seconds in sorted(per_platform.items(), key=lambda item: -item[1])
        ],
        'finished': finished_cards,
        'top_rated': card(favorite[0], rating=favorite[1]) if favorite and favorite[0] in games else None,
    }


def share_svg(review: dict, username: str) -> str:
    """A 1200x630 card of the year, for sharing outside Oneirodex."""
    font = 'Segoe UI, Helvetica, Arial, sans-serif'
    user = escape(html.unescape(username or 'Player')[:40])
    hours = round(review['total_seconds'] / 3600)
    title = f"{review['month']} {review['year']}" if review['month'] else f"{review['year']} in review"
    title_size = 60 if review['month'] else 76
    if review['month']:
        day = review['busiest_day']
        fact = f"Biggest day: {review['month']} {int(day['date'][-2:])}" if day else ''
    else:
        fact = f"Busiest month: {review['busiest_month'] or '-'}"
    lines = []
    for index, game in enumerate(review['top_games'][:5]):
        name = escape(html.unescape(game['name'] or 'Unknown game')[:42])
        y = 300 + index * 52
        lines.append(
            f'  <text x="660" y="{y}" fill="#f0f3f8" font-family="{font}" font-size="26">'
            f'{index + 1}. {name}</text>\n'
            f'  <text x="1140" y="{y}" fill="#8b9bb4" font-family="{font}" font-size="22" '
            f'text-anchor="end">{escape(format_duration(game["seconds"]))}</text>'
        )
    games = '\n'.join(lines) or (
        f'  <text x="660" y="300" fill="#8b9bb4" font-family="{font}" font-size="24">No play yet</text>'
    )
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="{title}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1a1f2e"/>
      <stop offset="100%" stop-color="#0d111a"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" rx="24" fill="url(#bg)"/>
  <rect x="48" y="48" width="10" height="534" rx="5" fill="#3d8bfd"/>
  <text x="88" y="110" fill="#8b9bb4" font-family="{font}" font-size="28">Oneirodex · {user}</text>
  <text x="88" y="200" fill="#f0f3f8" font-family="{font}" font-size="{title_size}" font-weight="700">{title}</text>
  <text x="88" y="320" fill="#3d8bfd" font-family="{font}" font-size="64" font-weight="700">{hours} h</text>
  <text x="88" y="360" fill="#8b9bb4" font-family="{font}" font-size="24">played across {review['games_played']} games</text>
  <text x="88" y="440" fill="#f0f3f8" font-family="{font}" font-size="36" font-weight="600">{review['active_days']} days</text>
  <text x="88" y="474" fill="#8b9bb4" font-family="{font}" font-size="22">with play · longest streak {review['longest_streak']}</text>
  <text x="88" y="540" fill="#f0f3f8" font-family="{font}" font-size="30">{fact}</text>
  <text x="660" y="240" fill="#8b9bb4" font-family="{font}" font-size="24">Most played</text>
{games}
</svg>
'''
