"""A game's achievements next to those of friends who also gave their RetroAchievements name."""
from __future__ import annotations

from sqlalchemy import select

from oneirodex.models import User, UserPreference
from oneirodex.runtime_native.db_session import native_db as db

#: Each friend is one request to RetroAchievements (kept for ten minutes).
MAX_FRIENDS = 8


def friends(viewer, game) -> dict:
    from oneirodex.utils.library_acl import user_can_access_game
    from oneirodex.utils.presence import accepted_friend_ids, activity_hidden_user_ids
    from oneirodex.utils.private_games import pairs
    from oneirodex.utils.retroachievements import configured, fetch_member_progress, supports_achievements

    if not supports_achievements(game) or not configured():
        return {'friends': []}
    ids = accepted_friend_ids(viewer.id)
    ids -= activity_hidden_user_ids(ids, viewer=viewer)
    ids -= {user_id for user_id, uuid in pairs(ids) if uuid == game.uuid}
    rows = db.session.execute(
        select(User, UserPreference.ra_username)
        .join(UserPreference, UserPreference.user_id == User.id)
        .where(User.id.in_(ids), UserPreference.ra_username.is_not(None), UserPreference.ra_username != '')
        .order_by(User.name).limit(MAX_FRIENDS)
    ).all()
    people = [(user.id, user.name, name) for user, name in rows if user_can_access_game(user, game)]
    set_id = int(game.ra_game_id)
    # The connection goes back to the pool while the other server answers.
    db.session.commit()
    found = []
    for user_id, name, ra_name in people:
        progress = fetch_member_progress(ra_name, set_id)
        if progress:
            found.append({'id': user_id, 'name': name, 'earned': progress['earned'], 'total': progress['total'],
                          'earned_ids': [row['id'] for row in progress['achievements'] if row['earned']]})
    return {'friends': found}
