"""The household's board games: who has what, how often it is played, and what fits tonight."""
from __future__ import annotations

import math
import re
from datetime import date, timedelta

from sqlalchemy import select

from oneirodex.models import BoardGame, BoardGamePlay
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import household, sheets
from oneirodex.utils.role_catalog import role_at_least

MAX_GAMES = 2000
MAX_PLAYERS = 30
PLAYS_SHOWN = 50


def text(value, limit: int) -> str | None:
    return ' '.join(str(value or '').split())[:limit] or None


def whole(value, name: str, low: int, high: int) -> int | None:
    if value in (None, ''):
        return None
    if isinstance(value, bool) or not re.fullmatch(r'\d{1,6}', str(value)) or not low <= int(value) <= high:
        raise ValueError(f'{name} is a number from {low} to {high}')
    return int(value)


def day(value) -> date:
    """A day as the browser writes it. The browser may be a time zone ahead of the server."""
    try:
        found = date.fromisoformat(str(value or ''))
    except ValueError:
        raise ValueError('Choose a day') from None
    if not date(1950, 1, 1) <= found <= date.today() + timedelta(days=1):
        raise ValueError('Choose a day that is not in the future')
    return found


def _apply(row: BoardGame, fields: dict) -> None:
    if 'name' in fields or row.name is None:
        row.name = text(fields.get('name'), 200)
        if not row.name:
            raise ValueError('Give the game a name')
    for key, name, low, high in (('year', 'Year', 1, 2100), ('min_players', 'Fewest players', 1, 99),
                                 ('max_players', 'Most players', 1, 99), ('minutes', 'Minutes', 1, 6000)):
        if key in fields:
            setattr(row, key, whole(fields[key], name, low, high))
    if row.min_players and row.max_players and row.min_players > row.max_players:
        raise ValueError('The fewest players cannot be more than the most')
    if 'note' in fields:
        row.note = text(fields['note'], 500)


def _own(user, game_id: int) -> BoardGame:
    row = db.session.get(BoardGame, game_id)
    if row is None:
        raise LookupError('Board game not found')
    if row.user_id != user.id and not role_at_least(user.role, 'admin'):
        raise ValueError('Only whoever has this game can change it')
    return row


def _room(user, more: int = 1) -> None:
    if db.session.query(BoardGame.id).filter_by(user_id=user.id).count() + more > MAX_GAMES:
        raise ValueError(f'You can keep at most {MAX_GAMES} board games')


def add(user, fields: dict) -> dict:
    _room(user)
    row = BoardGame(user_id=user.id)
    _apply(row, fields)
    db.session.add(row)
    db.session.commit()
    return listing(user)


def change(user, game_id: int, fields: dict) -> dict:
    _apply(_own(user, game_id), fields)
    db.session.commit()
    return listing(user)


def remove(user, game_id: int) -> dict:
    db.session.delete(_own(user, game_id))
    db.session.commit()
    return listing(user)


# -- plays --------------------------------------------------------------------

def _players(value) -> list[dict]:
    if not isinstance(value, list) or len(value) > MAX_PLAYERS:
        raise ValueError(f'Name up to {MAX_PLAYERS} players')
    found = []
    for player in value:
        name = text(player.get('name'), 60) if isinstance(player, dict) else None
        if name:
            found.append({'name': name, 'score': text(player.get('score'), 20), 'won': player.get('won') is True})
    return found


def log(user, game_id: int, fields: dict) -> dict:
    if db.session.get(BoardGame, game_id) is None:
        raise LookupError('Board game not found')
    db.session.add(BoardGamePlay(
        board_game_id=game_id, user_id=user.id, played_on=day(fields.get('played_on')), times=1,
        minutes=whole(fields.get('minutes'), 'Minutes', 1, 6000), players=_players(fields.get('players') or []),
        note=text(fields.get('note'), 500)))
    db.session.commit()
    return plays(user, game_id)


def remove_play(user, play_id: int) -> dict:
    row = db.session.get(BoardGamePlay, play_id)
    if row is None:
        raise LookupError('Play not found')
    game_id = row.board_game_id
    if row.user_id != user.id:
        _own(user, game_id)
    db.session.delete(row)
    db.session.commit()
    return plays(user, game_id)


def plays(user, game_id: int) -> dict:
    game = db.session.get(BoardGame, game_id)
    if game is None:
        raise LookupError('Board game not found')
    keeper = game.user_id == user.id or role_at_least(user.role, 'admin')
    rows = db.session.execute(select(BoardGamePlay).filter_by(board_game_id=game_id)
                              .order_by(BoardGamePlay.played_on.desc(), BoardGamePlay.id.desc())).scalars().all()
    wins: dict[str, list[int]] = {}
    for row in rows:
        for player in row.players or []:
            tally = wins.setdefault(player['name'], [0, 0])
            tally[0] += 1
            tally[1] += bool(player['won'])
    return {
        'plays': [{'id': row.id, 'played_on': row.played_on.isoformat(), 'times': row.times, 'minutes': row.minutes,
                   'players': row.players or [], 'note': row.note,
                   'can_remove': keeper or row.user_id == user.id}
                  for row in rows[:PLAYS_SHOWN]],
        'players': [{'name': name, 'plays': played, 'wins': won} for name, (played, won) in
                    sorted(wins.items(), key=lambda item: (-item[1][1], -item[1][0], item[0].lower()))],
    }


# -- reading --------------------------------------------------------------------

def _h_index(counts) -> int:
    """The largest number n for which n games were each played n times or more."""
    return sum(count >= place for place, count in enumerate(sorted(counts, reverse=True), 1))


def listing(user) -> dict:
    rows = db.session.execute(select(BoardGame)).scalars().all()
    counts: dict[int, list] = {}
    names: set[str] = set()
    for game_id, times, on, players in db.session.execute(select(
            BoardGamePlay.board_game_id, BoardGamePlay.times, BoardGamePlay.played_on, BoardGamePlay.players)):
        tally = counts.setdefault(game_id, [0, None])
        tally[0] += times
        tally[1] = max(tally[1] or on, on)
        names.update(player['name'] for player in players or [])
    owners = household.names({row.user_id for row in rows})
    games = [{
        'id': row.id, 'name': row.name, 'year': row.year, 'min_players': row.min_players,
        'max_players': row.max_players, 'minutes': row.minutes, 'note': row.note, 'owner': owners.get(row.user_id),
        'mine': row.user_id == user.id, 'can_change': row.user_id == user.id or role_at_least(user.role, 'admin'),
        'plays': counts.get(row.id, [0])[0],
        'last_played_on': counts[row.id][1].isoformat() if row.id in counts else None,
    } for row in sorted(rows, key=lambda row: row.name.lower())]
    played = [game['plays'] for game in games if game['plays']]
    return {'games': games, 'players': sorted(names | set(owners.values()), key=str.lower)[:200],
            'totals': {'games': len(games), 'plays': sum(played), 'never': len(games) - len(played),
                       'h_index': _h_index(played)}}


# -- from a spreadsheet -----------------------------------------------------------

def _number(cell: str | None, high: int) -> int | None:
    try:
        value = math.floor(float(cell or ''))
    except (ValueError, OverflowError):
        return None
    return value if 1 <= value <= high else None


def import_sheet(user, body: dict) -> dict:
    """A CSV of board games. The file a BoardGameGeek collection exports has all of these columns."""
    names, rows = sheets.read(body.get('text'))
    pick = sheets.pick
    title = pick(names, 'objectname', 'name', 'title', 'game', 'board game')
    if title is None:
        raise ValueError('The file needs a column called "name"')
    own, count = pick(names, 'own', 'owned'), pick(names, 'numplays', 'plays', 'times played')
    columns = {'year': (pick(names, 'yearpublished', 'year', 'year published'), 2100),
               'min_players': (pick(names, 'minplayers', 'min players'), 99),
               'max_players': (pick(names, 'maxplayers', 'max players'), 99),
               'minutes': (pick(names, 'playingtime', 'maxplaytime', 'minutes', 'playing time'), 6000)}
    have = {name.lower() for name, in db.session.query(BoardGame.name).filter_by(user_id=user.id)}
    fresh, known = [], 0
    for row in rows:
        name = text(row.get(title), 200)
        if not name or (own and row.get(own) == '0'):
            continue
        if name.lower() in have:
            known += 1
            continue
        have.add(name.lower())
        fresh.append((BoardGame(user_id=user.id, name=name, **{
            key: _number(row.get(column), high) for key, (column, high) in columns.items() if column}),
            _number(row.get(count), 10000) if count else None))
    answer = {'games': [game.name for game, _count in fresh][:200], 'new': len(fresh), 'known': known}
    if body.get('apply') is not True or not fresh:
        return {**answer, 'applied': False}
    _room(user, len(fresh))
    db.session.add_all(game for game, _count in fresh)
    db.session.flush()
    db.session.add_all(BoardGamePlay(board_game_id=game.id, user_id=user.id, played_on=date.today(), times=times,
                                     players=[], note='From a file') for game, times in fresh if times)
    db.session.commit()
    return {**answer, 'applied': True}
