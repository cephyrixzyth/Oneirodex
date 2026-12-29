"""Tournaments for a night: a knockout, a double knockout, or a league.

The bracket is never stored. It is worked out each time from the entrants and
the results that were reported, so correcting an early result also takes back
every later one that depended on it.
"""
from __future__ import annotations

import random
from datetime import datetime, timezone

from sqlalchemy import select

from oneirodex.models import Game, Tournament
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import household

KINDS = ('knockout', 'double', 'league')
MAX_ENTRANTS = 32
MAX_LEAGUE = 12
MAX_SCORE = 999_999_999
SHOWN = 60
#: A side with nobody in it: whoever stands opposite goes through.
BYE = -1


def _seeds(size: int) -> list[int]:
    """Bracket order in which the best two can only meet at the end: 0, 7, 3, 4, 1, 6, 2, 5."""
    order = [0]
    while len(order) < size:
        order = [seat for seed in order for seat in (seed, 2 * len(order) - 1 - seed)]
    return order


def _match(key: str, stage: str) -> dict:
    return {'id': key, 'stage': stage, 'sides': [None, None], 'score': None, 'winner': None,
            'win_to': None, 'lose_to': None}


def _knockout(count: int, extra: bool, double: bool) -> list[dict]:
    size = 2
    while size < count:
        size *= 2
    rounds = size.bit_length() - 1
    seats = [seed if seed < count else BYE for seed in _seeds(size)]
    names = {1: 'Final', 2: 'Semi-finals', 4: 'Quarter-finals'}
    upper: list[list[dict]] = []
    for number in range(rounds):
        games = size >> (number + 1)
        stage = names.get(games, f'Round {number + 1}')
        if double:
            stage = 'Winners’ final' if games == 1 else f'Winners, round {number + 1}'
        upper.append([_match(f'w{number + 1}-{at + 1}', stage) for at in range(games)])
    for at, match in enumerate(upper[0]):
        match['sides'] = [seats[2 * at], seats[2 * at + 1]]
    for number in range(rounds - 1):
        for at, match in enumerate(upper[number]):
            match['win_to'] = (upper[number + 1][at // 2]['id'], at % 2)
    matches = [match for games in upper for match in games]
    if not double:
        if extra and rounds > 1:
            third = _match('third', 'Third place')
            for at, match in enumerate(upper[-2]):
                match['lose_to'] = ('third', at)
            matches.insert(-1, third)
        return matches

    final = _match('final', 'Grand final')
    upper[-1][0]['win_to'] = ('final', 0)
    lower: list[list[dict]] = []
    # One round of everybody who just lost, then one where they meet the next losers.
    for number in range(1, rounds):
        games = size >> (number + 1)
        for _ in range(2):
            index = len(lower) + 1
            lower.append([_match(f'l{index}-{at + 1}', f'Second chance, round {index}') for at in range(games)])
    if lower:
        for at, match in enumerate(upper[0]):
            match['lose_to'] = (lower[0][at // 2]['id'], at % 2)
        for number in range(1, rounds):
            meeting = lower[2 * number - 1]
            for at, match in enumerate(upper[number]):
                # Turned round, so that two people do not meet again straight away.
                match['lose_to'] = (meeting[len(meeting) - 1 - at]['id'], 1)
        for index, games in enumerate(lower[:-1]):
            for at, match in enumerate(games):
                following = lower[index + 1]
                match['win_to'] = ((following[at]['id'], 0) if index % 2 == 0
                                   else (following[at // 2]['id'], at % 2))
        lower[-1][0]['win_to'] = ('final', 1)
    else:
        upper[0][0]['lose_to'] = ('final', 1)
    return [*matches, *(match for games in lower for match in games), final]


def _league(count: int, twice: bool) -> list[dict]:
    seats = list(range(count)) + ([BYE] if count % 2 else [])
    matches = []
    days = len(seats) - 1
    for leg in range(2 if twice else 1):
        for day in range(days):
            for at in range(len(seats) // 2):
                left, right = seats[at], seats[-1 - at]
                if BYE in (left, right):
                    continue
                number = leg * days + day + 1
                match = _match(f'r{number}-{at + 1}', f'Round {number}')
                match['sides'] = [right, left] if (leg + (day if at == 0 else 0)) % 2 else [left, right]
                matches.append(match)
            seats = [seats[0], seats[-1], *seats[1:-1]]
    return matches


def bracket(kind: str, extra: bool, count: int, results: dict) -> list[dict]:
    """Every match, with whoever is known to be in it and the results that still apply."""
    matches = _league(count, extra) if kind == 'league' else _knockout(count, extra, kind == 'double')
    by_id = {match['id']: match for match in matches}

    def send(to, who):
        if to:
            by_id[to[0]]['sides'][to[1]] = who

    # Later matches always come after the ones that feed them, except across the
    # two halves of a double knockout, so go round until nothing moves.
    settled: set[str] = set()
    moved = True
    while moved:
        moved = False
        for match in matches:
            left, right = match['sides']
            if match['id'] in settled or left is None or right is None:
                continue
            if BYE in (left, right):
                match['winner'] = right if left == BYE else left
                loser = BYE
            else:
                said = results.get(match['id'])
                if not said or said['sides'] != [left, right]:
                    continue
                match['score'], match['winner'] = said['score'], said['winner']
                loser = None if said['winner'] is None else right if said['winner'] == left else left
            settled.add(match['id'])
            moved = True
            send(match['win_to'], match['winner'])
            send(match['lose_to'], loser)
    return matches


def standings(count: int, matches: list[dict]) -> list[dict]:
    rows = [{'entrant': index, 'played': 0, 'won': 0, 'drawn': 0, 'lost': 0, 'scored': 0, 'against': 0, 'points': 0}
            for index in range(count)]
    for match in matches:
        if match['score'] is None:
            continue
        for side in (0, 1):
            row = rows[match['sides'][side]]
            row['played'] += 1
            row['scored'] += match['score'][side]
            row['against'] += match['score'][1 - side]
            result = ('drawn' if match['winner'] is None else
                      'won' if match['winner'] == match['sides'][side] else 'lost')
            row[result] += 1
            row['points'] += {'won': 3, 'drawn': 1, 'lost': 0}[result]
    return sorted(rows, key=lambda row: (-row['points'], row['against'] - row['scored'], -row['scored'],
                                         row['entrant']))


def _champion(kind: str, count: int, matches: list[dict]) -> int | None:
    if kind == 'league':
        if any(match['score'] is None for match in matches):
            return None
        table = standings(count, matches)
        first, second = table[0], table[1]
        level = all(first[key] == second[key] for key in ('points', 'scored', 'against'))
        return None if level else first['entrant']
    return matches[-1]['winner']


def _done(kind: str, matches: list[dict]) -> bool:
    if kind == 'league':
        return all(match['score'] is not None for match in matches)
    return all(match['winner'] is not None for match in matches)


# -- what members do ---------------------------------------------------------

def _entrants(user, value) -> list[dict]:
    if not isinstance(value, list):
        raise ValueError('Say who is playing')
    allowed = {row.id for row in household.people(user)} | {user.id}
    found: list[dict] = []
    for row in value:
        if not isinstance(row, dict):
            raise ValueError('Say who is playing')
        member = row.get('user_id')
        if member is not None and (type(member) is not int or member not in allowed):
            raise ValueError('One of these people cannot be added')
        name = household.names([member]).get(member) if member else ' '.join(str(row.get('name') or '').split())[:60]
        if not name:
            continue
        if any(name.casefold() == other['name'].casefold() for other in found):
            raise ValueError(f'{name} is on the list twice')
        found.append({'name': name, 'user_id': member})
    return found


def _game(user, uuid) -> Game | None:
    from oneirodex.utils.library_acl import user_can_access_game

    if not uuid:
        return None
    game = db.session.execute(select(Game).filter_by(uuid=str(uuid))).scalars().first()
    if game is None or not user_can_access_game(user, game):
        raise LookupError('Game not found')
    return game


def create(user, fields: dict, *, rng: random.Random | None = None) -> dict:
    kind = fields.get('kind')
    if kind not in KINDS:
        raise ValueError('Choose a kind of tournament')
    entrants = _entrants(user, fields.get('entrants'))
    most = MAX_LEAGUE if kind == 'league' else MAX_ENTRANTS
    least = 3 if kind == 'double' else 2
    if not least <= len(entrants) <= most:
        raise ValueError(f'This kind is for {least} to {most} people or teams')
    if fields.get('shuffle') is True:
        (rng or random.SystemRandom()).shuffle(entrants)
    game = _game(user, fields.get('game_uuid'))
    row = Tournament(host_id=user.id, title=' '.join(str(fields.get('title') or '').split())[:120] or 'Tournament',
                     kind=kind, extra=fields.get('extra') is True, game_uuid=game.uuid if game else None,
                     entrants=entrants, results={})
    db.session.add(row)
    db.session.commit()
    _tell(row, user, f'You are in a tournament: {row.title}')
    return view(user, row.id)


def _tell(row: Tournament, by, title: str) -> None:
    from oneirodex.utils.notifications import notify_user

    link = f'/tournaments/{row.id}'
    for user_id in sorted({entry['user_id'] for entry in row.entrants if entry['user_id']} - {by.id}):
        notify_user(user_id, kind='tournament', title=title, link=link, actor_user_id=by.id)


def _find(tournament_id: int, *, lock: bool = False) -> Tournament:
    query = select(Tournament).filter_by(id=tournament_id)
    row = db.session.execute(query.with_for_update() if lock else query).scalars().first()
    if row is None:
        raise LookupError('Tournament not found')
    return row


def may_report(user, row: Tournament) -> bool:
    from oneirodex.utils.role_catalog import normalize_role

    return (row.host_id == user.id or normalize_role(user.role) == 'admin'
            or any(entry['user_id'] == user.id for entry in row.entrants))


def _whole(value) -> int:
    if type(value) is not int or not 0 <= value <= MAX_SCORE:
        raise ValueError('Fill in both scores as whole numbers')
    return value


def report(user, tournament_id: int, match_id: str, fields: dict) -> dict:
    """Keep a result, or take one back with ``score: null``."""
    row = _find(tournament_id, lock=True)
    if not may_report(user, row):
        raise ValueError('Only the host and the people playing can report results')
    match = next((match for match in bracket(row.kind, row.extra, len(row.entrants), row.results)
                  if match['id'] == match_id), None)
    if match is None:
        raise LookupError('Match not found')
    left, right = match['sides']
    if None in (left, right) or BYE in (left, right):
        raise ValueError('This match has nobody to play yet')
    results = dict(row.results)
    if fields.get('score') is None and fields.get('winner') is None:
        results.pop(match_id, None)
    else:
        score = fields.get('score') or [int(fields.get('winner') == left), int(fields.get('winner') == right)]
        if not isinstance(score, list) or len(score) != 2:
            raise ValueError('Fill in both scores as whole numbers')
        score = [_whole(value) for value in score]
        winner = None if score[0] == score[1] else left if score[0] > score[1] else right
        # Level after the match, but somebody won it: penalties, a coin.
        if winner is None and fields.get('winner') in (left, right):
            winner = fields['winner']
        if winner is None and row.kind != 'league':
            raise ValueError('Somebody has to win. Choose who went through')
        results[match_id] = {'sides': [left, right], 'score': score, 'winner': winner}
    # Later results that no longer apply go too.
    matches = bracket(row.kind, row.extra, len(row.entrants), results)
    row.results = {key: results[key] for key in results
                   if any(match['id'] == key and match['score'] is not None for match in matches)}
    done = _done(row.kind, matches)
    ended = done and row.finished_at is None
    row.finished_at = (row.finished_at or datetime.now(timezone.utc)) if done else None
    champion = _champion(row.kind, len(row.entrants), matches)
    db.session.commit()
    if ended and champion is not None:
        _tell(row, user, f"{row.entrants[champion]['name']} won {row.title}")
    return view(user, row.id)


def remove(user, tournament_id: int) -> None:
    from oneirodex.utils.role_catalog import normalize_role

    row = _find(tournament_id)
    if row.host_id != user.id and normalize_role(user.role) != 'admin':
        raise ValueError('Only the host can do that')
    db.session.delete(row)
    db.session.commit()


def _head(user, row: Tournament, games: dict, hosts: dict, matches: list[dict]) -> dict:
    champion = _champion(row.kind, len(row.entrants), matches)
    playable = [match for match in matches if BYE not in match['sides']]
    return {
        'id': row.id, 'title': row.title, 'kind': row.kind, 'extra': row.extra,
        'host': hosts.get(row.host_id), 'hosting': row.host_id == user.id,
        'game': games.get(row.game_uuid), 'entrants': [entry['name'] for entry in row.entrants],
        'created_at': row.created_at.isoformat(), 'finished': row.finished_at is not None,
        'champion': row.entrants[champion]['name'] if champion is not None else None,
        'played': sum(1 for match in playable if match['score'] is not None), 'matches_total': len(playable),
    }


def _games(user, uuids) -> dict[str, dict]:
    from oneirodex.utils.cover_url import game_cover_urls
    from oneirodex.utils.library_acl import apply_game_access_filters

    uuids = {uuid for uuid in uuids if uuid}
    if not uuids:
        return {}
    games = list(db.session.execute(
        apply_game_access_filters(select(Game).where(Game.uuid.in_(uuids)), user)).scalars())
    covers = game_cover_urls(games)
    return {game.uuid: {'uuid': game.uuid, 'name': game.name, 'cover_url': covers.get(game.uuid)} for game in games}


def listing(user) -> list[dict]:
    rows = list(db.session.execute(
        select(Tournament).order_by(Tournament.finished_at.is_not(None), Tournament.id.desc()).limit(SHOWN)).scalars())
    games = _games(user, [row.game_uuid for row in rows])
    hosts = household.names([row.host_id for row in rows])
    return [_head(user, row, games, hosts, bracket(row.kind, row.extra, len(row.entrants), row.results))
            for row in rows]


def view(user, tournament_id: int) -> dict:
    row = _find(tournament_id)
    matches = bracket(row.kind, row.extra, len(row.entrants), row.results)
    head = _head(user, row, _games(user, [row.game_uuid]), household.names([row.host_id]), matches)
    stages: list[dict] = []
    for match in matches:
        if BYE in match['sides']:
            continue
        if not stages or stages[-1]['name'] != match['stage']:
            stages.append({'name': match['stage'], 'matches': []})
        stages[-1]['matches'].append({key: match[key] for key in ('id', 'sides', 'score', 'winner')})
    return {**head, 'can_report': may_report(user, row), 'stages': stages,
            'standings': standings(len(row.entrants), matches) if row.kind == 'league' else None}
