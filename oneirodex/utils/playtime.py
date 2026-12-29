"""Play session lifecycle helpers."""

from __future__ import annotations

import threading
import time
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.models import Game, PlaySession, User, UserGameProgress
from oneirodex.utils.ambient_lighting import notify_play_session_started, notify_play_session_stopped
from oneirodex.utils.event_bus import event_bus
from oneirodex.utils.library_acl import user_can_access_game

HEARTBEAT_TTL_SECONDS = 120
# A session whose heartbeat is this old was abandoned (tab closed, crash).
STALE_SESSION_SECONDS = 15 * 60
_SWEEP_EVERY_SECONDS = 5 * 60
_sweep_lock = threading.Lock()
_last_sweep = 0.0


def _utcnow():
    return datetime.now(timezone.utc)


def start_session(
    user_id: int, game_uuid: str, client: str | None = None, *, config=None,
) -> PlaySession:
    game = db.session.execute(select(Game).filter_by(uuid=game_uuid)).scalars().first()
    if not game:
        raise ValueError('Game not found')
    user = db.session.get(User, user_id)
    if not user or not user_can_access_game(user, game):
        raise PermissionError('Forbidden')
    from oneirodex.utils import play_limits

    if (client or 'web') in play_limits.BROWSER_CLIENTS:
        state = play_limits.status(user)
        if play_limits.refusal(state):
            raise play_limits.OutOfTime(state)

    # End any stale active sessions for this user+game
    active = db.session.execute(
        select(PlaySession).filter_by(user_id=user_id, game_uuid=game_uuid, status='active')
    ).scalars().all()
    for session in active:
        end_session(session, orphan=True, config=config)

    _sweep_if_due(config)

    now = _utcnow()
    session = PlaySession(
        user_id=user_id,
        game_uuid=game_uuid,
        started_at=now,
        last_heartbeat_at=now,
        client=(client or 'web')[:64],
        status='active',
        duration_seconds=0,
    )
    db.session.add(session)
    # First play moves an untouched (or automatically "Unplayed") game to
    # "Playing"; a status the member picked stays as it is.
    from oneirodex.utils import auto_play_status

    auto_play_status.apply(user_id, game_uuid, auto_play_status.PLAYING)
    db.session.commit()
    try:
        event_bus.publish(
            'activity',
            action='started',
            session_id=session.id,
            user_id=user_id,
            game_uuid=game_uuid,
            game_name=getattr(game, 'name', None),
        )
    except Exception:
        pass
    notify_play_session_started(user, game, config=config)
    return session


def heartbeat_session(session: PlaySession) -> PlaySession:
    if session.status != 'active':
        raise ValueError('Session is not active')
    now = _utcnow()
    started = session.started_at
    if started.tzinfo is None:
        started = started.replace(tzinfo=timezone.utc)
    session.last_heartbeat_at = now
    session.duration_seconds = max(0, int((now - started).total_seconds()))
    db.session.commit()
    _sweep_if_due()
    return session


def end_session(session: PlaySession, *, orphan: bool = False, config=None) -> PlaySession:
    if session.status != 'active':
        return session
    now = _utcnow()
    started = session.started_at
    if started.tzinfo is None:
        started = started.replace(tzinfo=timezone.utc)
    last = session.last_heartbeat_at or started
    if last.tzinfo is None:
        last = last.replace(tzinfo=timezone.utc)
    # Cap at last heartbeat to avoid counting long disconnected gaps
    end_at = min(now, last + timedelta(seconds=HEARTBEAT_TTL_SECONDS))
    duration = max(0, int((end_at - started).total_seconds()))
    status = 'orphaned' if orphan else 'ended'
    # Only the caller that flips the row out of "active" credits the time, so
    # two stops arriving together count the session once.
    claimed = db.session.execute(
        update(PlaySession)
        .where(PlaySession.id == session.id, PlaySession.status == 'active')
        .values(ended_at=end_at, duration_seconds=duration, status=status)
        .execution_options(synchronize_session=False)
    ).rowcount
    if not claimed:
        db.session.rollback()
        db.session.refresh(session)
        return session
    accumulate_progress(session.user_id, session.game_uuid, duration, end_at)
    db.session.commit()
    db.session.refresh(session)
    try:
        event_bus.publish(
            'activity',
            action='ended',
            session_id=session.id,
            user_id=session.user_id,
            game_uuid=session.game_uuid,
            orphan=orphan,
        )
    except Exception:
        pass
    notify_play_session_stopped(user_id=session.user_id, config=config)
    return session


def accumulate_progress(user_id: int, game_uuid: str, seconds: int, played_at) -> None:
    # One statement, so two sessions of the same game ending together both
    # count and neither trips the unique constraint.
    insert = pg_insert(UserGameProgress).values(
        user_id=user_id,
        game_uuid=game_uuid,
        total_seconds=int(seconds or 0),
        session_count=1,
        last_played_at=played_at,
    )
    db.session.execute(insert.on_conflict_do_update(
        constraint='uq_user_game_progress',
        set_={
            'total_seconds': UserGameProgress.total_seconds + insert.excluded.total_seconds,
            'session_count': UserGameProgress.session_count + 1,
            # Play logged by hand can be older than what is already here.
            'last_played_at': func.greatest(
                UserGameProgress.last_played_at, insert.excluded.last_played_at),
        },
    ))


def sweep_stale_sessions(*, config=None, limit: int = 200) -> int:
    """End sessions nobody is heartbeating any more; returns how many.

    Their time is credited up to the last heartbeat, the same way a session
    replaced by a new start is.
    """
    cutoff = _utcnow() - timedelta(seconds=STALE_SESSION_SECONDS)
    stale = db.session.execute(
        select(PlaySession)
        .where(PlaySession.status == 'active', PlaySession.last_heartbeat_at < cutoff)
        .order_by(PlaySession.id)
        .limit(limit)
    ).scalars().all()
    for session in stale:
        end_session(session, orphan=True, config=config)
    return len(stale)


def _sweep_if_due(config=None) -> None:
    global _last_sweep
    now = time.monotonic()
    with _sweep_lock:
        if _last_sweep and now - _last_sweep < _SWEEP_EVERY_SECONDS:
            return
        _last_sweep = now
    try:
        sweep_stale_sessions(config=config)
    except Exception:  # noqa: BLE001 -- housekeeping never fails a play request
        db.session.rollback()
