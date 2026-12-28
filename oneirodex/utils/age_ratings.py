"""Age ratings from IGDB and Steam, and the child-account age limit (INSP-17).

Ratings are stored as plain board labels ("PEGI 12", "ESRB T", "Steam 18+")
plus one number, ``Game.age_rating_years``: the *strictest* minimum age any
board gives the game. A child account with an age limit sees a game only when
that number is at or below the limit; games nobody has rated stay visible
unless the admin also hides unrated games for that child.

Nothing here guesses. A board or rating we do not recognize contributes no
age, and a game whose ratings were never fetched keeps ``age_ratings = None``
so a backfill can find it.
"""

from __future__ import annotations

import logging
from typing import Iterable

logger = logging.getLogger(__name__)

IGDB_AGE_RATINGS_URL = 'https://api.igdb.com/v4/age_ratings'

# Minimum age per board label. ESRB E and similar "everyone" ratings count as
# the youngest age the board itself names, never as "no limit".
_AGES: dict[str, int] = {
    # ESRB
    'ESRB EC': 3, 'ESRB E': 6, 'ESRB E10': 10, 'ESRB E10+': 10, 'ESRB T': 13,
    'ESRB M': 17, 'ESRB AO': 18,
    # PEGI
    'PEGI 3': 3, 'PEGI 7': 7, 'PEGI 12': 12, 'PEGI 16': 16, 'PEGI 18': 18,
    # CERO
    'CERO A': 0, 'CERO B': 12, 'CERO C': 15, 'CERO D': 17, 'CERO Z': 18,
    # USK
    'USK 0': 0, 'USK 6': 6, 'USK 12': 12, 'USK 16': 16, 'USK 18': 18,
    # GRAC (Korea)
    'GRAC ALL': 0, 'GRAC 12': 12, 'GRAC 15': 15, 'GRAC 18': 18,
    # ClassInd (Brazil)
    'CLASS_IND L': 0, 'CLASS_IND 10': 10, 'CLASS_IND 12': 12, 'CLASS_IND 14': 14,
    'CLASS_IND 16': 16, 'CLASS_IND 18': 18,
    # ACB (Australia)
    'ACB G': 0, 'ACB PG': 8, 'ACB M': 15, 'ACB MA15': 15, 'ACB R18': 18, 'ACB RC': 18,
}

# IGDB's legacy enums (age_rating.category / age_rating.rating), still returned
# for older rows.
_LEGACY_BOARD = {1: 'ESRB', 2: 'PEGI', 3: 'CERO', 4: 'USK', 5: 'GRAC', 6: 'CLASS_IND', 7: 'ACB'}
_LEGACY_RATING = {
    1: 'PEGI 3', 2: 'PEGI 7', 3: 'PEGI 12', 4: 'PEGI 16', 5: 'PEGI 18',
    6: 'ESRB RP', 7: 'ESRB EC', 8: 'ESRB E', 9: 'ESRB E10', 10: 'ESRB T', 11: 'ESRB M', 12: 'ESRB AO',
    13: 'CERO A', 14: 'CERO B', 15: 'CERO C', 16: 'CERO D', 17: 'CERO Z',
    18: 'USK 0', 19: 'USK 6', 20: 'USK 12', 21: 'USK 16', 22: 'USK 18',
    23: 'GRAC ALL', 24: 'GRAC 12', 25: 'GRAC 15', 26: 'GRAC 18', 27: 'GRAC TESTING',
    28: 'CLASS_IND L', 29: 'CLASS_IND 10', 30: 'CLASS_IND 12', 31: 'CLASS_IND 14',
    32: 'CLASS_IND 16', 33: 'CLASS_IND 18',
    34: 'ACB G', 35: 'ACB PG', 36: 'ACB M', 37: 'ACB MA15', 38: 'ACB R18', 39: 'ACB RC',
}
# IGDB's current rating_category names spell numbers as words.
_WORDS = {
    'ZERO': '0', 'THREE': '3', 'SIX': '6', 'SEVEN': '7', 'TEN': '10', 'TWELVE': '12',
    'FOURTEEN': '14', 'FIFTEEN': '15', 'SIXTEEN': '16', 'EIGHTEEN': '18',
}
_BOARD_ALIASES = {'CLASSIND': 'CLASS_IND', 'CLASS IND': 'CLASS_IND'}


def _normalize_board(name: str) -> str:
    text = ' '.join(str(name or '').upper().replace('-', ' ').split())
    return _BOARD_ALIASES.get(text, text.replace(' ', '_'))


def _normalize_rating(board: str, rating: str) -> str:
    text = str(rating or '').strip().upper().replace('_', ' ')
    # "PEGI_12", "ESRB_E10", "CLASS_IND_L": drop a repeated board prefix.
    for prefix in (board, board.replace('_', ' ')):
        if text.startswith(prefix + ' '):
            text = text[len(prefix) + 1:]
    text = _WORDS.get(text, text)
    if board == 'ESRB' and text in ('E10', 'E10+'):
        text = 'E10'
    if board == 'GRAC' and text in ('ALL', 'ALL AGES'):
        text = 'ALL'
    return f'{board} {text}'.strip()


def label_age(label: str) -> int | None:
    """Minimum age for one label, or None when the label carries none (RP, unknown)."""
    if not label:
        return None
    text = label.strip()
    if text.upper().startswith('STEAM '):
        try:
            return max(0, min(int(text[6:].rstrip('+').strip()), 21))
        except ValueError:
            return None
    return _AGES.get(text.upper())


def strictest_age(labels: Iterable[str]) -> int | None:
    ages = [age for age in (label_age(label) for label in labels) if age is not None]
    return max(ages) if ages else None


def labels_from_igdb(rows) -> list[str]:
    """Board labels from an IGDB ``age_ratings`` response (current or legacy shape)."""
    labels: list[str] = []
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        label = None
        org = row.get('organization')
        category = row.get('rating_category')
        if isinstance(org, dict) and isinstance(category, dict):
            board = _normalize_board(org.get('name') or '')
            rating = category.get('rating') or ''
            if board and rating:
                label = _normalize_rating(board, str(rating))
        if label is None:
            try:
                label = _LEGACY_RATING.get(int(row.get('rating')))
            except (TypeError, ValueError):
                label = None
        if label and label not in labels:
            labels.append(label)
    return labels


def apply_age_ratings(game, labels: Iterable[str]) -> bool:
    """Merge ``labels`` into the game; True when anything changed."""
    current = list(getattr(game, 'age_ratings', None) or [])
    merged = sorted({*current, *[label for label in labels if label]})
    years = strictest_age(merged)
    changed = merged != current or getattr(game, 'age_ratings', None) is None
    changed = changed or years != getattr(game, 'age_rating_years', None)
    game.age_ratings = merged
    game.age_rating_years = years
    return changed


def fetch_igdb_age_rating_rows(igdb_id) -> list[dict] | None:
    """What IGDB has on ratings for a game id; None when IGDB could not be asked."""
    from oneirodex.utils.igdb_api import make_igdb_api_request

    try:
        numeric = int(igdb_id)
    except (TypeError, ValueError):
        return None
    if numeric <= 0 or numeric >= 2000000420:
        return []
    query = (
        'fields rating, category, organization.name, rating_category.rating, '
        'rating_content_descriptions.description; '
        f'where game = {numeric}; limit 50;'
    )
    try:
        response = make_igdb_api_request(IGDB_AGE_RATINGS_URL, query)
        if isinstance(response, dict) and 'error' in response:
            # Older IGDB schema without organization/rating_category.
            response = make_igdb_api_request(
                IGDB_AGE_RATINGS_URL, f'fields rating, category; where game = {numeric}; limit 50;'
            )
    except Exception as exc:  # noqa: BLE001
        logger.warning('age_ratings: IGDB lookup failed for %s: %s', numeric, exc)
        return None
    if isinstance(response, dict):
        return None
    return response if isinstance(response, list) else []


def refresh_game_age_ratings(game) -> bool:
    """Fetch and store IGDB ratings for one game; False when IGDB could not be asked."""
    from oneirodex.utils import content_topics

    rows = fetch_igdb_age_rating_rows(getattr(game, 'igdb_id', None))
    if rows is None:
        return False
    apply_age_ratings(game, labels_from_igdb(rows))
    content_topics.add_topics(game, content_topics.from_igdb(rows))
    return True


def _unchecked(game):
    """IGDB knows this game, but was never asked for its ratings and what they are for."""
    from sqlalchemy import and_, or_

    return and_(or_(game.age_ratings.is_(None), game.content_topics.is_(None)),
                game.igdb_id.isnot(None), game.igdb_id < 2000000420)


def age_rating_status() -> dict:
    """How many games have an age, were checked without one, or were never checked."""
    from sqlalchemy import func, select

    from oneirodex.models import Game
    from oneirodex.runtime_native.db_session import native_db as db

    def count(*where):
        return int(db.session.execute(select(func.count(Game.id)).where(*where)).scalar_one())

    return {
        'rated': count(Game.age_rating_years.isnot(None)),
        'unrated': count(Game.age_rating_years.is_(None), Game.age_ratings.isnot(None)),
        'unchecked': count(
            _unchecked(Game),
        ),
    }


def backfill_age_ratings(limit: int = 50) -> dict:
    """Look up ratings for IGDB-matched games never checked; commits per batch."""
    from sqlalchemy import func, select

    from oneirodex.models import Game
    from oneirodex.runtime_native.db_session import native_db as db

    limit = max(1, min(int(limit or 50), 200))
    games = db.session.execute(
        select(Game)
        .where(_unchecked(Game))
        .order_by(Game.id)
        .limit(limit)
    ).scalars().all()
    checked = rated = failed = 0
    for game in games:
        if refresh_game_age_ratings(game):
            checked += 1
            if game.age_rating_years is not None:
                rated += 1
        else:
            failed += 1
            break  # IGDB is down or unconfigured; stop rather than hammer it.
    db.session.commit()
    remaining = db.session.execute(
        select(func.count(Game.id)).where(
            _unchecked(Game),
        )
    ).scalar_one()
    return {'checked': checked, 'rated': rated, 'failed': failed, 'remaining': int(remaining)}


# -- child-account limit -----------------------------------------------------

def parse_max_age(value) -> int | None:
    """Validate an admin-supplied age limit (0-21) or None for no limit."""
    if value is None or value == '':
        return None
    if isinstance(value, bool):
        raise ValueError('max_age must be a whole number from 0 to 21, or null')
    try:
        number = int(value)
    except (TypeError, ValueError):
        raise ValueError('max_age must be a whole number from 0 to 21, or null') from None
    if number < 0 or number > 21 or str(number) != str(value).strip():
        raise ValueError('max_age must be a whole number from 0 to 21, or null')
    return number
