"""Voice and shared screens for the household, straight from browser to browser.

The server says who is in a room and who may be there, and passes on the notes
two browsers need to find each other. Voices and pictures never come here.
"""
from __future__ import annotations

import json
import os
from datetime import timedelta

from sqlalchemy import delete, func, select

from oneirodex.models import User, VoiceSeat, VoiceSignal
from oneirodex.models.household import _now
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.role_catalog import normalize_role
from oneirodex.utils.runtime_config import get_runtime_config

#: Everybody has a line to everybody, so a room cannot be large.
MOST_SEATS = 8
#: A device that has not been heard of for this long is gone. Browsers let a
#: page in the background speak up only once a minute.
QUIET = timedelta(seconds=90)
MAX_NOTES = 24
MAX_NOTE = 24_000

HOUSEHOLD_LOBBY = 'household:lobby'
_PARTY_PREFIX = 'household:party:'
_VOICE_PREFIX = 'voice:'


class VoiceError(ValueError):
    """Something the member can put right."""


class Gone(LookupError):
    """This room is not for them, or this device is no longer in it."""


def voice_enabled(*, config=None) -> bool:
    try:
        app_config = config if config is not None else get_runtime_config()
        if app_config is None:
            raise RuntimeError('Runtime configuration is unavailable')
        return bool(app_config.get('ENABLE_VOICE', True))
    except RuntimeError:
        return (os.getenv('ENABLE_VOICE') or os.getenv('ENABLE_LIVEKIT') or 'true').lower() in ('1', 'true', 'yes', 'on')


# -- who may be where ---------------------------------------------------------

def voice_room_name(channel_id: int) -> str:
    """Canonical room id for a voice channel. Callers never pass free text."""
    return f'voice:{int(channel_id)}'


def find_room(user, room: str) -> str | None:
    """The one name of a room this member may be in, or None.

    Every room is something the member demonstrably has access to: a voice
    channel of their space, a game they may see, or the household lobby.
    Anything unrecognised is refused.
    """
    if getattr(user, 'id', None) is None:
        return None
    name = str(room or '').strip()
    lowered = name.lower()

    if lowered.startswith(_VOICE_PREFIX):
        raw_id = name[len(_VOICE_PREFIX):]
        if not (raw_id.isascii() and raw_id.isdigit() and len(raw_id) < 10):
            return None
        from oneirodex.models import ChatChannel
        from oneirodex.utils.chat_spaces import user_can_access_channel

        channel = db.session.get(ChatChannel, int(raw_id))
        if channel is None or channel.kind != 'voice' or channel.archived_at is not None:
            return None
        return voice_room_name(channel.id) if user_can_access_channel(user, channel) else None

    if lowered.startswith(_PARTY_PREFIX):
        from oneirodex.models import Game
        from oneirodex.utils.library_acl import user_can_access_game

        game = db.session.execute(
            select(Game).filter_by(uuid=name[len(_PARTY_PREFIX):].strip())).scalars().first()
        return _PARTY_PREFIX + game.uuid if game is not None and user_can_access_game(user, game) else None

    # The one intentionally household-wide room. Children only come in when the
    # household has said so.
    if lowered == HOUSEHOLD_LOBBY and (
            normalize_role(getattr(user, 'role', None)) != 'child' or children_allowed_in_lobby()):
        return HOUSEHOLD_LOBBY
    return None


def user_may_join_room(user, room: str) -> bool:
    return find_room(user, room) is not None


def children_allowed_in_lobby() -> bool:
    """Household setting: may `child` accounts join the voice lobby?

    Defaults to False, and stays False if the settings row cannot be read — a
    parental control that fails open is not a parental control.
    """
    try:
        from oneirodex.utils.global_settings import global_settings_row

        settings = global_settings_row()
        return bool(getattr(settings, 'allow_children_in_household_lobby', False))
    except Exception:  # noqa: BLE001 — no app/db context, or column not migrated yet
        return False


def _may_share(user, seat: VoiceSeat) -> bool:
    return not seat.listening and normalize_role(user.role) != 'child'


def ice_servers() -> list[dict]:
    """Helpers for members outside this home, as an admin set them up. None by default."""
    from oneirodex.utils.play_links import ice_servers as named

    return named()


# -- coming and going -----------------------------------------------------------

def _live():
    return VoiceSeat.seen_at > _now() - QUIET


def _sweep() -> None:
    db.session.execute(delete(VoiceSeat).where(~_live()))


def _seats(room: str) -> list[tuple[VoiceSeat, User]]:
    return list(db.session.execute(
        select(VoiceSeat, User).join(User, User.id == VoiceSeat.user_id)
        .where(VoiceSeat.room == room, _live()).order_by(VoiceSeat.id)).all())


def look(user, room: str) -> dict:
    """Who is in a room, for somebody at its door."""
    name = find_room(user, room or HOUSEHOLD_LOBBY)
    return {'enabled': True, 'room': name, 'people': [other.name for _seat, other in _seats(name)] if name else []}


def join(user, body: dict) -> dict:
    room = find_room(user, body.get('room') or HOUSEHOLD_LOBBY)
    if room is None:
        raise Gone('This voice room is not open to you')
    # Two people who take the last place at the same time.
    db.session.execute(select(func.pg_advisory_xact_lock(func.hashtext('voice ' + room))))
    _sweep()
    # One device at a time: two in one house would hear each other and howl.
    db.session.execute(delete(VoiceSeat).where(VoiceSeat.user_id == user.id))
    if len(_seats(room)) >= MOST_SEATS:
        db.session.rollback()
        raise VoiceError(f'This voice room is full: {MOST_SEATS} can be in it')
    seat = VoiceSeat(room=room, user_id=user.id, listening=body.get('listening') is True, muted=True,
                     sharing=False, seen_at=_now())
    db.session.add(seat)
    db.session.commit()
    return {'room': room, 'seat': seat.id, 'ice': ice_servers()}


def _mine(user, seat_id) -> VoiceSeat:
    seat = db.session.execute(
        select(VoiceSeat).filter_by(id=seat_id, user_id=user.id)
    ).scalars().first() if type(seat_id) is int else None
    if seat is None:
        raise Gone('You are no longer in this voice room')
    return seat


def leave(user, seat_id) -> None:
    db.session.delete(_mine(user, seat_id))
    db.session.commit()


# -- the beat ---------------------------------------------------------------------

def _post(seat: VoiceSeat, notes, others: set[int]) -> None:
    if not isinstance(notes, list) or len(notes) > MAX_NOTES:
        raise VoiceError('Too many notes')
    for note in notes:
        if not isinstance(note, dict) or not isinstance(note.get('body'), dict):
            raise VoiceError('Unknown note')
        if len(json.dumps(note['body'])) > MAX_NOTE:
            raise VoiceError('That note is too long')
        # Somebody who just left does not need it any more.
        if note.get('to') in others:
            db.session.add(VoiceSignal(from_seat=seat.id, to_seat=note['to'], body=note['body']))


def beat(user, body: dict) -> dict:
    """What a device says every few seconds, and what it needs to know."""
    from oneirodex.utils.library_acl import age_limit

    seat = _mine(user, body.get('seat'))
    # Whoever may no longer be here goes out with the next beat.
    if find_room(user, seat.room) != seat.room:
        db.session.delete(seat)
        db.session.commit()
        raise Gone('This voice room is no longer open to you')
    seat.seen_at = _now()
    seat.muted = seat.listening or body.get('muted') is True
    seat.sharing = _may_share(user, seat) and body.get('sharing') is True
    db.session.flush()
    _sweep()
    people = _seats(seat.room)
    _post(seat, body.get('notes') or [], {row.id for row, _user in people} - {seat.id})
    notes = db.session.execute(
        delete(VoiceSignal).where(VoiceSignal.to_seat == seat.id)
        .returning(VoiceSignal.id, VoiceSignal.from_seat, VoiceSignal.body)
    ).all()
    answer = {
        'seats': [{
            'id': row.id, 'user': other.id, 'name': other.name,
            'talks': not row.listening, 'muted': row.muted,
            'may_share': _may_share(other, row), 'sharing': row.sharing,
            # Nobody has said from what age somebody's screen is.
            'may_watch': age_limit(other)[0] is None,
        } for row, other in people],
        'notes': [{'from': sender, 'body': note} for _id, sender, note in sorted(notes, key=lambda row: row[0])],
    }
    db.session.commit()
    return answer
