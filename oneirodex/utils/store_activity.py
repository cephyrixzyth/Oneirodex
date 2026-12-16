"""Playtime and achievements that a store reports for an owned title.

Steam's owned-games answer carries total minutes played, the last two weeks
and the last time played. This module keeps them on the register row and turns
each sync's increase into an ended play session dated on the day the member
last played, so the Playtime calendar fills in for games played outside
Oneirodex. The first sync of a title only records the total: dropping years
of playtime onto today would make the calendar lie.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.models import PlaySession, UserGameProgress, UserOwnedTitle
from oneirodex.utils import auto_play_status

# Steam rounds playtime to whole minutes; ignore jitter below this.
MIN_CREDIT_MINUTES = 1
# A single sync never credits more than this to one day.
MAX_CREDIT_MINUTES = 24 * 60


def _as_int(value) -> int | None:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return None
    return number if number >= 0 else None


def _from_epoch(value) -> datetime | None:
    seconds = _as_int(value)
    if not seconds:
        return None
    try:
        return datetime.fromtimestamp(seconds, tz=timezone.utc)
    except (OverflowError, OSError, ValueError):
        return None


def _naive(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value.astimezone(timezone.utc).replace(tzinfo=None) if value.tzinfo else value


def _credit_session(row: UserOwnedTitle, minutes: int, when: datetime, client: str) -> None:
    minutes = min(minutes, MAX_CREDIT_MINUTES)
    started = when - timedelta(minutes=minutes)
    session = PlaySession(
        user_id=row.user_id,
        game_uuid=row.matched_game_uuid,
        started_at=started,
        last_heartbeat_at=when,
        ended_at=when,
        duration_seconds=minutes * 60,
        client=client,
        status='ended',
    )
    db.session.add(session)
    progress = db.session.query(UserGameProgress).filter_by(
        user_id=row.user_id, game_uuid=row.matched_game_uuid,
    ).first()
    if progress is None:
        progress = UserGameProgress(
            user_id=row.user_id, game_uuid=row.matched_game_uuid,
            total_seconds=0, session_count=0,
        )
        db.session.add(progress)
    progress.total_seconds = int(progress.total_seconds or 0) + minutes * 60
    progress.session_count = int(progress.session_count or 0) + 1
    last = _naive(progress.last_played_at)
    if last is None or last < _naive(when):
        progress.last_played_at = when


def record_playtime(
    row: UserOwnedTitle,
    *,
    total_minutes,
    recent_minutes=None,
    last_played_epoch=None,
    is_new: bool = False,
    now: datetime | None = None,
) -> dict:
    """Store what the store reported and credit any increase.

    Returns ``{'credited': minutes, 'status': written status or None}``.
    """
    total = _as_int(total_minutes)
    if total is None:
        return {'credited': 0, 'status': None}
    now = now or datetime.now(timezone.utc)
    previous = row.playtime_minutes
    last_played = _from_epoch(last_played_epoch)
    row.playtime_minutes = total
    row.playtime_recent_minutes = _as_int(recent_minutes)
    if last_played is not None:
        row.last_played_at = _naive(last_played)

    credited = 0
    if previous is not None and row.matched_game_uuid:
        delta = total - int(previous)
        if delta >= MIN_CREDIT_MINUTES:
            # Credit the increase to the day the store says it was played; a
            # store that sends no date gets today.
            when = last_played if last_played and last_played <= now else now
            _credit_session(row, delta, when, client=row.store)
            credited = delta

    status = None
    if row.matched_game_uuid:
        if total > 0 and (previous is None or int(previous) == 0):
            status = auto_play_status.apply(row.user_id, row.matched_game_uuid, auto_play_status.PLAYING)
        elif total == 0 and is_new:
            status = auto_play_status.apply(row.user_id, row.matched_game_uuid, auto_play_status.UNPLAYED)
    return {'credited': credited, 'status': status}


def record_achievements(row: UserOwnedTitle, *, unlocked, total, now: datetime | None = None) -> dict:
    """Store an achievement count. Returns ``{'completed_now': bool}``.

    ``completed_now`` is True only on the sync where the set first reaches
    100 %, which is what milestone notifications key on.
    """
    got = _as_int(unlocked)
    of = _as_int(total)
    if got is None or not of:
        return {'completed_now': False}
    was_complete = bool(row.achievements_total and row.achievements_unlocked is not None
                        and row.achievements_unlocked >= row.achievements_total)
    first_count = row.achievements_total is None
    row.achievements_unlocked = min(got, of)
    row.achievements_total = of
    row.achievements_synced_at = _naive(now or datetime.now(timezone.utc))
    complete = row.achievements_unlocked >= of
    if complete and row.matched_game_uuid:
        auto_play_status.apply(row.user_id, row.matched_game_uuid, auto_play_status.COMPLETED)
    return {'completed_now': bool(complete and not was_complete and not first_count)}


def summary_for_game(user_id: int, game_uuid: str, session=None) -> list[dict]:
    """Store activity for one library game, one entry per store that links it."""
    from sqlalchemy import select

    session = session or db.session
    rows = session.execute(
        select(UserOwnedTitle).filter_by(user_id=user_id, matched_game_uuid=game_uuid)
    ).scalars().all()
    return format_store_activity(rows)


def format_store_activity(rows) -> list[dict]:
    out = []
    for row in rows or []:
        if row.playtime_minutes is None and row.achievements_total is None:
            continue
        out.append({
            'store': row.store,
            'playtime_minutes': row.playtime_minutes,
            'playtime_recent_minutes': row.playtime_recent_minutes,
            'last_played_at': row.last_played_at.isoformat() if row.last_played_at else None,
            'achievements_unlocked': row.achievements_unlocked,
            'achievements_total': row.achievements_total,
        })
    return out
