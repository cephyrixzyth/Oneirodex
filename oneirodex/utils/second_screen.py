"""What a member is playing right now, for a phone or tablet beside the game."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from oneirodex.models import Game, PlaySession
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.presence import PLAY_TTL


def playing_now(user) -> dict:
    """``{game, playing, since}``: the running game, else the last one, else no game."""
    from oneirodex.utils.cover_url import resolve_game_cover_url
    from oneirodex.utils.library_acl import apply_game_access_filters

    seen = apply_game_access_filters(select(Game.uuid), user)
    row = db.session.execute(select(PlaySession).where(
        PlaySession.user_id == user.id, PlaySession.game_uuid.in_(seen),
    ).order_by(PlaySession.last_heartbeat_at.desc(), PlaySession.id.desc()).limit(1)).scalars().first()
    if row is None:
        return {'game': None, 'playing': False, 'since': None}
    game = db.session.execute(select(Game).where(Game.uuid == row.game_uuid)).scalars().one()
    fresh = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=PLAY_TTL)
    playing = row.status == 'active' and row.last_heartbeat_at >= fresh
    return {
        'game': {'uuid': game.uuid, 'name': game.name, 'cover_url': resolve_game_cover_url(game)},
        'playing': playing,
        'since': f'{row.started_at.isoformat()}Z' if playing else None,
    }
