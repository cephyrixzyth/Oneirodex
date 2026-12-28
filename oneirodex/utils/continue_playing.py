"""Games to carry on with, each with the picture of where the member stopped."""
from __future__ import annotations

from sqlalchemy import func, select

from oneirodex.models import EmulatorSave, Game
from oneirodex.runtime_native.db_session import native_db as db

SHOWN = 6


def games(user) -> list[dict]:
    from oneirodex.utils.emulator_saves import latest_states_by_engine, save_sync_enabled
    from oneirodex.utils.library_acl import apply_game_access_filters
    from oneirodex.utils.play_url import browse_play_fields

    if not save_sync_enabled():
        return []
    newest = (select(EmulatorSave.game_uuid, func.max(EmulatorSave.updated_at).label('at'))
              .where(EmulatorSave.user_id == user.id).group_by(EmulatorSave.game_uuid).subquery())
    # Some have only a battery save, or a state of a player the game no longer opens in.
    rows = db.session.execute(apply_game_access_filters(
        select(Game).join(newest, newest.c.game_uuid == Game.uuid), user,
    ).order_by(newest.c.at.desc()).limit(SHOWN * 3)).scalars().all()
    states = latest_states_by_engine(user.id, [game.uuid for game in rows])
    found = []
    for game in rows:
        play = browse_play_fields(game)
        state = states.get(game.uuid, {}).get(play.get('browser_player'))
        if state and play.get('play_url'):
            found.append({'uuid': game.uuid, 'name': game.name, 'play_url': play['play_url'], 'state': state})
    return found[:SHOWN]
