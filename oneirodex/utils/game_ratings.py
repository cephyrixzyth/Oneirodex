"""A member's own game ratings, and the tier list worked out from them.

A rating is 1-10 (half stars out of five). The tier follows from it, so a
member rates once and the tier list fills itself in:

    S = 10, A = 8-9, B = 6-7, C = 4-5, D = 1-3

Moving a game to another tier on the tier list just sets the rating that tier
stands for (unless the rating already falls inside it).
"""
from __future__ import annotations

from sqlalchemy import select

from oneirodex.models import Game, UserGameRating, user_game_status
from oneirodex.runtime_native.db_session import native_db as db

TIERS = (
    ('S', 10, 10),
    ('A', 8, 9),
    ('B', 6, 7),
    ('C', 4, 5),
    ('D', 1, 3),
)
MAX_TO_RATE = 60


class RatingError(ValueError):
    pass


def tier_for(rating: int | None) -> str | None:
    if rating is None:
        return None
    for name, low, high in TIERS:
        if low <= rating <= high:
            return name
    return None


def rating_for_tier(tier: str, current: int | None = None) -> int:
    for name, low, high in TIERS:
        if name == str(tier or '').upper():
            if current is not None and low <= current <= high:
                return current
            return high
    raise RatingError('Pick one of the tiers S, A, B, C or D.')


def _clean(value) -> int | None:
    if value is None or value == '':
        return None
    try:
        rating = int(value)
    except (TypeError, ValueError):
        raise RatingError('A rating is a whole number from 1 to 10.') from None
    if not 1 <= rating <= 10:
        raise RatingError('A rating is a whole number from 1 to 10.')
    return rating


def get_rating(user_id: int, game_uuid: str, session=None) -> int | None:
    session = session or db.session
    return session.execute(
        select(UserGameRating.rating).where(
            UserGameRating.user_id == user_id, UserGameRating.game_uuid == game_uuid,
        )
    ).scalar()


def set_rating(user_id: int, game_uuid: str, *, rating=None, tier: str | None = None) -> dict:
    """Save (or clear, with no rating and no tier) a member's rating."""
    row = db.session.execute(
        select(UserGameRating).where(
            UserGameRating.user_id == user_id, UserGameRating.game_uuid == game_uuid,
        )
    ).scalars().first()
    value = rating_for_tier(tier, row.rating if row else None) if tier else _clean(rating)
    if value is None:
        if row is not None:
            db.session.delete(row)
            db.session.commit()
        return {'rating': None, 'tier': None}
    if row is None:
        row = UserGameRating(user_id=user_id, game_uuid=game_uuid, rating=value)
        db.session.add(row)
    else:
        row.rating = value
    db.session.commit()
    return {'rating': value, 'tier': tier_for(value)}


def _cover(game) -> str | None:
    try:
        from oneirodex.utils.cover_url import resolve_game_cover_url

        return resolve_game_cover_url(game)
    except Exception:  # noqa: BLE001 - a missing cover never hides a game
        return None


def _card(game, rating: int | None = None) -> dict:
    return {
        'uuid': game.uuid,
        'name': game.name,
        'cover_url': _cover(game),
        'rating': rating,
        'tier': tier_for(rating),
    }


def tier_list(user) -> dict:
    """Rated games grouped by tier, and finished games still waiting for a rating."""
    from oneirodex.utils.library_acl import user_can_access_game

    rated = db.session.execute(
        select(Game, UserGameRating.rating, UserGameRating.updated_at)
        .join(UserGameRating, UserGameRating.game_uuid == Game.uuid)
        .where(UserGameRating.user_id == user.id)
    ).all()
    groups = {name: [] for name, _, _ in TIERS}
    rated_ids = set()
    for game, rating, _updated in sorted(
        rated, key=lambda row: (-row[1], (row[0].name or '').lower()),
    ):
        if not user_can_access_game(user, game):
            continue
        rated_ids.add(game.uuid)
        groups[tier_for(rating)].append(_card(game, rating))

    finished = db.session.execute(
        select(Game, user_game_status.c.updated_at)
        .join(user_game_status, user_game_status.c.game_uuid == Game.uuid)
        .where(
            user_game_status.c.user_id == user.id,
            user_game_status.c.status.in_(('beaten', 'completed')),
        )
        .order_by(user_game_status.c.updated_at.desc())
    ).all()
    to_rate = []
    for game, _updated in finished:
        if game.uuid in rated_ids or not user_can_access_game(user, game):
            continue
        to_rate.append(_card(game))
        if len(to_rate) >= MAX_TO_RATE:
            break

    return {
        'tiers': [
            {'tier': name, 'min': low, 'max': high, 'games': groups[name]}
            for name, low, high in TIERS
        ],
        'rated_count': len(rated_ids),
        'to_rate': to_rate,
    }
