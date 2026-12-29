"""Unified household presence — online / away / in-game (Wave 14a)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, or_, select

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.models import (
    ClientDevice, Game, PersistentLoginSession, PlaySession, User, UserFriendship,
    UserPreference,
)
from oneirodex.utils.client_presence import CLIENT_HEARTBEAT_TTL_SECONDS
from oneirodex.utils.library_acl import user_can_access_game
from oneirodex.utils.playtime import HEARTBEAT_TTL_SECONDS as PLAY_TTL

AWAY_AFTER_SECONDS = 180
# A browser session's last_seen_at is only written every five minutes, so a
# member who is using the web app right now can look up to that old.
WEB_SESSION_TTL_SECONDS = 7 * 60


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def accepted_friend_ids(user_id: int) -> set[int]:
    rows = (
        db.session.execute(
            select(UserFriendship).where(
                or_(
                    UserFriendship.user_id == user_id,
                    UserFriendship.friend_user_id == user_id,
                ),
                UserFriendship.status == 'accepted',
            )
        )
        .scalars()
        .all()
    )
    out: set[int] = set()
    for row in rows:
        other = row.friend_user_id if row.user_id == user_id else row.user_id
        out.add(other)
    return out


def activity_hidden_user_ids(user_ids, *, viewer: User | None = None) -> set[int]:
    """Members among ``user_ids`` whose play activity ``viewer`` may not see.

    A member who turned off "let friends see what I am playing" stays visible
    to themselves only.
    """
    ids = {int(uid) for uid in user_ids if uid is not None}
    if viewer is not None:
        ids.discard(viewer.id)
    if not ids:
        return set()
    return set(
        db.session.execute(
            select(UserPreference.user_id).where(
                UserPreference.user_id.in_(ids),
                UserPreference.share_activity.is_(False),
            )
        ).scalars().all()
    )


def presence_for_user(
    user_id: int, *, viewer: User | None = None, hide_activity: bool | None = None,
) -> dict[str, Any]:
    """Derive presence from companion/web heartbeat + active play sessions."""
    if hide_activity is None:
        hide_activity = bool(activity_hidden_user_ids([user_id], viewer=viewer)) if viewer is not None else False
    now = _utcnow()
    play_cutoff = now - timedelta(seconds=PLAY_TTL)
    device_cutoff = now - timedelta(seconds=CLIENT_HEARTBEAT_TTL_SECONDS)

    session = None if hide_activity else (
        db.session.execute(
            select(PlaySession)
            .where(
                PlaySession.user_id == user_id,
                PlaySession.status == 'active',
                PlaySession.last_heartbeat_at >= play_cutoff,
            )
            .order_by(PlaySession.last_heartbeat_at.desc())
            .limit(1)
        )
        .scalars()
        .first()
    )

    game_uuid = None
    game_name = None
    if session is not None:
        from oneirodex.utils.private_games import is_private

        game_uuid = session.game_uuid
        game = db.session.execute(select(Game).filter_by(uuid=game_uuid)).scalars().first()
        if viewer is not None and game is not None and (
                not user_can_access_game(viewer, game)
                or (viewer.id != user_id and is_private(user_id, game_uuid))):
            game_uuid = None
            game_name = None
            session = None
        else:
            game_name = getattr(game, 'name', None) or 'Unknown game'

    device = (
        db.session.execute(
            select(ClientDevice)
            .where(
                ClientDevice.user_id == user_id,
                ClientDevice.last_seen_at >= device_cutoff,
            )
            .order_by(ClientDevice.last_seen_at.desc())
            .limit(1)
        )
        .scalars()
        .first()
    )
    last_seen = _aware(getattr(device, 'last_seen_at', None)) if device else None
    web_seen = _aware(db.session.execute(
        select(func.max(PersistentLoginSession.last_seen_at)).where(
            PersistentLoginSession.user_id == user_id,
            PersistentLoginSession.revoked_at.is_(None),
            PersistentLoginSession.last_seen_at >= now - timedelta(seconds=WEB_SESSION_TTL_SECONDS),
        )
    ).scalar())

    if session is not None and game_uuid:
        status = 'in-game'
    elif device is not None and last_seen is not None:
        age = (now - last_seen).total_seconds()
        status = 'away' if age >= AWAY_AFTER_SECONDS and web_seen is None else 'online'
    elif web_seen is not None:
        status = 'online'
    else:
        status = 'offline'

    if web_seen is not None and (last_seen is None or web_seen > last_seen):
        last_seen = web_seen

    return {
        'user_id': user_id,
        'status': status,
        'game_uuid': game_uuid,
        'game_name': game_name,
        'last_seen_at': last_seen.isoformat() if last_seen else None,
    }


def list_friend_presence(viewer: User) -> list[dict[str, Any]]:
    friend_ids = accepted_friend_ids(viewer.id)
    out = []
    if not friend_ids:
        return out
    users = {
        row.id: row
        for row in db.session.execute(select(User).where(User.id.in_(friend_ids))).scalars()
    }
    hidden = activity_hidden_user_ids(friend_ids, viewer=viewer)
    for fid in sorted(friend_ids):
        user = users.get(fid)
        if not user or not user.state:
            continue
        row = presence_for_user(fid, viewer=viewer, hide_activity=fid in hidden)
        row['name'] = user.name
        out.append(row)
    try:
        from oneirodex.utils.steam_presence import apply_to_presence

        apply_to_presence(out, viewer=viewer)
    except Exception:  # noqa: BLE001 - Steam never breaks the friends list
        pass
    return out
