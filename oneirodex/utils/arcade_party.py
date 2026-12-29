"""Friends in one arcade at the same time.

The server only says who is there, what they may see, and passes on the notes
two browsers need to find each other. Where people stand, their voices and the
picture of a game go straight from browser to browser.
"""
from __future__ import annotations

import json
import os
from datetime import timedelta

from sqlalchemy import delete, or_, select

from oneirodex.models import ArcadeParty, ArcadeRoom, ArcadeSeat, ArcadeSignal, Game, User
from oneirodex.models.household import _now
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.arcade_files import ArcadeError
from oneirodex.utils.presence import accepted_friend_ids

MOST_SEATS = 6
#: A device that has not been heard of for this long is gone.
QUIET = timedelta(seconds=40)
MAX_NOTES = 24
MAX_NOTE = 24_000
MAX_INVITED = 50
HATS = ('none', 'cap', 'beanie', 'top', 'crown', 'party', 'headphones', 'propeller')
COLORS = ('coral', 'amber', 'lime', 'mint', 'sky', 'indigo', 'violet', 'rose')
SOURCES = ('mine', 'all', 'arcade', 'console')


class Gone(LookupError):
    """The party is over, or this device is no longer in it."""


def ice_servers() -> list[dict]:
    """Helpers for friends outside this home, as an admin set them up. None by default.

    ``ARCADE_ICE_SERVERS`` is a list with commas; an entry that needs an account
    is written as ``turn:host:3478|name|password``.
    """
    servers = []
    for entry in (os.getenv('ARCADE_ICE_SERVERS') or '').split(','):
        url, *account = (part.strip() for part in entry.split('|'))
        if url.split(':')[0] not in ('stun', 'stuns', 'turn', 'turns'):
            continue
        server = {'urls': url}
        if len(account) == 2:
            server |= {'username': account[0], 'credential': account[1]}
        servers.append(server)
    return servers


def may_talk(user) -> bool:
    """Children follow the household's own switch for the voice lobby."""
    from oneirodex.utils.livekit_rtc import children_allowed_in_lobby
    from oneirodex.utils.role_catalog import normalize_role

    return normalize_role(getattr(user, 'role', None)) != 'child' or children_allowed_in_lobby()


# -- who is there -------------------------------------------------------------

def _live():
    return ArcadeSeat.seen_at > _now() - QUIET


def _sweep() -> None:
    """Devices that went quiet, and parties whose host has none left."""
    db.session.execute(delete(ArcadeSeat).where(~_live()))
    host_is_in = select(ArcadeSeat.id).where(
        ArcadeSeat.party_id == ArcadeParty.id, ArcadeSeat.user_id == ArcadeParty.host_id).exists()
    db.session.execute(delete(ArcadeParty).where(~host_is_in).execution_options(synchronize_session=False))


def is_guest_of(user, host_id: int) -> bool:
    return db.session.execute(
        select(ArcadeSeat.id).join(ArcadeParty, ArcadeParty.id == ArcadeSeat.party_id)
        .where(ArcadeSeat.user_id == user.id, ArcadeParty.host_id == host_id, _live()).limit(1)
    ).first() is not None


def _may_enter(user, party: ArcadeParty) -> bool:
    if user.id == party.host_id:
        return True
    if user.id in party.barred or party.host_id not in accepted_friend_ids(user.id):
        return False
    return party.open_to_friends or user.id in party.invited


def _seats(party: ArcadeParty) -> list[tuple[ArcadeSeat, User]]:
    return list(db.session.execute(
        select(ArcadeSeat, User).join(User, User.id == ArcadeSeat.user_id)
        .where(ArcadeSeat.party_id == party.id, _live()).order_by(ArcadeSeat.id)).all())


def _card(party: ArcadeParty, host: User) -> dict:
    return {'id': party.id, 'host': host.name, 'locked': party.locked,
            'people': sorted({user.name for _seat, user in _seats(party)})}


def listing(user) -> dict:
    """The parties this member could walk into."""
    _sweep()
    db.session.commit()
    rows = db.session.execute(
        select(ArcadeParty, User).join(User, User.id == ArcadeParty.host_id)
        .where(or_(ArcadeParty.host_id == user.id, ArcadeParty.host_id.in_(accepted_friend_ids(user.id))))
        .order_by(ArcadeParty.id)).all()
    friends = db.session.execute(
        select(User.id, User.name).where(User.id.in_(accepted_friend_ids(user.id)), User.state.is_(True))
        .order_by(User.name)).all()
    return {
        'parties': [{**_card(party, host), 'mine': party.host_id == user.id}
                    for party, host in rows if _may_enter(user, party)],
        'friends': [{'id': friend_id, 'name': name} for friend_id, name in friends],
        'voice': may_talk(user),
    }


# -- coming and going -----------------------------------------------------------

def _look(raw) -> dict:
    raw = raw if isinstance(raw, dict) else {}
    return {'color': raw['color'] if raw.get('color') in COLORS else COLORS[0],
            'hat': raw['hat'] if raw.get('hat') in HATS else HATS[0],
            'headset': raw.get('headset') is True}


def _place(raw) -> dict:
    if not isinstance(raw, dict) or raw.get('source') not in SOURCES:
        raise ArcadeError('Unknown arcade')
    return {'source': raw['source'], 'words': str(raw.get('words') or '')[:100]}


def _ids(raw) -> list[int]:
    if not isinstance(raw, list) or len(raw) > MAX_INVITED or any(type(item) is not int for item in raw):
        raise ArcadeError('Choose friends to invite')
    return sorted(set(raw))


def _invite(user, party: ArcadeParty, ids: list[int]) -> list[int]:
    fresh = sorted((set(ids) & accepted_friend_ids(user.id)) - set(party.invited))
    party.invited = [*party.invited, *fresh]
    party.barred = [item for item in party.barred if item not in ids]
    return fresh


def _tell(user, party_id: int, ids: list[int]) -> None:
    from oneirodex.utils.notifications import notify_user

    for friend_id in ids:
        notify_user(friend_id, kind='arcade', title=f'{user.name} invites you to the arcade'[:200],
                    body='Come in with a headset or on a screen.', link=f'/arcade?party={party_id}',
                    actor_user_id=user.id)


def start(user, body: dict) -> dict:
    """Opens this member's arcade to friends, and sits this device down in it."""
    _sweep()
    asked = _ids(body.get('invite') or [])
    party = db.session.execute(select(ArcadeParty).filter_by(host_id=user.id).with_for_update()).scalars().first()
    if party is None:
        party = ArcadeParty(host_id=user.id, open_to_friends=False, locked=False, guests_move=False, invited=[],
                            barred=[], silenced=[], place={}, turn=1)
        db.session.add(party)
    party.open_to_friends = body.get('open_to_friends') is True
    party.place = _place(body.get('place') or {'source': 'mine'})
    fresh = _invite(user, party, asked)
    db.session.flush()
    answer = _sit(user, party, body.get('look'))
    party_id = party.id
    db.session.commit()
    _tell(user, party_id, fresh)
    return answer


def _sit(user, party: ArcadeParty, look) -> dict:
    if len(_seats(party)) >= MOST_SEATS:
        raise ArcadeError(f'This arcade is full: {MOST_SEATS} can be in it')
    seat = ArcadeSeat(party_id=party.id, user_id=user.id, look=_look(look), seen_at=_now())
    db.session.add(seat)
    db.session.flush()
    return {'party': party.id, 'seat': seat.id, 'ice': ice_servers(), 'voice': may_talk(user)}


def join(user, party_id: int, body: dict) -> dict:
    _sweep()
    party = db.session.execute(
        select(ArcadeParty).filter_by(id=party_id).with_for_update()).scalars().first()
    # Whether a party exists is only for those who may come in.
    if party is None or not _may_enter(user, party):
        db.session.commit()
        raise Gone('This party is over, or you are not invited')
    if party.locked and user.id != party.host_id:
        raise ArcadeError('The door is locked. Ask the host to open it.')
    answer = _sit(user, party, body.get('look'))
    db.session.commit()
    return answer


def _mine(user, party_id: int, seat_id) -> tuple[ArcadeParty, ArcadeSeat]:
    row = db.session.execute(
        select(ArcadeParty, ArcadeSeat).join(ArcadeSeat, ArcadeSeat.party_id == ArcadeParty.id)
        .where(ArcadeParty.id == party_id, ArcadeSeat.id == seat_id, ArcadeSeat.user_id == user.id)
    ).first() if type(seat_id) is int else None
    if row is None:
        raise Gone('You are no longer in this party')
    return row[0], row[1]


def leave(user, party_id: int, seat_id) -> None:
    party, seat = _mine(user, party_id, seat_id)
    db.session.delete(seat)
    db.session.flush()
    _sweep()
    db.session.commit()


# -- the beat ---------------------------------------------------------------------

def _post(seat: ArcadeSeat, notes, others: set[int]) -> None:
    if not isinstance(notes, list) or len(notes) > MAX_NOTES:
        raise ArcadeError('Too many notes')
    for note in notes:
        if not isinstance(note, dict) or not isinstance(note.get('body'), dict):
            raise ArcadeError('Unknown note')
        if len(json.dumps(note['body'])) > MAX_NOTE:
            raise ArcadeError('That note is too long')
        # Somebody who just left does not need it any more.
        if note.get('to') in others:
            db.session.add(ArcadeSignal(from_seat=seat.id, to_seat=note['to'], body=note['body']))


def beat(user, party_id: int, body: dict) -> dict:
    """What a device says every few seconds, and what it needs to know."""
    from oneirodex.utils.library_acl import age_limit, user_can_access_game

    party, seat = _mine(user, party_id, body.get('seat'))
    # A guest who is no longer a friend goes out with the next beat.
    if not _may_enter(user, party):
        db.session.delete(seat)
        db.session.commit()
        raise Gone('You are no longer in this party')
    seat.seen_at = _now()
    if 'look' in body:
        seat.look = _look(body['look'])
    if 'playing' in body:
        playing = body['playing']
        seat.playing = playing if isinstance(playing, str) and 0 < len(playing) <= 36 else None
    if user.id == party.host_id and 'place' in body and _place(body['place']) != party.place:
        party.place = _place(body['place'])
    db.session.flush()
    _sweep()
    people = _seats(party)
    others = {row.id for row, _user in people} - {seat.id}
    _post(seat, body.get('notes') or [], others)
    notes = db.session.execute(
        delete(ArcadeSignal).where(ArcadeSignal.to_seat == seat.id)
        .returning(ArcadeSignal.id, ArcadeSignal.from_seat, ArcadeSignal.body)
    ).all()
    mine = db.session.execute(select(Game).filter_by(uuid=seat.playing)).scalars().first() if seat.playing else None
    allowed: dict[int, bool] = {}
    own_file = (seat.playing or '').startswith('own:')
    for _row, other in people:
        if mine is not None and other.id not in allowed:
            allowed[other.id] = bool(user_can_access_game(other, mine))
        elif own_file and other.id != user.id and other.id not in allowed:
            # Nobody has said from what age a tape or a window of somebody's PC is.
            allowed[other.id] = age_limit(other)[0] is None
    answer = {
        'party': {'id': party.id, 'turn': party.turn, 'place': party.place, 'host': party.host_id == user.id,
                  'locked': party.locked, 'guests_move': party.guests_move, 'open_to_friends': party.open_to_friends},
        'seats': [{
            'id': row.id, 'user': other.id, 'name': other.name, 'host': other.id == party.host_id, **row.look,
            'voice': may_talk(other) and other.id not in party.silenced,
            'silenced': other.id in party.silenced,
            # May this person see the game that runs on the asking device?
            'may_watch': allowed.get(other.id, True),
        } for row, other in people],
        'notes': [{'from': sender, 'body': note} for _id, sender, note in sorted(notes, key=lambda row: row[0])],
    }
    db.session.commit()
    return answer


# -- the host -------------------------------------------------------------------------

def control(user, party_id: int, body: dict) -> None:
    party = db.session.execute(
        select(ArcadeParty).filter_by(id=party_id, host_id=user.id).with_for_update()).scalars().first()
    if party is None:
        raise Gone('This party is over')
    if body.get('end') is True:
        db.session.delete(party)
        db.session.commit()
        return
    for key in ('locked', 'guests_move', 'open_to_friends'):
        if key in body:
            setattr(party, key, body[key] is True)
    if body.get('resync') is True:
        party.turn += 1
    fresh = _invite(user, party, _ids(body['invite'])) if 'invite' in body else []
    for key in ('silence', 'unsilence', 'remove'):
        who = body.get(key)
        if who is None:
            continue
        if type(who) is not int or who == user.id:
            raise ArcadeError('Choose somebody else')
        if key == 'remove':
            party.barred = sorted({*party.barred, who})
            party.invited = [item for item in party.invited if item != who]
            db.session.execute(delete(ArcadeSeat).where(ArcadeSeat.party_id == party.id, ArcadeSeat.user_id == who))
        else:
            party.silenced = sorted({*party.silenced, who} if key == 'silence' else {*party.silenced} - {who})
    db.session.commit()
    _tell(user, party_id, fresh)


# -- the arcade they walk in -------------------------------------------------------------

def host_of(user, party_id: int) -> User:
    host = db.session.execute(
        select(User).join(ArcadeParty, ArcadeParty.host_id == User.id)
        .join(ArcadeSeat, ArcadeSeat.party_id == ArcadeParty.id)
        .where(ArcadeParty.id == party_id, ArcadeSeat.user_id == user.id, _live()).limit(1)).scalars().first()
    if host is None:
        raise Gone('You are no longer in this party')
    return host


def rooms(user, party_id: int) -> list[dict]:
    from oneirodex.utils import arcade_rooms

    return arcade_rooms.listing(host_of(user, party_id))


def room(user, party_id: int, room_id: int) -> dict:
    from oneirodex.utils import arcade_rooms

    row: ArcadeRoom = arcade_rooms.find(host_of(user, party_id), room_id)
    return arcade_rooms.one(user, row)
