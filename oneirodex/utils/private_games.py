"""Games a member keeps to themselves: nobody else is told that they play them."""
from __future__ import annotations

from sqlalchemy import exists, select

from oneirodex.models import Game, PrivateGame
from oneirodex.runtime_native.db_session import native_db as db


def is_private(user_id: int | None, game_uuid: str | None) -> bool:
    return bool(user_id and game_uuid) and db.session.get(PrivateGame, (user_id, game_uuid)) is not None


def pairs(user_ids) -> set[tuple[int, str]]:
    """``(member, game)`` for every private game of these members."""
    ids = {value for value in user_ids if value}
    if not ids:
        return set()
    return {(user_id, uuid) for user_id, uuid in db.session.execute(
        select(PrivateGame.user_id, PrivateGame.game_uuid).where(PrivateGame.user_id.in_(ids)))}


def not_private(user_column, game_column):
    """A condition that drops rows about a game its member keeps private."""
    return ~exists().where(PrivateGame.user_id == user_column, PrivateGame.game_uuid == game_column)


def set_private(user, game, private) -> bool:
    if not isinstance(private, bool):
        raise ValueError('Say whether this game is private')
    row = db.session.get(PrivateGame, (user.id, game.uuid))
    if private and row is None:
        db.session.add(PrivateGame(user_id=user.id, game_uuid=game.uuid))
    elif not private and row is not None:
        db.session.delete(row)
    db.session.commit()
    return private


def listing(user) -> list[dict]:
    from oneirodex.utils.library_acl import apply_game_access_filters

    rows = db.session.execute(apply_game_access_filters(
        select(Game).join(PrivateGame, PrivateGame.game_uuid == Game.uuid).where(PrivateGame.user_id == user.id),
        user).order_by(Game.name)).scalars()
    return [{'uuid': game.uuid, 'name': game.name} for game in rows]
