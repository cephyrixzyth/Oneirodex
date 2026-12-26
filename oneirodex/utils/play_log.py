"""Play logged by hand, and a play feed other trackers can read.

Oneirodex times what it starts. Everything else (a cartridge in a real
console, a game on a friend's machine) goes in here as a finished session with
``client = 'manual'``, so the calendar, the streak and the year in review count
it like any other. Only hand-logged sessions can be removed again.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, func, or_, select, update

from oneirodex.models import Game, Library, PlaySession, UserGameProgress
from oneirodex.runtime_native.db_session import native_db as db

MANUAL_CLIENT = 'manual'
MAX_MINUTES = 24 * 60
FEED_LIMIT = 500


def _utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def parse_stamp(raw) -> datetime:
    """An ISO 8601 time as aware UTC. A time without a zone is read as UTC."""
    if not isinstance(raw, str) or not raw.strip() or len(raw) > 64:
        raise ValueError('Send the time as ISO 8601, such as 2026-12-26T20:15:00Z')
    try:
        return _utc(datetime.fromisoformat(raw.strip())).astimezone(timezone.utc)
    except (ValueError, OverflowError):
        raise ValueError('Send the time as ISO 8601, such as 2026-12-26T20:15:00Z') from None


def log_play(user, game, body: dict, *, now: datetime | None = None) -> PlaySession:
    """Record a finished session the server did not time itself."""
    from oneirodex.utils import auto_play_status
    from oneirodex.utils.play_habits import MAX_NOTE
    from oneirodex.utils.playtime import accumulate_progress

    now = now or datetime.now(timezone.utc)
    minutes = body.get('minutes')
    if isinstance(minutes, bool) or not isinstance(minutes, (int, float)) or not 1 <= minutes <= MAX_MINUTES:
        raise ValueError('Minutes must be between 1 and 1440')
    seconds = int(round(minutes * 60))
    if body.get('started_at') is None:
        started = now - timedelta(seconds=seconds)
    else:
        started = parse_stamp(body.get('started_at'))
    ended = started + timedelta(seconds=seconds)
    if ended > now + timedelta(minutes=5):
        raise ValueError('That play would end in the future')
    if started.year < 1970:
        raise ValueError('That start time is too far back')
    note = body.get('note')
    if note is not None and not isinstance(note, str):
        raise ValueError('The note must be text')
    note = (note or '').strip()
    if len(note) > MAX_NOTE:
        raise ValueError(f'Keep the note under {MAX_NOTE} characters')
    session = PlaySession(
        user_id=user.id, game_uuid=game.uuid, started_at=started, last_heartbeat_at=ended,
        ended_at=ended, duration_seconds=seconds, client=MANUAL_CLIENT, status='ended',
        note=note or None,
    )
    db.session.add(session)
    accumulate_progress(user.id, game.uuid, seconds, ended)
    auto_play_status.apply(user.id, game.uuid, auto_play_status.PLAYING)
    db.session.commit()
    return session


def remove_logged_play(user, session_id: int) -> None:
    """Take a hand-logged session out again, with its time."""
    session = db.session.execute(
        select(PlaySession).where(PlaySession.id == session_id).with_for_update()
    ).scalars().first()
    if session is None or session.user_id != user.id:
        raise LookupError('Session not found')
    if session.client != MANUAL_CLIENT:
        raise ValueError('Only play you logged by hand can be removed')
    game_uuid, seconds = session.game_uuid, int(session.duration_seconds or 0)
    db.session.delete(session)
    db.session.flush()
    last = db.session.execute(
        select(PlaySession.ended_at).where(
            PlaySession.user_id == user.id, PlaySession.game_uuid == game_uuid,
            PlaySession.ended_at.is_not(None),
        ).order_by(PlaySession.ended_at.desc()).limit(1)
    ).scalar()
    db.session.execute(
        update(UserGameProgress)
        .where(UserGameProgress.user_id == user.id, UserGameProgress.game_uuid == game_uuid)
        .values(
            total_seconds=func.greatest(UserGameProgress.total_seconds - seconds, 0),
            session_count=func.greatest(UserGameProgress.session_count - 1, 0),
            last_played_at=last,
        )
        .execution_options(synchronize_session=False)
    )
    db.session.commit()


def play_feed(user, *, since: datetime | None = None, cursor: str | None = None,
              limit: int = 100) -> dict:
    """Finished sessions, oldest first by when they ended, for a tracker to pull.

    ``next_cursor`` marks the last row looked at. Passing it back returns only
    what ended after it, so a tracker can poll without missing or repeating any.
    A session logged later with an earlier end time sits behind the cursor.
    """
    from oneirodex.utils.library_acl import apply_game_access_filters

    limit = max(1, min(FEED_LIMIT, int(limit or 100)))
    query = (
        select(PlaySession, Game, Library.platform)
        .join(Game, Game.uuid == PlaySession.game_uuid)
        .join(Library, Library.uuid == Game.library_uuid)
        .where(PlaySession.user_id == user.id, PlaySession.status != 'active',
               PlaySession.ended_at.is_not(None), PlaySession.duration_seconds > 0)
    )
    if cursor:
        stamp, _, raw_id = str(cursor).rpartition('_')
        if not raw_id.isascii() or not raw_id.isdigit() or len(raw_id) > 9:
            raise ValueError('Invalid cursor')
        after = parse_stamp(stamp).replace(tzinfo=None)
        query = query.where(or_(PlaySession.ended_at > after,
                                and_(PlaySession.ended_at == after, PlaySession.id > int(raw_id))))
    elif since is not None:
        query = query.where(PlaySession.ended_at >= since.astimezone(timezone.utc).replace(tzinfo=None))
    query = apply_game_access_filters(query, user)
    rows = db.session.execute(
        query.order_by(PlaySession.ended_at, PlaySession.id).limit(limit + 1)
    ).all()
    page = rows[:limit]
    sessions = [{
        'id': session.id,
        'game': {
            'uuid': game.uuid,
            'name': game.name,
            'platform': getattr(platform, 'name', None),
            # Hand-added games carry ids from 2,000,000,420 up; those are ours, not IGDB's.
            'igdb_id': game.igdb_id if game.igdb_id and game.igdb_id < 2_000_000_420 else None,
            'steam_app_id': game.steam_app_id,
        },
        'started_at': _utc(session.started_at).isoformat() if session.started_at else None,
        'ended_at': _utc(session.ended_at).isoformat(),
        'seconds': int(session.duration_seconds or 0),
        'client': session.client,
        'note': session.note,
    } for session, game, platform in page]
    next_cursor = str(cursor) if cursor else None
    if page:
        last = page[-1][0]
        next_cursor = f"{_utc(last.ended_at).isoformat().replace('+00:00', 'Z')}_{last.id}"
    return {'sessions': sessions, 'next_cursor': next_cursor, 'has_more': len(rows) > limit}
