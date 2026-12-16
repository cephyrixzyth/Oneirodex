"""A member's backlog: games owned and never started, and games left behind.

Built only from what Oneirodex already knows, so nobody types a list:

* **Never started** — library games whose status is Unplayed (picked by the
  member, or set automatically because a store reports zero playtime).
* **Left behind** — games marked Playing with under two hours in total and no
  play for 90 days.
* **Owned elsewhere** — store titles with zero playtime that are not in the
  household library (names only; there is nothing to open here).

HowLongToBeat main-story hours sort the list shortest first and add up to the
"about N hours to clear" total.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, select

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.models import Game, UserGameProgress, UserOwnedTitle, user_game_status

FORGOTTEN_MAX_SECONDS = 2 * 3600
FORGOTTEN_IDLE_DAYS = 90
MAX_GAMES = 500
MAX_ELSEWHERE = 300


def _cover(game) -> str | None:
    try:
        from oneirodex.utils.cover_url import resolve_game_cover_url

        return resolve_game_cover_url(game)
    except Exception:  # noqa: BLE001 - a missing cover never hides a game
        return None


def _card(game, **extra) -> dict:
    hours = game.hltb_main_story
    return {
        'uuid': game.uuid,
        'name': game.name,
        'cover_url': _cover(game),
        'hltb_hours': round(float(hours), 1) if hours else None,
        **extra,
    }


def _naive(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value.astimezone(timezone.utc).replace(tzinfo=None) if value.tzinfo else value


def build(user, *, now: datetime | None = None) -> dict:
    from oneirodex.utils.library_acl import user_can_access_game

    now = now or datetime.now(timezone.utc)
    statuses = db.session.execute(
        select(user_game_status.c.game_uuid, user_game_status.c.status, user_game_status.c.source)
        .where(user_game_status.c.user_id == user.id,
               user_game_status.c.status.in_(('unplayed', 'unfinished')))
    ).all()
    unplayed = {uuid: source for uuid, status, source in statuses if status == 'unplayed'}
    playing = {uuid for uuid, status, _ in statuses if status == 'unfinished'}

    games = {
        game.uuid: game for game in db.session.execute(
            select(Game).where(Game.uuid.in_(list(unplayed) + list(playing)))
        ).scalars().all()
    } if (unplayed or playing) else {}
    visible = {uuid: game for uuid, game in games.items() if user_can_access_game(user, game)}

    never = [
        _card(game, status_source=unplayed[uuid])
        for uuid, game in visible.items() if uuid in unplayed
    ]
    never.sort(key=lambda card: (card['hltb_hours'] is None, card['hltb_hours'] or 0,
                                 (card['name'] or '').lower()))

    forgotten = []
    if playing:
        cutoff = _naive(now) - timedelta(days=FORGOTTEN_IDLE_DAYS)
        progress = {
            row.game_uuid: row for row in db.session.execute(
                select(UserGameProgress).where(and_(
                    UserGameProgress.user_id == user.id,
                    UserGameProgress.game_uuid.in_(list(playing)),
                ))
            ).scalars().all()
        }
        for uuid in playing:
            game = visible.get(uuid)
            row = progress.get(uuid)
            if game is None or row is None:
                continue
            last = _naive(row.last_played_at)
            if (row.total_seconds or 0) < FORGOTTEN_MAX_SECONDS and last is not None and last < cutoff:
                forgotten.append(_card(game, total_seconds=int(row.total_seconds or 0),
                                       last_played_at=row.last_played_at.isoformat()))
        forgotten.sort(key=lambda card: card['last_played_at'])

    elsewhere_rows = db.session.execute(
        select(UserOwnedTitle.store, UserOwnedTitle.name, UserOwnedTitle.external_app_id)
        .where(UserOwnedTitle.user_id == user.id, UserOwnedTitle.matched_game_uuid.is_(None),
               UserOwnedTitle.playtime_minutes == 0)
        .order_by(UserOwnedTitle.name).limit(MAX_ELSEWHERE + 1)
    ).all()
    elsewhere = [
        {'store': store, 'name': name or external_id, 'external_app_id': external_id}
        for store, name, external_id in elsewhere_rows[:MAX_ELSEWHERE]
    ]

    known = [card['hltb_hours'] for card in never if card['hltb_hours']]
    return {
        'never_started': never[:MAX_GAMES],
        'left_behind': forgotten[:MAX_GAMES],
        'owned_elsewhere': elsewhere,
        'owned_elsewhere_more': len(elsewhere_rows) > MAX_ELSEWHERE,
        'totals': {
            'never_started': len(never),
            'hours_to_clear': round(sum(known), 1),
            'hours_known_for': len(known),
        },
    }
