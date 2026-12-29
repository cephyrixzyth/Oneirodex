"""Playing together from a link: the browser that runs a game sends its picture and sound to friends.

The server only introduces the two browsers: a friend leaves an offer here, the
host's tab picks it up and leaves an answer, and from then on picture, sound and
buttons go from browser to browser (WebRTC). The link is a secret of its own,
kept as a hash. It works while the host's tab is open and asking.

Off unless ``ENABLE_PLAY_LINKS`` is true, because whoever has a link gets in
without an account. ``WEBRTC_ICE_SERVERS`` names the helpers that browsers on
different networks need to find each other; without it, friends have to be on the
same network, and no other server is ever told about them.
"""
from __future__ import annotations

import hashlib
import os
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, func, select

from oneirodex.models import Game, PlayRoom, PlayRoomGuest, User
from oneirodex.runtime_native.db_session import native_db as db

#: The host's tab asks every few seconds. A hidden tab asks once a minute.
ALIVE = timedelta(minutes=2)
LONGEST = timedelta(hours=12)
MAX_WAITING = 8
MAX_SIGNAL = 48 * 1024


def enabled() -> bool:
    return str(os.getenv('ENABLE_PLAY_LINKS', '')).strip().lower() in ('1', 'true', 'yes', 'on')


def ice_servers() -> list[dict]:
    """``stun:host:3478, turn:host:3478|name|password`` as browsers take it."""
    servers = []
    for entry in str(os.getenv('WEBRTC_ICE_SERVERS', '')).split(','):
        address, *login = (part.strip() for part in entry.split('|'))
        if address.split(':', 1)[0] in ('stun', 'stuns', 'turn', 'turns'):
            servers.append({'urls': address, **({'username': login[0], 'credential': login[1]} if len(login) == 2 else {})})
    return servers


def _hash(secret: str) -> str:
    return hashlib.sha256(str(secret).encode()).hexdigest()


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _sweep() -> None:
    now = _now()
    db.session.execute(delete(PlayRoom).where((PlayRoom.seen_at < now - ALIVE) | (PlayRoom.created_at < now - LONGEST)))


def start(user, game) -> dict:
    if not enabled():
        raise ValueError('Playing from a link is off on this server')
    _sweep()
    db.session.execute(delete(PlayRoom).where(PlayRoom.user_id == user.id))
    token = secrets.token_urlsafe(24)
    room = PlayRoom(token_hash=_hash(token), user_id=user.id, game_uuid=game.uuid)
    db.session.add(room)
    db.session.commit()
    return {'id': room.id, 'token': token, 'ice_servers': ice_servers()}


def _own(user, room_id: int) -> PlayRoom:
    room = db.session.get(PlayRoom, room_id)
    if room is None or room.user_id != user.id:
        raise LookupError('This link has ended')
    return room


def waiting(user, room_id: int) -> list[dict]:
    """Friends who want in. Asking keeps the link alive."""
    room = _own(user, room_id)
    if _now() - room.created_at > LONGEST:
        stop(user, room_id)
        raise LookupError('This link has ended')
    room.seen_at = _now()
    db.session.commit()
    return [{'id': row.id, 'name': row.name, 'offer': row.offer} for row in db.session.execute(
        select(PlayRoomGuest).where(PlayRoomGuest.room_id == room.id, PlayRoomGuest.answer.is_(None))
        .order_by(PlayRoomGuest.id)).scalars()]


def _signal(value) -> str:
    if not isinstance(value, str) or not value.startswith('v=0') or len(value) > MAX_SIGNAL:
        raise ValueError('That is not something a browser sends')
    return value


def answer(user, room_id: int, guest_id: int, text) -> None:
    room = _own(user, room_id)
    row = db.session.get(PlayRoomGuest, guest_id)
    if row is None or row.room_id != room.id:
        raise LookupError('This friend is not waiting any more')
    row.answer = _signal(text)
    db.session.commit()


def stop(user, room_id: int) -> None:
    room = _own(user, room_id)
    db.session.delete(room)
    db.session.commit()


# -- the friend's side: the link is all they have ---------------------------------

def _open_room(token: str) -> tuple[PlayRoom, Game]:
    row = None
    if enabled() and token and len(token) <= 128:
        row = db.session.execute(
            select(PlayRoom, Game, User).join(Game, Game.uuid == PlayRoom.game_uuid)
            .join(User, User.id == PlayRoom.user_id).where(PlayRoom.token_hash == _hash(token))).first()
    if row is None or not row[2].state or _now() - row[0].seen_at > ALIVE or _now() - row[0].created_at > LONGEST:
        raise LookupError('This link has ended. Ask for a new one.')
    return row[0], row[1]


def look(token: str) -> dict:
    _room, game = _open_room(token)
    return {'game': game.name, 'ice_servers': ice_servers()}


def join(token: str, name, offer) -> dict:
    room, _game = _open_room(token)
    offer = _signal(offer)
    # Whoever got an answer talks to the host directly by now.
    db.session.execute(delete(PlayRoomGuest).where(
        PlayRoomGuest.room_id == room.id, PlayRoomGuest.created_at < _now() - ALIVE))
    count = db.session.execute(select(func.count()).select_from(PlayRoomGuest).where(
        PlayRoomGuest.room_id == room.id)).scalar_one()
    if count >= MAX_WAITING:
        raise ValueError('Too many people are coming in at once. Try again in a minute.')
    key = secrets.token_urlsafe(24)
    row = PlayRoomGuest(room_id=room.id, key_hash=_hash(key), offer=offer,
                        name=' '.join(str(name or '').split())[:40] or 'A friend')
    db.session.add(row)
    db.session.commit()
    return {'id': row.id, 'key': key}


def answered(token: str, guest_id: int, key: str) -> str | None:
    room, _game = _open_room(token)
    row = db.session.get(PlayRoomGuest, guest_id)
    if row is None or row.room_id != room.id or not secrets.compare_digest(row.key_hash, _hash(key)):
        raise LookupError('This link has ended. Ask for a new one.')
    return row.answer
