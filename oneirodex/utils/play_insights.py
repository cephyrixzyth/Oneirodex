"""What a member's play history adds up to: when, how long, and which years' games.

Everything is worked out from recorded sessions in the member's own time zone.
Hours a store reports are counted for the totals by era; they are not used for
the time of day or the longest sitting, since a store gives only a day.
"""
from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from oneirodex.models import Game, PlaySession, UserGameProgress
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.play_habits import _clamp_offset
from oneirodex.utils.play_next import STORE_CLIENTS

RARE_GAMES = 6
# A set few people have tried says little about how hard an unlock is.
RARE_MIN_PLAYERS = 50


def _utc(value: datetime) -> datetime:
    return value.astimezone(timezone.utc).replace(tzinfo=None) if value.tzinfo else value


def build(user, *, offset_minutes=0) -> dict:
    from oneirodex.utils.library_acl import apply_game_access_filters

    shift = timedelta(minutes=_clamp_offset(offset_minutes))
    rows = db.session.execute(apply_game_access_filters(
        select(PlaySession.started_at, PlaySession.duration_seconds, PlaySession.client,
               Game.uuid, Game.name)
        .join(Game, Game.uuid == PlaySession.game_uuid)
        .where(PlaySession.user_id == user.id, PlaySession.duration_seconds > 0), user)).all()
    hours = [0] * 24
    days: Counter = Counter()
    day_games: dict = {}
    sittings = []
    returns: Counter = Counter()
    names = {}
    for started, seconds, client, uuid, name in rows:
        local, seconds = _utc(started) + shift, int(seconds)
        names[uuid] = name
        days[local.date()] += seconds
        day_games.setdefault(local.date(), Counter())[uuid] += seconds
        if client in STORE_CLIENTS:
            continue
        sittings.append((seconds, uuid, local.date()))
        returns[uuid] += 1
        # Spread a sitting over the hours it covered, not only the one it began in.
        at, left = local, seconds
        while left > 0:
            until_next = 3600 - (at.minute * 60 + at.second)
            part = min(left, until_next)
            hours[at.hour] += part
            left -= part
            at += timedelta(seconds=part)

    eras: Counter = Counter()
    for released, seconds in db.session.execute(apply_game_access_filters(
        select(Game.first_release_date, UserGameProgress.total_seconds)
        .join(Game, Game.uuid == UserGameProgress.game_uuid)
        .where(UserGameProgress.user_id == user.id, UserGameProgress.total_seconds > 0,
               Game.first_release_date.is_not(None)), user)):
        eras[released.year // 10 * 10] += int(seconds)

    def named(uuid, **extra):
        return {'uuid': uuid, 'name': names[uuid], **extra}

    longest_day = None
    if days:
        day, seconds = max(days.items(), key=lambda item: (item[1], item[0]))
        top = day_games[day].most_common(1)[0][0]
        longest_day = {'date': day.isoformat(), 'seconds': seconds, 'top_game': named(top)}
    longest = max(sittings, default=None)
    back = returns.most_common(1)
    return {
        'hours': hours,
        'longest_day': longest_day,
        'longest_sitting': named(longest[1], seconds=longest[0], date=longest[2].isoformat()) if longest else None,
        'usual_sitting': sorted(row[0] for row in sittings)[len(sittings) // 2] if sittings else None,
        'most_returned': named(back[0][0], sessions=back[0][1]) if back and back[0][1] > 1 else None,
        'eras': [{'decade': decade, 'seconds': seconds} for decade, seconds in sorted(eras.items())],
    }


def rarest_unlock(user) -> dict | None:
    """The hardest-won RetroAchievement among the games this member played last.

    One request a game, so it looks at a handful and answers on its own.
    """
    from oneirodex.utils.library_acl import apply_game_access_filters
    from oneirodex.utils.retroachievements import configured, fetch_member_progress

    name = getattr(user.preferences, 'ra_username', None)
    if not name or not configured():
        return None
    games = db.session.execute(apply_game_access_filters(
        select(Game.uuid, Game.name, Game.ra_game_id)
        .join(UserGameProgress, UserGameProgress.game_uuid == Game.uuid)
        .where(UserGameProgress.user_id == user.id, Game.ra_game_id.is_not(None), Game.ra_achievements > 0),
        user).order_by(UserGameProgress.last_played_at.desc().nulls_last()).limit(RARE_GAMES)).all()
    # The connection goes back to the pool while the other server answers.
    db.session.commit()
    best = None
    for uuid, game_name, ra_game_id in games:
        progress = fetch_member_progress(name, ra_game_id) or {}
        players = progress.get('players') or 0
        if players < RARE_MIN_PLAYERS:
            continue
        for row in progress['achievements']:
            if row['earned'] and row.get('awarded'):
                share = row['awarded'] / players
                if best is None or share < best['share']:
                    best = {'title': row['title'], 'description': row['description'], 'share': share,
                            'badge_url': row['badge_url'], 'game': {'uuid': uuid, 'name': game_name}}
    return best
