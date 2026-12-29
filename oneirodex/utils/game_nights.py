"""Game nights: a date, who is coming, which games, and a vote on them.

Only the host and the people asked see a night. A guest is never told the name
of a game their account cannot open.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import delete, or_, select, update

from oneirodex.models import Game, GameNight, GameNightGame, GameNightGuest, GameNightVote
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import household
from oneirodex.utils.play_limits import zone

ANSWERS = ('yes', 'maybe', 'no')
REMINDERS = (0, 60, 180, 1440)
MAX_GAMES = 30
MAX_AHEAD = timedelta(days=730)
#: A night counts as coming up until this long after it started.
STILL_ON = timedelta(hours=6)
PAST_SHOWN = 10


def _text(value, limit: int) -> str | None:
    return str(value or '').strip()[:limit] or None


def _when(value) -> datetime:
    from oneirodex.utils.play_log import parse_stamp

    if not isinstance(value, str) or not (value.endswith('Z') or '+' in value[10:] or '-' in value[10:]):
        raise ValueError('Choose a date and time')
    when = parse_stamp(value)
    now = datetime.now(timezone.utc)
    if when < now:
        raise ValueError('Choose a time that has not passed yet')
    if when > now + MAX_AHEAD:
        raise ValueError('Choose a date within the next two years')
    return when


def _said(night: GameNight) -> str:
    """The time as the host reads it, e.g. "Friday 2 January, 19:30"."""
    local = night.starts_at.astimezone(ZoneInfo(night.timezone))
    return f'{local:%A} {local.day} {local:%B}, {local:%H:%M}'


def _tell(night: GameNight, title: str, body: str | None = None, *, by=None, only=None) -> None:
    from oneirodex.utils.notifications import notify_user

    guests = db.session.execute(select(GameNightGuest).filter_by(night_id=night.id)).scalars().all()
    ids = {guest.user_id for guest in guests if guest.answer != 'no'} | ({night.host_id} if night.host_id else set())
    night_id = night.id
    for user_id in sorted((ids if only is None else only) - ({by.id} if by else set())):
        notify_user(user_id, kind='game_night', title=title, body=body, link=f'/game-nights/{night_id}',
                    actor_user_id=by.id if by else None)


def _guest(night_id: int, user_id: int) -> GameNightGuest | None:
    return db.session.get(GameNightGuest, (night_id, user_id))


def find(user, night_id: int) -> GameNight:
    night = db.session.get(GameNight, night_id)
    if night is None or (night.host_id != user.id and _guest(night_id, user.id) is None):
        raise LookupError('Game night not found')
    return night


def _hosted(user, night_id: int) -> GameNight:
    night = find(user, night_id)
    if night.host_id != user.id:
        raise ValueError('Only the host can do that')
    return night


def _open(night: GameNight) -> GameNight:
    if night.cancelled:
        raise ValueError('This night is cancelled')
    return night


def _apply(night: GameNight, fields: dict) -> None:
    if 'title' in fields or night.title is None:
        night.title = _text(fields.get('title'), 120) or 'Game night'
    if 'starts_at' in fields or night.starts_at is None:
        when = _when(fields.get('starts_at'))
        if night.starts_at != when:
            night.starts_at, night.reminded_at = when, None
    if 'timezone' in fields or night.timezone is None:
        night.timezone = zone(fields.get('timezone')).key
    if 'location' in fields:
        night.location = _text(fields['location'], 120)
    if 'notes' in fields:
        night.notes = _text(fields['notes'], 1000)
    if 'remind_minutes' in fields:
        if fields['remind_minutes'] not in REMINDERS or isinstance(fields['remind_minutes'], bool):
            raise ValueError('Choose one of the reminder times')
        if night.remind_minutes != fields['remind_minutes']:
            night.remind_minutes, night.reminded_at = fields['remind_minutes'], None


def create(user, fields: dict) -> dict:
    guests = household.pick(user, fields.get('guest_ids'))
    night = GameNight(host_id=user.id, remind_minutes=60, cancelled=False, revision=0)
    _apply(night, fields)
    db.session.add(night)
    db.session.flush()
    # The host comes to their own night.
    db.session.add(GameNightGuest(night_id=night.id, user_id=user.id, answer='yes'))
    db.session.add_all(GameNightGuest(night_id=night.id, user_id=guest.id) for guest in guests)
    uuids = fields.get('game_uuids') or []
    if not isinstance(uuids, list):
        raise ValueError('game_uuids must be a list')
    for uuid in dict.fromkeys(uuids[:MAX_GAMES]):
        _add_game(user, night, uuid)
    db.session.commit()
    _tell(night, f'{user.name} invites you: {night.title}', _said(night), by=user)
    return view(user, night.id)


def change(user, night_id: int, fields: dict) -> dict:
    night = _open(_hosted(user, night_id))
    before = (night.starts_at, night.location)
    current = {guest.user_id for guest in db.session.execute(
        select(GameNightGuest).filter_by(night_id=night.id)).scalars()}
    added: set[int] = set()
    if 'guest_ids' in fields:
        # People who are already asked stay choosable, whatever happened since.
        wanted = fields['guest_ids'] if isinstance(fields['guest_ids'], list) else []
        added = {guest.id for guest in household.pick(user, [value for value in wanted if value not in current])}
        gone = current - set(wanted) - {user.id}
        db.session.execute(delete(GameNightGuest).where(
            GameNightGuest.night_id == night.id, GameNightGuest.user_id.in_(gone)))
        db.session.execute(delete(GameNightVote).where(
            GameNightVote.night_id == night.id, GameNightVote.user_id.in_(gone)))
        db.session.add_all(GameNightGuest(night_id=night.id, user_id=user_id) for user_id in added)
    _apply(night, fields)
    night.revision += 1
    db.session.commit()
    if added:
        _tell(night, f'{user.name} invites you: {night.title}', _said(night), by=user, only=added)
    if (night.starts_at, night.location) != before:
        place = f' at {night.location}' if night.location else ''
        _tell(night, f'{night.title} changed', f'Now {_said(night)}{place}', by=user,
              only={row.user_id for row in db.session.execute(select(GameNightGuest).filter_by(
                  night_id=night.id)).scalars() if row.answer != 'no'} - added)
    return view(user, night.id)


def cancel(user, night_id: int) -> dict:
    night = _open(_hosted(user, night_id))
    night.cancelled, night.revision = True, night.revision + 1
    db.session.commit()
    _tell(night, f'Cancelled: {night.title}', _said(night), by=user)
    return view(user, night.id)


def answer(user, night_id: int, value) -> dict:
    night = _open(find(user, night_id))
    if value not in ANSWERS:
        raise ValueError('Answer yes, maybe or no')
    guest = _guest(night.id, user.id)
    if guest is None:
        guest = GameNightGuest(night_id=night.id, user_id=user.id)
        db.session.add(guest)
    changed = guest.answer != value
    guest.answer = value
    db.session.commit()
    if changed and night.host_id and night.host_id != user.id:
        said = {'yes': 'is coming', 'maybe': 'might come', 'no': 'cannot come'}[value]
        _tell(night, f'{user.name} {said}: {night.title}', by=user, only={night.host_id})
    return view(user, night.id)


# -- games and votes ---------------------------------------------------------

def _add_game(user, night: GameNight, uuid) -> None:
    from oneirodex.utils.library_acl import user_can_access_game

    game = db.session.execute(select(Game).filter_by(uuid=str(uuid or ''))).scalars().first()
    if game is None or not user_can_access_game(user, game):
        raise LookupError('Game not found')
    if db.session.get(GameNightGame, (night.id, game.uuid)) is not None:
        return
    if len(db.session.execute(select(GameNightGame.game_uuid).filter_by(night_id=night.id)).all()) >= MAX_GAMES:
        raise ValueError(f'A night holds up to {MAX_GAMES} games')
    db.session.add(GameNightGame(night_id=night.id, game_uuid=game.uuid, proposed_by=user.id))
    # Whoever suggests a game wants to play it.
    db.session.add(GameNightVote(night_id=night.id, game_uuid=game.uuid, user_id=user.id))
    db.session.flush()


def propose(user, night_id: int, uuid) -> dict:
    night = _open(find(user, night_id))
    _add_game(user, night, uuid)
    db.session.commit()
    return view(user, night.id)


def _listed(user, night: GameNight, uuid: str) -> GameNightGame:
    from oneirodex.utils.library_acl import user_can_access_game

    row = db.session.get(GameNightGame, (night.id, uuid))
    game = db.session.execute(select(Game).filter_by(uuid=uuid)).scalars().first()
    if row is None or not user_can_access_game(user, game):
        raise LookupError('That game is not on the list')
    return row


def withdraw(user, night_id: int, uuid: str) -> dict:
    night = _open(find(user, night_id))
    row = _listed(user, night, uuid)
    if user.id not in (row.proposed_by, night.host_id):
        raise ValueError('Only the host or whoever suggested it can take a game off')
    db.session.execute(delete(GameNightVote).filter_by(night_id=night.id, game_uuid=uuid))
    db.session.delete(row)
    if night.chosen_game_uuid == uuid:
        night.chosen_game_uuid = None
    db.session.commit()
    return view(user, night.id)


def vote(user, night_id: int, uuid: str, wants) -> dict:
    night = _open(find(user, night_id))
    _listed(user, night, uuid)
    if not isinstance(wants, bool):
        raise ValueError('vote must be true or false')
    row = db.session.get(GameNightVote, (night.id, uuid, user.id))
    if wants and row is None:
        db.session.add(GameNightVote(night_id=night.id, game_uuid=uuid, user_id=user.id))
    elif not wants and row is not None:
        db.session.delete(row)
    db.session.commit()
    return view(user, night.id)


def choose(user, night_id: int, uuid) -> dict:
    """The host settles on one game, or takes that back with None."""
    night = _open(_hosted(user, night_id))
    if uuid is not None:
        _listed(user, night, str(uuid))
    night.chosen_game_uuid = str(uuid) if uuid is not None else None
    night.revision += 1
    db.session.commit()
    return view(user, night.id)


# -- reading -----------------------------------------------------------------

def _mine(user):
    return select(GameNight).where(or_(GameNight.host_id == user.id, GameNight.id.in_(
        select(GameNightGuest.night_id).where(GameNightGuest.user_id == user.id))))


def _views(user, nights: list[GameNight]) -> list[dict]:
    from oneirodex.utils.cover_url import game_cover_urls
    from oneirodex.utils.library_acl import apply_game_access_filters

    ids = [night.id for night in nights]
    guests = db.session.execute(select(GameNightGuest).where(GameNightGuest.night_id.in_(ids))).scalars().all()
    listed = db.session.execute(select(GameNightGame).where(GameNightGame.night_id.in_(ids))
                                .order_by(GameNightGame.created_at)).scalars().all()
    votes: dict[tuple[int, str], list[int]] = {}
    for row in db.session.execute(select(GameNightVote).where(GameNightVote.night_id.in_(ids))).scalars():
        votes.setdefault((row.night_id, row.game_uuid), []).append(row.user_id)
    games = {game.uuid: game for game in db.session.execute(apply_game_access_filters(
        select(Game).where(Game.uuid.in_({row.game_uuid for row in listed})), user)).scalars()}
    covers = game_cover_urls(games.values())
    names = household.names([*(night.host_id for night in nights), *(guest.user_id for guest in guests),
                             *(row.proposed_by for row in listed)])
    now = datetime.now(timezone.utc)
    found = []
    for night in nights:
        rows = [row for row in listed if row.night_id == night.id]
        cards = [{
            'uuid': row.game_uuid, 'name': games[row.game_uuid].name, 'cover_url': covers.get(row.game_uuid),
            'proposed_by': names.get(row.proposed_by), 'mine': row.proposed_by == user.id,
            'votes': [names[voter] for voter in votes.get((night.id, row.game_uuid), ()) if voter in names],
            'voted': user.id in votes.get((night.id, row.game_uuid), ()),
            'chosen': night.chosen_game_uuid == row.game_uuid,
        } for row in rows if row.game_uuid in games]
        cards.sort(key=lambda card: (not card['chosen'], -len(card['votes'])))
        people = [{'id': guest.user_id, 'name': names[guest.user_id], 'answer': guest.answer}
                  for guest in guests if guest.night_id == night.id and guest.user_id in names]
        found.append({
            'id': night.id, 'title': night.title, 'starts_at': night.starts_at.astimezone(timezone.utc).isoformat(),
            'location': night.location, 'notes': night.notes, 'cancelled': night.cancelled,
            'past': night.starts_at + STILL_ON < now, 'remind_minutes': night.remind_minutes,
            'host': names.get(night.host_id), 'hosting': night.host_id == user.id,
            'my_answer': next((person['answer'] for person in people if person['id'] == user.id), None),
            'guests': sorted(people, key=lambda person: person['name'].lower()), 'games': cards,
            'hidden_games': len(rows) - len(cards),
        })
    return found


def view(user, night_id: int) -> dict:
    return _views(user, [find(user, night_id)])[0]


def listing(user) -> dict:
    since = datetime.now(timezone.utc) - STILL_ON
    coming = db.session.execute(_mine(user).where(GameNight.starts_at >= since)
                                .order_by(GameNight.starts_at).limit(100)).scalars().all()
    past = db.session.execute(_mine(user).where(GameNight.starts_at < since)
                              .order_by(GameNight.starts_at.desc()).limit(PAST_SHOWN)).scalars().all()
    return {'coming': _views(user, coming), 'past': _views(user, past)}


def calendar_items(user) -> list[dict]:
    """For a calendar app: nights from the last month on, with a time, unless this member said no."""
    since = datetime.now(timezone.utc) - timedelta(days=30)
    nights = db.session.execute(_mine(user).where(GameNight.starts_at >= since)
                                .order_by(GameNight.starts_at).limit(200)).scalars().all()
    items = []
    for night, shown in zip(nights, _views(user, nights)):
        if shown['my_answer'] == 'no':
            continue
        chosen = next((game['name'] for game in shown['games'] if game['chosen']), None)
        about = [f"Host: {shown['host']}" if shown['host'] else None, f'Playing: {chosen}' if chosen else None,
                 night.notes]
        items.append({
            'id': f'night-{night.id}', 'title': night.title, 'year': None, 'added_at': night.created_at.isoformat(),
            'starts_at': night.starts_at, 'ends_at': night.starts_at + timedelta(hours=3),
            'location': night.location, 'about': '\n'.join(line for line in about if line),
            'cancelled': night.cancelled, 'revision': night.revision,
        })
    return items


# -- reminders ---------------------------------------------------------------

def send_reminders(now: datetime | None = None) -> int:
    now = now or datetime.now(timezone.utc)
    due = db.session.execute(select(GameNight).where(
        GameNight.cancelled.is_(False), GameNight.reminded_at.is_(None), GameNight.remind_minutes > 0,
        GameNight.starts_at > now, GameNight.starts_at <= now + timedelta(minutes=max(REMINDERS)),
    )).scalars().all()
    sent = 0
    for night in due:
        if night.starts_at > now + timedelta(minutes=night.remind_minutes):
            continue
        # Claimed first, so two servers on one database do not both send it.
        claimed = db.session.execute(update(GameNight).where(
            GameNight.id == night.id, GameNight.reminded_at.is_(None)).values(reminded_at=now)).rowcount
        db.session.commit()
        if claimed:
            place = f' at {night.location}' if night.location else ''
            _tell(night, f'Coming up: {night.title}', f'{_said(night)}{place}')
            sent += 1
    return sent
