"""A member's own arrangement of the 3D room, and looking in on a friend's."""
from __future__ import annotations

import math

from sqlalchemy import select

from oneirodex.models import Game, Library, MemberRoom, User, user_game_status
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.cover_url import game_cover_urls
from oneirodex.utils.library_acl import apply_game_access_filters
from oneirodex.utils.presence import accepted_friend_ids
from oneirodex.utils.private_games import pairs

MAX_PIECES = 40
#: The floor that can be stood on, inside the walls and clear of the catalog.
MAX_X = 4.4
MIN_Z, MAX_Z = -2.7, 3.9
#: Pieces about a game. A figure is only given for one the member has finished.
GAME_KINDS = ('figure', 'poster')
KINDS = (*GAME_KINDS, 'plant', 'lamp', 'table', 'beanbag', 'crate', 'rug')
THEMES = ('', 'oneirodex', 'greenhouse', 'afterglow', 'monochrome', 'signal', 'tape-deck', 'deep-space', 'tideglass')
_FINISHED = ('beaten', 'completed')


class RoomError(ValueError):
    pass


def _number(value, low: float, high: float) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise RoomError('A piece needs a place in the room')
    return round(min(max(float(value), low), high), 2)


def _games(user, uuids) -> dict[str, Game]:
    """The games among ``uuids`` that ``user`` may see."""
    if not uuids:
        return {}
    query = apply_game_access_filters(
        select(Game).join(Library, Game.library_uuid == Library.uuid).where(Game.uuid.in_(uuids)), user)
    return {game.uuid: game for game in db.session.execute(query).scalars()}


def _finished(user, uuids=None) -> set[str]:
    query = select(user_game_status.c.game_uuid).where(
        user_game_status.c.user_id == user.id, user_game_status.c.status.in_(_FINISHED))
    if uuids is not None:
        query = query.where(user_game_status.c.game_uuid.in_(uuids))
    return set(db.session.execute(query).scalars())


def _cards(games: dict[str, Game]) -> dict[str, dict]:
    covers = game_cover_urls(games.values())
    return {key: {'uuid': key, 'name': game.name, 'cover_url': covers.get(key)} for key, game in games.items()}


def _payload(row: MemberRoom | None, viewer) -> dict:
    pieces = list(row.pieces or []) if row else []
    games = _cards(_games(viewer, {piece['game_uuid'] for piece in pieces if piece.get('game_uuid')}))
    return {'theme': row.theme if row else '', 'open_to_friends': bool(row and row.open_to_friends), 'pieces': [
        {
            'kind': piece['kind'], 'x': piece['x'], 'z': piece['z'], 'turn': piece['turn'],
            # A game the viewer may not see leaves its piece standing without a name.
            'game': games.get(piece.get('game_uuid') or ''),
        } for piece in pieces]}


def mine(user) -> dict:
    return _payload(db.session.get(MemberRoom, user.id), user)


def shelf_of_figures(user) -> list[dict]:
    """The finished games a figure can be made for."""
    return sorted(_cards(_games(user, _finished(user))).values(), key=lambda game: (game['name'] or '').casefold())


def save(user, body: dict) -> dict:
    pieces = body.get('pieces')
    if not isinstance(pieces, list) or len(pieces) > MAX_PIECES:
        raise RoomError(f'A room holds at most {MAX_PIECES} pieces')
    theme = body.get('theme') or ''
    if theme not in THEMES:
        raise RoomError('Unknown room')
    wanted = {str(piece.get('game_uuid')) for piece in pieces if isinstance(piece, dict) and piece.get('game_uuid')}
    games, finished = _games(user, wanted), _finished(user, wanted)
    kept = []
    for piece in pieces:
        if not isinstance(piece, dict) or piece.get('kind') not in KINDS:
            raise RoomError('Unknown piece')
        row = {'kind': piece['kind'], 'x': _number(piece.get('x'), -MAX_X, MAX_X),
               'z': _number(piece.get('z'), MIN_Z, MAX_Z), 'turn': _number(piece.get('turn', 0), -360, 360)}
        if piece['kind'] in GAME_KINDS:
            game_uuid = str(piece.get('game_uuid') or '')
            if game_uuid not in games:
                raise RoomError('That game is not in your library')
            if piece['kind'] == 'figure' and game_uuid not in finished:
                raise RoomError('A figure is for a game you have finished')
            row['game_uuid'] = game_uuid
        kept.append(row)
    db.session.merge(MemberRoom(user_id=user.id, theme=theme, pieces=kept,
                                open_to_friends=body.get('open_to_friends') is True))
    db.session.commit()
    return mine(user)


def friends(user) -> list[dict]:
    """Friends who opened their room."""
    rows = db.session.execute(
        select(User.id, User.name).join(MemberRoom, MemberRoom.user_id == User.id)
        .where(User.id.in_(accepted_friend_ids(user.id)), User.state.is_(True), MemberRoom.open_to_friends.is_(True))
        .order_by(User.name)).all()
    return [{'id': row.id, 'name': row.name} for row in rows]


def visit(user, owner_id: int) -> dict:
    owner = next((row for row in friends(user) if row['id'] == owner_id), None)
    if owner is None:
        raise LookupError('That room is not open to you')
    room = _payload(db.session.get(MemberRoom, owner_id), user)
    private = {uuid for _, uuid in pairs({owner_id})}
    return {'owner': owner, 'theme': room['theme'], 'pieces': [
        {**piece, 'game': None} if piece['game'] and piece['game']['uuid'] in private else piece
        for piece in room['pieces']]}
