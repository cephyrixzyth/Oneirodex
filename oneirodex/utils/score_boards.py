"""Score boards per game: the household's best scores, and best times with their splits.

A board shows each person once, with their best result. Points count upwards;
times and "fewest" boards count downwards.
"""
from __future__ import annotations

from datetime import date

from sqlalchemy import select

from oneirodex.models import Game, GameScore
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import household
from oneirodex.utils.private_games import is_private, not_private

KINDS = ('score', 'time', 'low')
MAX_VALUE = 10 ** 15
#: A run of a hundred hours.
MAX_TIME = 100 * 3600 * 1000
MAX_SPLITS = 60
RECENT = 20


def _line(value, limit: int) -> str:
    return ' '.join(str(value or '').split())[:limit]


def _splits(value, total: int) -> list[dict] | None:
    if not value:
        return None
    if not isinstance(value, list) or len(value) > MAX_SPLITS:
        raise ValueError(f'A run has at most {MAX_SPLITS} splits')
    kept, before = [], 0
    for row in value:
        at = row.get('ms') if isinstance(row, dict) else None
        if type(at) is not int or not before <= at <= total:
            raise ValueError('The splits must follow each other and end within the run')
        kept.append({'name': _line(row.get('name'), 60) or f'Split {len(kept) + 1}', 'ms': at})
        before = at
    return kept


def _day(value) -> date:
    if not value:
        return date.today()
    try:
        day = date.fromisoformat(str(value))
    except ValueError:
        raise ValueError('Choose a date') from None
    # Tomorrow is allowed: it already is, somewhere.
    if (day - date.today()).days > 1:
        raise ValueError('Choose a date that has come')
    return day


def _better(kind: str, left: int, right: int) -> bool:
    return left > right if kind == 'score' else left < right


def _leader(game_uuid: str, kind: str, board: str) -> GameScore | None:
    order = GameScore.value.desc() if kind == 'score' else GameScore.value
    return db.session.execute(
        select(GameScore).where(GameScore.game_uuid == game_uuid, GameScore.kind == kind, GameScore.board == board,
                                not_private(GameScore.user_id, GameScore.game_uuid))
        .order_by(order, GameScore.id).limit(1)).scalars().first()


def add(user, game, fields: dict) -> dict:
    kind = fields.get('kind')
    if kind not in KINDS:
        raise ValueError('Choose a kind of board')
    value = fields.get('value')
    if type(value) is not int or not 0 <= value <= (MAX_TIME if kind == 'time' else MAX_VALUE) or (
            kind == 'time' and value == 0):
        raise ValueError('Fill in a time' if kind == 'time' else 'Fill in a whole number')
    board = _line(fields.get('board'), 60)
    # "Any%" and "any%" are one board: keep the spelling it already has.
    for (known,) in db.session.execute(
            select(GameScore.board).where(GameScore.game_uuid == game.uuid, GameScore.kind == kind).distinct()):
        if known.casefold() == board.casefold():
            board = known
    before = _leader(game.uuid, kind, board)
    beaten = before.user_id if before and _better(kind, value, before.value) else None
    db.session.add(GameScore(
        user_id=user.id, game_uuid=game.uuid, kind=kind, board=board, value=value,
        splits=_splits(fields.get('splits'), value) if kind == 'time' else None,
        note=_line(fields.get('note'), 200) or None, achieved_on=_day(fields.get('achieved_on'))))
    db.session.commit()
    if beaten and beaten != user.id and not is_private(user.id, game.uuid):
        from oneirodex.utils.notifications import notify_user

        where = f' ({board})' if board else ''
        notify_user(beaten, kind='score', title=f'{user.name} beat your record in {game.name}{where}',
                    link=f'/game_details/{game.uuid}#scores', actor_user_id=user.id)
    return boards(user, game)


def remove(user, score_id: int) -> str:
    row = db.session.get(GameScore, score_id)
    if row is None or row.user_id != user.id:
        raise LookupError('Score not found')
    uuid = row.game_uuid
    db.session.delete(row)
    db.session.commit()
    return uuid


def _row(row: GameScore, names: dict, me: int) -> dict:
    return {'id': row.id, 'name': names.get(row.user_id, ''), 'mine': row.user_id == me, 'value': row.value,
            'splits': row.splits, 'note': row.note, 'achieved_on': row.achieved_on.isoformat()}


def boards(user, game) -> dict:
    rows = list(db.session.execute(
        select(GameScore).where(GameScore.game_uuid == game.uuid).order_by(GameScore.id)).scalars())
    # My own private results stay on my own screen.
    from oneirodex.utils.private_games import pairs

    hidden = pairs({row.user_id for row in rows} - {user.id})
    rows = [row for row in rows if (row.user_id, row.game_uuid) not in hidden]
    names = household.names(row.user_id for row in rows)
    found: dict[tuple[str, str], list[GameScore]] = {}
    for row in rows:
        found.setdefault((row.kind, row.board), []).append(row)
    out = []
    for (kind, board), entries in sorted(found.items(), key=lambda item: (KINDS.index(item[0][0]), item[0][1])):
        entries.sort(key=lambda row: (-row.value if kind == 'score' else row.value, row.id))
        best, seen = [], set()
        for row in entries:
            if row.user_id not in seen:
                seen.add(row.user_id)
                best.append(row)
        mine = [row for row in entries if row.user_id == user.id]
        out.append({'kind': kind, 'board': board, 'best': [_row(row, names, user.id) for row in best],
                    'mine': [_row(row, names, user.id) for row in sorted(mine, key=lambda row: -row.id)]})
    return {'boards': out, 'private': is_private(user.id, game.uuid)}


def recent(user) -> list[dict]:
    """The latest results of the household, in games this member can open."""
    from oneirodex.utils.library_acl import apply_game_access_filters

    query = apply_game_access_filters(
        select(GameScore, Game).join(Game, Game.uuid == GameScore.game_uuid)
        .where(not_private(GameScore.user_id, GameScore.game_uuid)), user)
    rows = db.session.execute(query.order_by(GameScore.id.desc()).limit(RECENT)).all()
    names = household.names(score.user_id for score, _ in rows)
    leaders = {(score.game_uuid, score.kind, score.board) for score, _ in rows}
    first = {key: getattr(_leader(*key), 'id', None) for key in leaders}
    return [{**_row(score, names, user.id), 'kind': score.kind, 'board': score.board,
             'record': first[(score.game_uuid, score.kind, score.board)] == score.id,
             'game': {'uuid': game.uuid, 'name': game.name}} for score, game in rows]
