"""What can we play together? Games that suit everyone here, then a yes or no from each person.

Only games every one of them can open are offered. How many can play comes from
IGDB where it says so; otherwise the card says it is not known.
"""
from __future__ import annotations

import random
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import selectinload

from oneirodex.models import (
    Game, GameMode, TogetherRound, TogetherSwipe, User, user_favorites, user_game_status,
)
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import household, player_counts

HOW = ('any', 'couch', 'online', 'coop')
LENGTHS = ('any', 'short', 'long')
CARDS = 20
MAX_CANDIDATES = 2000
#: Games IGDB is asked about while a round starts.
ASK_ROUNDS = 2
KEEP = timedelta(days=7)
MULTI = {'multiplayer', 'co-operative', 'split screen', 'massively multiplayer online (mmo)', 'battle royale'}
ONLINE = {'multiplayer', 'co-operative', 'massively multiplayer online (mmo)', 'battle royale'}
SHORT_HOURS, LONG_HOURS = 5, 10


def _suits(how: str, people: int, modes: set[str], counts) -> str | None:
    """Why a game suits this many people playing this way, or None when it does not."""
    offline = counts.offline_max if counts else None
    online = counts.online_max if counts else None
    listed = offline is not None or online is not None
    couch = 'split screen' in modes or offline is not None
    if how == 'couch':
        if not couch or (offline is not None and offline < people):
            return None
        return f'Up to {offline} on one screen' if offline else 'Shares one screen'
    if how == 'online':
        if not modes & ONLINE or (listed and (online or 0) < people):
            return None
        return f'Up to {online} online' if online else 'Has multiplayer; how many can play is not known'
    if how == 'coop' and 'co-operative' not in modes:
        return None
    if listed and max(offline or 0, online or 0) < people:
        return None
    team = 'Co-op' if 'co-operative' in modes else 'Multiplayer'
    parts = [text for text in (
        f'up to {offline} on one screen' if offline else '', f'up to {online} online' if online else '') if text]
    return f"{team}, {' and '.join(parts)}" if parts else f'{team}; how many can play is not known'


def _length(game: Game) -> float | None:
    return float(game.hltb_main_story) if game.hltb_main_story else None


def _candidates(members, how: str, length: str) -> list[Game]:
    from oneirodex.utils.library_acl import apply_game_access_filters

    query = select(Game).options(selectinload(Game.game_modes)).where(
        Game.item_kind == 'game', Game.game_modes.any(GameMode.name.in_(
            [name for (name,) in db.session.execute(select(GameMode.name)) if (name or '').lower() in MULTI])))
    if length == 'short':
        query = query.where(or_(Game.hltb_main_story.is_(None), Game.hltb_main_story <= SHORT_HOURS))
    elif length == 'long':
        query = query.where(Game.hltb_main_story >= LONG_HOURS)
    for member in members:
        query = apply_game_access_filters(query, member)
    refused = select(user_game_status.c.game_uuid).where(
        user_game_status.c.user_id.in_([member.id for member in members]), user_game_status.c.status == 'wont_play')
    return list(db.session.execute(
        query.where(Game.uuid.notin_(refused)).order_by(Game.id.desc()).limit(MAX_CANDIDATES)).scalars())


def suggest(members, how: str, length: str, *, rng: random.Random | None = None) -> list[dict]:
    if how not in HOW:
        raise ValueError(f'Choose how you want to play: {", ".join(HOW)}')
    if length not in LENGTHS:
        raise ValueError(f'Choose a length: {", ".join(LENGTHS)}')
    rng = rng or random.Random()
    games = _candidates(members, how, length)
    liked: dict[str, int] = {}
    for (uuid,) in db.session.execute(select(user_favorites.c.game_uuid).where(
            user_favorites.c.user_id.in_([member.id for member in members]))):
        liked[uuid] = liked.get(uuid, 0) + 1
    # What people already like comes first; the rest is luck, so asking again gives other games.
    games.sort(key=lambda game: -(liked.get(game.uuid, 0) + (game.total_rating or 0) / 200 + rng.random()))
    modes = {game.uuid: {(mode.name or '').lower() for mode in game.game_modes} for game in games}
    chosen: list[dict] = []
    for attempt in range(ASK_ROUNDS + 1):
        counts = player_counts.known(game.igdb_id for game in games)
        chosen = [
            {'uuid': game.uuid, 'why': why} for game in games
            if (why := _suits(how, len(members), modes[game.uuid], counts.get(game.igdb_id)))
        ][:CARDS]
        unsure = [game.igdb_id for game in games
                  if game.igdb_id not in counts and any(item['uuid'] == game.uuid for item in chosen)]
        if attempt == ASK_ROUNDS or not unsure or not player_counts.look_up(unsure):
            break
    return chosen


# -- rounds ------------------------------------------------------------------

def start(user, fields: dict) -> dict:
    from oneirodex.utils.notifications import notify_user

    others = household.pick(user, fields.get('member_ids'))
    if not others:
        raise ValueError('Choose at least one other person')
    games = suggest([user, *others], str(fields.get('how') or 'any'), str(fields.get('length') or 'any'))
    if not games:
        raise ValueError('No game in the library suits all of you that way. Try another choice.')
    db.session.execute(delete(TogetherRound).where(TogetherRound.created_at < datetime.now(timezone.utc) - KEEP))
    row = TogetherRound(started_by=user.id, member_ids=[user.id, *(other.id for other in others)], games=games)
    db.session.add(row)
    db.session.commit()
    round_id = row.id
    if fields.get('notify') is not False:
        for other in others:
            notify_user(other.id, kind='together', title=f'{user.name} wants to pick a game to play with you',
                        body='Say yes or no to each game until you all agree.', link=f'/together/{round_id}',
                        actor_user_id=user.id)
    return view(user, round_id)


def _find(user, round_id: int) -> TogetherRound:
    row = db.session.get(TogetherRound, round_id)
    if row is None or user.id not in row.member_ids:
        raise LookupError('That round is over. Start a new one.')
    return row


def rounds(user) -> list[dict]:
    """Rounds of the last day this member is part of, newest first."""
    since = datetime.now(timezone.utc) - timedelta(days=1)
    rows = db.session.execute(select(TogetherRound).where(TogetherRound.created_at > since)
                              .order_by(TogetherRound.id.desc()).limit(200)).scalars()
    mine = [row for row in rows if user.id in row.member_ids][:5]
    names = household.names(user_id for row in mine for user_id in row.member_ids)
    return [{'id': row.id, 'created_at': row.created_at.isoformat(),
             'names': [names[user_id] for user_id in row.member_ids if user_id in names]} for row in mine]


def view(user, round_id: int) -> dict:
    from oneirodex.utils.cover_url import game_cover_urls
    from oneirodex.utils.library_acl import apply_game_access_filters

    row = _find(user, round_id)
    names = household.names(row.member_ids)
    here = [user_id for user_id in row.member_ids if user_id in names]
    games = {game.uuid: game for game in db.session.execute(apply_game_access_filters(
        select(Game).where(Game.uuid.in_([item['uuid'] for item in row.games])), user)).scalars()}
    covers = game_cover_urls(games.values())
    swiped: dict[int, list[str]] = {user_id: [] for user_id in here}
    likes: dict[str, set[int]] = {}
    for swipe in db.session.execute(select(TogetherSwipe).filter_by(round_id=row.id)).scalars():
        if swipe.user_id in swiped and swipe.game_uuid in games:
            swiped[swipe.user_id].append(swipe.game_uuid)
            if swipe.liked:
                likes.setdefault(swipe.game_uuid, set()).add(swipe.user_id)
    order = [item for item in row.games if item['uuid'] in games]
    finished = all(len(done) >= len(order) for done in swiped.values())
    best = max((len(who) for who in likes.values()), default=0)
    return {
        'id': row.id,
        'started_by_me': row.started_by == user.id,
        'members': [{'id': user_id, 'name': names[user_id], 'me': user_id == user.id, 'swiped': swiped[user_id]}
                    for user_id in here],
        'games': [{'uuid': item['uuid'], 'name': games[item['uuid']].name, 'why': item['why'],
                   'cover_url': covers.get(item['uuid']), 'summary': (games[item['uuid']].summary or '')[:300],
                   'hours': _length(games[item['uuid']])} for item in order],
        'agreed': [item['uuid'] for item in order if len(likes.get(item['uuid'], ())) == len(here)],
        'finished': finished,
        # Nobody agreed on one: the games most of them said yes to.
        'closest': [item['uuid'] for item in order if best and len(likes.get(item['uuid'], ())) == best]
        if finished else [],
    }


def swipe(user, round_id: int, fields: dict) -> dict:
    row = _find(user, round_id)
    who = fields.get('user_id', user.id)
    # One device passed around: whoever started the round can answer for the others.
    if who != user.id and (row.started_by != user.id or who not in row.member_ids):
        raise ValueError('Only the person who started this can answer for someone else')
    uuid, liked = fields.get('game_uuid'), fields.get('liked')
    if not isinstance(liked, bool):
        raise ValueError('liked must be true or false')
    if uuid not in {item['uuid'] for item in row.games} or db.session.get(User, who) is None:
        raise LookupError('That game is not in this round')
    if db.session.execute(select(Game.id).filter_by(uuid=uuid)).first() is None:
        raise LookupError('That game is not in the library any more')
    insert = pg_insert(TogetherSwipe).values(round_id=row.id, user_id=who, game_uuid=uuid, liked=liked)
    db.session.execute(insert.on_conflict_do_update(
        index_elements=['round_id', 'user_id', 'game_uuid'], set_={'liked': insert.excluded.liked}))
    db.session.commit()
    return view(user, round_id)
