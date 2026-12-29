"""Finding a game by what somebody half remembers: "90s platformer with a blue hedgehog on the Mega Drive".

The words are read here, with no outside service: an era, a system, how the
game looks, what kind it is. What is left is looked for in the descriptions.
Games that fit more of it come first, each with the reasons why.
"""
from __future__ import annotations

import math
import re
from datetime import datetime

from sqlalchemy import case, func, literal, or_, select
from sqlalchemy.orm import selectinload

from oneirodex.models import Game, GameMode, Genre, Library, PlayerPerspective, Theme
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.barcodes import _SYSTEMS

SHOWN = 24
MAX_WORDS = 12
MAX_TEXT = 500
#: Rows ranked at most. Those that fit the most clues are kept.
MAX_ROWS = 1500

_DECADES = {'seventies': 1970, 'eighties': 1980, 'nineties': 1990, 'noughties': 2000, 'two thousands': 2000}
#: What people say, and what the catalog calls it (compared without case).
_GENRES = {
    'platformer': 'platform', 'platforming': 'platform', 'jump and run': 'platform', 'jump n run': 'platform',
    'fps': 'shooter', 'shooting': 'shooter', 'shoot em up': 'shooter', 'shmup': 'shooter', 'shooter': 'shooter',
    'rpg': 'role-playing (rpg)', 'jrpg': 'role-playing (rpg)', 'role playing': 'role-playing (rpg)',
    'race': 'racing', 'racing': 'racing', 'driving': 'racing', 'cars': 'racing', 'karts': 'racing',
    'fighting': 'fighting', 'fighter': 'fighting', 'beat em up': "hack and slash/beat 'em up",
    'brawler': "hack and slash/beat 'em up", 'puzzle': 'puzzle', 'puzzles': 'puzzle', 'sport': 'sport',
    'sports': 'sport', 'football': 'sport', 'soccer': 'sport', 'basketball': 'sport', 'tennis': 'sport',
    'strategy': 'strategy', 'rts': 'real time strategy (rts)', 'turn based': 'turn-based strategy (tbs)',
    'point and click': 'point-and-click', 'simulator': 'simulator', 'simulation': 'simulator', 'sim': 'simulator',
    'management': 'simulator', 'rhythm': 'music', 'pinball': 'pinball', 'card game': 'card & board game',
    'board game': 'card & board game', 'visual novel': 'visual novel', 'quiz': 'quiz/trivia', 'arcade': 'arcade',
}
_THEMES = {
    'horror': 'horror', 'scary': 'horror', 'zombie': 'horror', 'zombies': 'horror', 'creepy': 'horror',
    'space': 'science fiction', 'aliens': 'science fiction', 'alien': 'science fiction', 'robots': 'science fiction',
    'sci fi': 'science fiction', 'futuristic': 'science fiction', 'dragon': 'fantasy', 'dragons': 'fantasy',
    'wizard': 'fantasy', 'magic': 'fantasy', 'knight': 'fantasy', 'fantasy': 'fantasy', 'medieval': 'fantasy',
    'war': 'warfare', 'soldier': 'warfare', 'soldiers': 'warfare', 'detective': 'mystery', 'murder': 'mystery',
    'mystery': 'mystery', 'stealth': 'stealth', 'sneaking': 'stealth', 'funny': 'comedy', 'survival': 'survival',
    'open world': 'open world', 'sandbox': 'sandbox', 'kids': 'kids', 'educational': 'educational',
    'history': 'historical', 'historical': 'historical', 'party': 'party', 'business': 'business',
}
_VIEWS = {
    'first person': 'first person', 'third person': 'third person', 'side scroller': 'side view',
    'side scrolling': 'side view', 'sidescroller': 'side view', 'sidescrolling': 'side view', '2d': 'side view',
    'from the side': 'side view', 'top down': 'bird view / isometric', 'from above': 'bird view / isometric',
    'isometric': 'bird view / isometric', 'text based': 'text', 'text adventure': 'text', 'vr': 'virtual reality',
}
_MODES = {
    'co op': 'co-operative', 'coop': 'co-operative', 'together': 'co-operative', 'split screen': 'split screen',
    'two player': 'multiplayer', 'two players': 'multiplayer', 'multiplayer': 'multiplayer', 'online': 'multiplayer',
    'mmo': 'massively multiplayer online (mmo)', 'battle royale': 'battle royale',
}
_STOP = set('''a an and any are as at be been before black but by called can character characters could did do does
from game games get go had has have he her him his i im in into is it its itself kind like maybe me my name not of old
on one or our out over play played player playing plays really remember she so some something somewhere sort sorta
that the their them then there these they thing think this those to type up video was way we were what when where
which while who with would you your about around old think thought used youd main guy were'''.split())


def _compile(words) -> re.Pattern:
    return re.compile(r'\b(' + '|'.join(re.escape(word) for word in sorted(words, key=len, reverse=True)) + r')\b')


_FIND = {'genres': (_compile(_GENRES), _GENRES), 'themes': (_compile(_THEMES), _THEMES),
         'views': (_compile(_VIEWS), _VIEWS), 'modes': (_compile(_MODES), _MODES)}
_SYSTEM_WORDS = dict(_SYSTEMS)
_SYSTEM = _compile(_SYSTEM_WORDS)


def _era(text: str) -> tuple[tuple[int, int, str] | None, str]:
    """The years somebody means, and the text without them."""
    match = re.search(r'\b(19[789]\d|20[0-4]\d)\b(?!s)', text)
    if match:
        year = int(match[1])
        # People are off by a year or two.
        return (year - 2, year + 2, f'around {year}'), text.replace(match[0], ' ')
    match = re.search(r'\b(early|mid|late)?\s*(?:19|20)?([0-9]0)s\b', text)
    start = None
    if match:
        decade = int(match[2])
        start, part = (1900 if decade >= 70 else 2000) + decade, match[1]
    else:
        match = re.search(r'\b(early|mid|late)?\s*(' + '|'.join(_DECADES) + r')\b', text)
        if match:
            start, part = _DECADES[match[2]], match[1]
    if start is None:
        return None, text
    low, high = {'early': (0, 4), 'mid': (3, 7), 'late': (5, 9)}.get(part, (0, 9))
    said = f"from the {part + ' ' if part else ''}{str(start)[2:] if start < 2000 else start}s"
    return (start + low, start + high, said), text.replace(match[0], ' ')


def read(text: str) -> dict:
    """What the sentence says, clue by clue."""
    text = re.sub(r"[‘’'`]", '', str(text or '')[:MAX_TEXT].lower())
    era, text = _era(re.sub(r'[^\w\s]', ' ', text))
    text = ' '.join(text.split())
    clues: dict = {'era': era, 'systems': []}
    for match in _SYSTEM.finditer(text):
        if _SYSTEM_WORDS[match[1]] not in clues['systems']:
            clues['systems'].append(_SYSTEM_WORDS[match[1]])
    text = _SYSTEM.sub(' ', text)
    left = text
    for key, (pattern, names) in _FIND.items():
        clues[key] = list(dict.fromkeys(names[match[1]] for match in pattern.finditer(text)))
        # "dragon" says fantasy, and may well be in the description too.
        left = re.sub(pattern, lambda match: match[0] if ' ' not in match[0] and key == 'themes' else ' ', left)
    clues['words'] = [word for word in dict.fromkeys(left.split())
                      if word not in _STOP and len(word) > 2 and not word.isdecimal()][:MAX_WORDS]
    return clues


def find(user, text: str) -> dict:
    from oneirodex.utils.cover_url import game_cover_urls
    from oneirodex.utils.library_acl import apply_game_access_filters

    clues = read(text)
    if not any(clues.values()):
        raise ValueError('Tell a little more: when you played it, on what, what it looked like, what happened')
    words = func.to_tsvector('english', func.concat_ws(' ', Game.name, Game.summary, Game.storyline))
    hits = [(word, words.bool_op('@@')(func.plainto_tsquery('english', word))) for word in clues['words']]
    conditions = [(('word', word), hit) for word, hit in hits]
    if clues['era']:
        low, high, _ = clues['era']
        conditions.append((('era', ''), Game.first_release_date.between(
            datetime(low, 1, 1), datetime(high, 12, 31, 23, 59))))
    if clues['systems']:
        conditions.append((('system', ''), Library.platform.in_(clues['systems'])))
    for key, relation, model in (('genres', Game.genres, Genre), ('themes', Game.themes, Theme),
                                 ('views', Game.player_perspectives, PlayerPerspective),
                                 ('modes', Game.game_modes, GameMode)):
        conditions.extend(((key, name), relation.any(func.lower(model.name) == name)) for name in clues[key])
    marks = [func.coalesce(case((condition, 1), else_=0), 0).label(f'c{at}')
             for at, (_, condition) in enumerate(conditions)]
    query = apply_game_access_filters(
        select(Game.id, *marks).join(Library, Game.library_uuid == Library.uuid)
        .where(Game.item_kind == 'game', or_(*(condition for _, condition in conditions))), user)
    rows = db.session.execute(query.order_by(sum(marks, literal(0)).desc(), Game.id).limit(MAX_ROWS)).all()
    if not rows:
        return {'understood': _said(clues), 'games': []}
    # A word that few games mention says more than one that most of them do.
    weights = []
    for at, ((kind, _), _condition) in enumerate(conditions):
        rare = 1 + math.log(len(rows) / (1 + sum(row[at + 1] for row in rows)) + 1)
        weights.append(rare * {'word': 1.5, 'era': 1.5, 'system': 2.0}.get(kind, 1.0))
    ranked = sorted(rows, key=lambda row: (-sum(weight * row[at + 1] for at, weight in enumerate(weights)), row[0]))
    best = ranked[:SHOWN]
    games = {game.id: game for game in db.session.execute(
        select(Game).options(selectinload(Game.library)).where(Game.id.in_([row[0] for row in best]))).scalars()}
    covers = game_cover_urls(games.values())
    found = []
    for row in best:
        game = games[row[0]]
        why = [_reason(key, clues, game) for at, (key, _) in enumerate(conditions) if row[at + 1]]
        found.append({
            'uuid': game.uuid, 'name': game.name, 'cover_url': covers.get(game.uuid),
            'year': game.first_release_date.year if game.first_release_date else None,
            'system': game.library.platform.value if game.library and game.library.platform else None,
            'summary': (game.summary or '')[:240] or None, 'why': why, 'fits': len(why), 'of': len(conditions)})
    return {'understood': _said(clues), 'games': found}


def _reason(key: tuple[str, str], clues: dict, game: Game) -> str:
    kind, name = key
    if kind == 'era':
        return clues['era'][2]
    if kind == 'system':
        return game.library.platform.value
    return f'mentions “{name}”' if kind == 'word' else _nice(name)


def _nice(name: str) -> str:
    return name[:1].upper() + name[1:]


def _said(clues: dict) -> list[str]:
    """How the sentence was read, so that a wrong guess shows."""
    said = [clues['era'][2]] if clues['era'] else []
    said += [platform.value for platform in clues['systems']]
    said += [_nice(name) for key in ('genres', 'themes', 'views', 'modes') for name in clues[key]]
    return said + [f'“{word}”' for word in clues['words']]
