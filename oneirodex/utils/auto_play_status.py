"""Play status set from activity, never over a member's own choice.

A member picks a status by hand on the game page; those rows carry
``source = NULL``. Oneirodex may also set one from what it sees:

* ``unplayed`` when a store says the member owns the game and has never
  played it;
* ``unfinished`` the first time the member plays it (a play session here, or
  store playtime going above zero);
* ``completed`` when every achievement in the set is unlocked (Steam, or a
  mastered RetroAchievements set).

Rules only fire on those events, so a member who clears a status does not see
it come straight back. An automatic status only ever moves forward
(``unplayed`` -> ``unfinished`` -> ``completed``); a row a member set is never
touched.
"""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import and_, select

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.models import user_game_status

AUTO = 'auto'

UNPLAYED = 'unplayed'
PLAYING = 'unfinished'
COMPLETED = 'completed'

# How far along each status is; an automatic rule never moves a game backwards.
_RANK = {UNPLAYED: 0, PLAYING: 1, 'beaten': 2, COMPLETED: 3}


def apply(user_id: int, game_uuid: str | None, status: str) -> str | None:
    """Set ``status`` for a member's game when the rules allow it.

    Returns the status written, or None when nothing changed. Does not commit:
    the caller owns the transaction.
    """
    if not user_id or not game_uuid or status not in _RANK:
        return None
    condition = and_(
        user_game_status.c.user_id == user_id,
        user_game_status.c.game_uuid == game_uuid,
    )
    row = db.session.execute(
        select(user_game_status.c.status, user_game_status.c.source).where(condition)
    ).first()
    now = datetime.now(timezone.utc)
    if row is None:
        db.session.execute(user_game_status.insert().values(
            user_id=user_id, game_uuid=game_uuid, status=status, updated_at=now, source=AUTO,
        ))
        return status
    current, source = row
    if source != AUTO:
        return None
    if _RANK.get(current, -1) >= _RANK[status]:
        return None
    db.session.execute(
        user_game_status.update().where(condition).values(status=status, updated_at=now)
    )
    return status


def status_source(user_id: int, game_uuid: str) -> str | None:
    row = db.session.execute(
        select(user_game_status.c.source).where(and_(
            user_game_status.c.user_id == user_id,
            user_game_status.c.game_uuid == game_uuid,
        ))
    ).first()
    return row[0] if row else None
