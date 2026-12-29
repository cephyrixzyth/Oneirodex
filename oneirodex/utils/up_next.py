"""Up next: the few games a member wants to play, in the order they put them."""
from __future__ import annotations

from sqlalchemy import func, select

from oneirodex.models import Game, UpNextGame
from oneirodex.runtime_native.db_session import native_db as db

MAX_GAMES = 50


def listing(user) -> list[dict]:
    from oneirodex.utils.cover_url import game_cover_urls
    from oneirodex.utils.library_acl import apply_game_access_filters
    from oneirodex.utils.play_url import browse_play_fields

    games = list(db.session.execute(apply_game_access_filters(
        select(Game).join(UpNextGame, UpNextGame.game_uuid == Game.uuid).where(UpNextGame.user_id == user.id), user)
        .order_by(UpNextGame.position, Game.id)).scalars())
    covers = game_cover_urls(games)
    return [{'uuid': game.uuid, 'name': game.name, 'cover_url': covers.get(game.uuid),
             'hltb_hours': round(float(game.hltb_main_story), 1) if game.hltb_main_story else None,
             'play_url': browse_play_fields(game).get('play_url')} for game in games]


def add(user, game, *, first: bool = False) -> None:
    if db.session.get(UpNextGame, (user.id, game.uuid)) is not None:
        return
    count, low, high = db.session.execute(
        select(func.count(), func.min(UpNextGame.position), func.max(UpNextGame.position))
        .where(UpNextGame.user_id == user.id)).one()
    if count >= MAX_GAMES:
        raise ValueError(f'Up next holds up to {MAX_GAMES} games')
    position = ((low or 0) - 1) if first else ((high or 0) + 1)
    db.session.add(UpNextGame(user_id=user.id, game_uuid=game.uuid, position=position))
    db.session.commit()


def remove(user, game_uuid: str) -> None:
    row = db.session.get(UpNextGame, (user.id, game_uuid))
    if row is not None:
        db.session.delete(row)
        db.session.commit()


def order(user, uuids) -> None:
    """Put the list in this order. Games it does not name keep their turn, after the rest."""
    if not isinstance(uuids, list) or not all(isinstance(value, str) for value in uuids):
        raise ValueError('Send the games in their new order')
    turn = {uuid: at for at, uuid in enumerate(uuids)}
    rows = list(db.session.execute(
        select(UpNextGame).filter_by(user_id=user.id).order_by(UpNextGame.position)).scalars())
    rows.sort(key=lambda row: turn.get(row.game_uuid, len(turn)))
    for at, row in enumerate(rows):
        row.position = at
    db.session.commit()
