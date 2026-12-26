"""What should I play? Games that fit the time there is, each with the reason.

Every suggestion rests on something Oneirodex has recorded: how long this
member's own sittings with the game last, how far into its story they are, or
how long the story takes. A game with nothing recorded is not suggested.
"""
from __future__ import annotations

import random
from datetime import datetime, timedelta, timezone
from statistics import median

from sqlalchemy import or_, select
from sqlalchemy.orm import selectinload

from oneirodex.models import Game, PlaySession, UserGameProgress, user_favorites, user_game_status
from oneirodex.runtime_native.db_session import native_db as db

TIMES = ('short', 'evening', 'long')
PICKS = 5
# How many of the best to draw from, so asking again gives other games.
POOL = 12
SHORT_SITTING = 25 * 60
# Fewer sittings than this say nothing about how a game is played.
MIN_SITTINGS = 3
QUICK_GENRES = frozenset({
    'arcade', 'puzzle', 'pinball', 'music', 'card & board game', 'quiz/trivia', 'racing', 'fighting',
    "hack and slash/beat 'em up",
})
FINISHED = ('beaten', 'completed', 'wont_play')
# Store syncs credit a day's play in one lump; that is not a sitting.
STORE_CLIENTS = ('steam', 'psn', 'xbox')
MAX_CANDIDATES = 3000


def _minutes(seconds: float) -> str:
    return f'{max(1, round(seconds / 60))} minutes'


def _hours(hours: float) -> str:
    rounded = max(1, round(hours))
    return '1 hour' if rounded == 1 else f'{rounded} hours'


def _judge(time: str, *, sitting, played_hours, story, status, quick, recent) -> tuple[float, str] | None:
    """How well a game fits, and the sentence that says why."""
    left = story - played_hours if story else None
    started = played_hours >= 0.25
    if time == 'short':
        if sitting and sitting <= SHORT_SITTING:
            return 3 + recent, f'You usually play this for about {_minutes(sitting)}.'
        if quick:
            return 1 + (0.5 if started else 0), f'{quick} games are easy to pick up for a few minutes.'
        return None
    if status in FINISHED:
        return None
    if time == 'evening':
        if started and left is not None and 0 < left <= 2:
            return 4, f'You are about {_hours(left)} from the end of the story.'
        if status == 'unfinished' or recent >= 0.5:
            if started:
                far = f'{_hours(played_hours)} in' if played_hours >= 1 else 'just getting started'
                whole = f', and the story takes about {_hours(story)}' if left is not None and left > 0 else ''
                return 2 + recent, f'You are {far}{whole}.'
        if story and story <= 3 and not started:
            return 2.5, f'You can see the whole story in about {_hours(story)}.'
        return None
    if story and story >= 8:
        if not started:
            return 2, f'About {_hours(story)} of story, and you have not started it.'
        if left > 2:
            return 2.5 + recent, f'About {_hours(left)} of story still to go.'
    return None


def pick(user, time: str, *, exclude=(), rng: random.Random | None = None, now: datetime | None = None) -> list[dict]:
    from oneirodex.utils.cover_url import resolve_game_cover_url
    from oneirodex.utils.library_acl import apply_game_access_filters

    if time not in TIMES:
        raise ValueError('Pick short, evening or long')
    now = (now or datetime.now(timezone.utc)).astimezone(timezone.utc).replace(tzinfo=None)
    status = dict(db.session.execute(
        select(user_game_status.c.game_uuid, user_game_status.c.status)
        .where(user_game_status.c.user_id == user.id)).all())
    favourites = set(db.session.execute(
        select(user_favorites.c.game_uuid).where(user_favorites.c.user_id == user.id)).scalars())
    progress = {
        row.game_uuid: row for row in db.session.execute(
            select(UserGameProgress).where(UserGameProgress.user_id == user.id)).scalars()
    }
    sittings: dict[str, list[int]] = {}
    for uuid, seconds in db.session.execute(
        select(PlaySession.game_uuid, PlaySession.duration_seconds)
        .where(PlaySession.user_id == user.id, PlaySession.duration_seconds >= 60,
               or_(PlaySession.client.is_(None), PlaySession.client.notin_(STORE_CLIENTS)))
        .order_by(PlaySession.started_at.desc()).limit(5000)
    ):
        sittings.setdefault(uuid, []).append(int(seconds))

    known = set(status) | favourites | set(progress) | set(sittings)
    query = select(Game).options(selectinload(Game.genres)).where(Game.item_kind == 'game')
    if time == 'short':
        query = query.where(or_(Game.uuid.in_(known), Game.genres.any()))
    else:
        query = query.where(or_(Game.uuid.in_(known), Game.hltb_main_story > 0))
    skip = set(exclude)
    rows = []
    for game in db.session.execute(
        apply_game_access_filters(query, user).order_by(Game.id.desc()).limit(MAX_CANDIDATES)
    ).scalars():
        if game.uuid in skip or status.get(game.uuid) == 'wont_play':
            continue
        row = progress.get(game.uuid)
        last = row.last_played_at if row else None
        last = last.astimezone(timezone.utc).replace(tzinfo=None) if last and last.tzinfo else last
        times = sittings.get(game.uuid, [])
        judged = _judge(
            time,
            sitting=median(times) if len(times) >= MIN_SITTINGS else None,
            played_hours=(row.total_seconds or 0) / 3600 if row else 0,
            story=float(game.hltb_main_story) if game.hltb_main_story else None,
            status=status.get(game.uuid),
            quick=next((genre.name for genre in game.genres if genre.name.lower() in QUICK_GENRES), None),
            recent=1 if last and now - last < timedelta(days=30) else 0,
        )
        if judged:
            score, reason = judged
            liked = 0.75 if game.uuid in favourites else 0
            rows.append((score + liked + min(100, game.total_rating or 0) / 200, game, reason))
    rows.sort(key=lambda item: (-item[0], item[1].id))
    pool = rows[:POOL]
    chosen = (rng or random).sample(pool, min(PICKS, len(pool)))
    chosen.sort(key=lambda item: -item[0])
    return [
        {'uuid': game.uuid, 'name': game.name, 'cover_url': resolve_game_cover_url(game), 'reason': reason}
        for _score, game, reason in chosen
    ]
