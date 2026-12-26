"""Play heatmap and session notes (INSP-19).

The heatmap sums ended session seconds per local day for one member. The
browser sends its UTC offset so a late-night session lands on the evening it
was played, not on the next UTC date.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.models import Game, PlaySession

MAX_DAYS = 366
MAX_NOTE = 1000


def _clamp_offset(minutes) -> int:
    try:
        value = int(minutes)
    except (TypeError, ValueError):
        return 0
    return max(-14 * 60, min(14 * 60, value))


def heatmap(user, *, days: int = MAX_DAYS, offset_minutes=0, today: date | None = None) -> dict:
    """Seconds played per local day for the last ``days`` days, plus streaks."""
    from oneirodex.utils.library_acl import user_can_access_game

    days = max(1, min(MAX_DAYS, int(days or MAX_DAYS)))
    shift = timedelta(minutes=_clamp_offset(offset_minutes))
    local_today = today or (datetime.now(timezone.utc) + shift).date()
    first = local_today - timedelta(days=days - 1)
    since = datetime.combine(first, datetime.min.time()) - shift - timedelta(days=1)
    rows = db.session.execute(
        select(PlaySession.started_at, PlaySession.duration_seconds, PlaySession.game_uuid)
        .where(PlaySession.user_id == user.id, PlaySession.started_at >= since,
               PlaySession.duration_seconds > 0)
    ).all()
    visible: dict[str, bool] = {}
    per_day: dict[str, int] = {}
    for started_at, seconds, game_uuid in rows:
        if game_uuid not in visible:
            game = db.session.execute(select(Game).filter_by(uuid=game_uuid)).scalars().first()
            visible[game_uuid] = bool(game is not None and user_can_access_game(user, game))
        if not visible[game_uuid]:
            continue
        stamp = started_at if started_at.tzinfo else started_at.replace(tzinfo=timezone.utc)
        day = (stamp + shift).date()
        if day < first or day > local_today:
            continue
        per_day[day.isoformat()] = per_day.get(day.isoformat(), 0) + int(seconds or 0)
    # A streak is still alive on a day with no play yet; it ends when a whole
    # day passes without one.
    streak = 0
    cursor = local_today
    if not per_day.get(cursor.isoformat()):
        cursor -= timedelta(days=1)
    while per_day.get(cursor.isoformat()):
        streak += 1
        cursor -= timedelta(days=1)
    longest = run = 0
    for index in range(days):
        if per_day.get((first + timedelta(days=index)).isoformat()):
            run += 1
            longest = max(longest, run)
        else:
            run = 0
    return {
        'start': first.isoformat(),
        'end': local_today.isoformat(),
        'days': per_day,
        'active_days': len(per_day),
        'current_streak': streak,
        'longest_streak': longest,
        'total_seconds': sum(per_day.values()),
    }


USUAL_WEEKS = 8


def week_summary(user, *, now: datetime | None = None) -> dict:
    """The last seven days against this member's usual week.

    "Usual" is the mean of up to eight earlier weeks, counted only from the
    member's first recorded play, so a newcomer is not compared with weeks they
    were not here for. Fewer than two earlier weeks gives no usual at all.
    """
    from oneirodex.utils.library_acl import apply_game_access_filters

    now = (now or datetime.now(timezone.utc)).astimezone(timezone.utc).replace(tzinfo=None)
    week_start = now - timedelta(days=7)
    history_start = week_start - timedelta(weeks=USUAL_WEEKS)
    rows = db.session.execute(apply_game_access_filters(
        select(PlaySession.started_at, PlaySession.duration_seconds, Game.uuid, Game.name)
        .join(Game, Game.uuid == PlaySession.game_uuid)
        .where(PlaySession.user_id == user.id, PlaySession.duration_seconds > 0,
               PlaySession.started_at >= history_start), user)).all()
    week: dict[str, list] = {}
    earlier = 0
    first = now
    for started_at, seconds, uuid, name in rows:
        first = min(first, started_at)
        if started_at >= week_start:
            week.setdefault(uuid, [name, 0])[1] += int(seconds)
        else:
            earlier += int(seconds)
    weeks = min(USUAL_WEEKS, int((week_start - first).total_seconds() // (7 * 86400)) + 1) if first < week_start else 0
    top = max(week.items(), key=lambda item: item[1][1], default=None)
    return {
        'seconds': sum(row[1] for row in week.values()),
        'games': len(week),
        'usual_seconds': earlier // weeks if weeks >= 2 else None,
        'top_game': {'uuid': top[0], 'name': top[1][0], 'seconds': top[1][1]} if top else None,
    }


def recent_sessions(user, *, limit: int = 30, game_uuid: str | None = None) -> list[dict]:
    from oneirodex.utils.library_acl import user_can_access_game

    query = (select(PlaySession, Game).join(Game, Game.uuid == PlaySession.game_uuid)
             .where(PlaySession.user_id == user.id, PlaySession.status != 'active')
             .order_by(PlaySession.started_at.desc()).limit(max(1, min(100, limit)) * 2))
    if game_uuid:
        query = query.where(PlaySession.game_uuid == game_uuid)
    out = []
    for session, game in db.session.execute(query).all():
        if not user_can_access_game(user, game):
            continue
        out.append({**session.to_dict(), 'game_name': game.name})
        if len(out) >= limit:
            break
    return out


def set_note(user, session_id: int, note) -> dict:
    session = db.session.get(PlaySession, session_id)
    if session is None or session.user_id != user.id:
        raise LookupError('Session not found')
    if note is not None and not isinstance(note, str):
        raise ValueError('The note must be text')
    text = (note or '').strip()
    if len(text) > MAX_NOTE:
        raise ValueError(f'Keep the note under {MAX_NOTE} characters')
    session.note = text or None
    db.session.commit()
    return session.to_dict()
