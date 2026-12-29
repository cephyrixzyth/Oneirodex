"""Play-time limits for child accounts: a daily allowance, a bedtime, and asking for more.

An admin sets them on the Family page. The browser players stop when the time is
up, and games are not sent to them again until there is time. Play the
companion starts, on a PC, is counted but cannot be stopped from here.

A day is the child's own day, in the time zone of the admin who set the limit.
"""
from __future__ import annotations

import re
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from oneirodex.models import Game, PlayLimit, PlaySession, PlayTimeRequest, User
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.role_catalog import normalize_role

#: Sessions these started run in a page that can be stopped.
BROWSER_CLIENTS = frozenset({'web', 'browser', 'webretro', 'emulatorjs', 'nostalgist'})
#: Time credited in a lump or typed in later says nothing about when it was played.
UNTIMED_CLIENTS = ('steam', 'psn', 'xbox', 'manual')
MAX_MINUTES = 24 * 60
MAX_ASK = 180
MAX_PENDING = 1
SUMMARY_GAMES = 3
_CLOCK = re.compile(r'([01]\d|2[0-3]):[0-5]\d')


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _now(now: datetime | None) -> datetime:
    return _utc(now) if now else datetime.now(timezone.utc)


def zone(name) -> ZoneInfo:
    if not isinstance(name, str) or not name or len(name) > 64:
        raise ValueError('Send a time zone such as Europe/Paris')
    try:
        return ZoneInfo(name)
    except (KeyError, ValueError, OSError):
        raise ValueError(f'Unknown time zone: {name}') from None


def _minutes(value, label: str) -> int | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= MAX_MINUTES:
        raise ValueError(f'{label} must be a whole number of minutes from 0 to {MAX_MINUTES}')
    return value


def _clock(value, label: str) -> str | None:
    if value in (None, ''):
        return None
    if not isinstance(value, str) or not _CLOCK.fullmatch(value):
        raise ValueError(f'{label} must be a time such as 21:00')
    return value


def is_child(user) -> bool:
    return normalize_role(getattr(user, 'role', None)) == 'child'


# -- setting them ------------------------------------------------------------

def find_child(user_id) -> User:
    user = db.session.get(User, int(user_id))
    if user is None or not is_child(user):
        raise LookupError('Child account not found')
    return user


def save(child: User, fields: dict) -> dict:
    weekday = _minutes(fields.get('weekday_minutes'), 'School days')
    weekend = _minutes(fields.get('weekend_minutes'), 'Weekends')
    start = _clock(fields.get('bedtime_start'), 'Bedtime')
    end = _clock(fields.get('bedtime_end'), 'Wake-up time')
    if (start is None) != (end is None):
        raise ValueError('Give both a bedtime and a wake-up time, or neither')
    if start is not None and start == end:
        raise ValueError('Bedtime and wake-up time cannot be the same')
    zone_name = zone(fields.get('timezone')).key
    row = db.session.get(PlayLimit, child.id)
    if weekday is None and weekend is None and start is None:
        if row is not None:
            db.session.delete(row)
    else:
        if row is None:
            # The first summary is about the first whole week with a limit.
            today = datetime.now(ZoneInfo(zone_name)).date()
            row = PlayLimit(user_id=child.id, summary_week=today - timedelta(days=today.weekday() + 7))
            db.session.add(row)
        row.weekday_minutes, row.weekend_minutes = weekday, weekend
        row.bedtime_start, row.bedtime_end, row.timezone = start, end, zone_name
    db.session.commit()
    return settings(child.id)


def settings(user_id: int) -> dict | None:
    row = db.session.get(PlayLimit, user_id)
    return None if row is None else {
        'weekday_minutes': row.weekday_minutes, 'weekend_minutes': row.weekend_minutes,
        'bedtime_start': row.bedtime_start, 'bedtime_end': row.bedtime_end, 'timezone': row.timezone,
    }


# -- how much is left --------------------------------------------------------

def _day(local: datetime, tz: ZoneInfo) -> tuple[datetime, datetime]:
    """The start and end of a local day, in UTC. A day with a clock change is not 24 hours long."""
    start = datetime.combine(local.date(), time.min, tz)
    end = datetime.combine(local.date() + timedelta(days=1), time.min, tz)
    return start.astimezone(timezone.utc), end.astimezone(timezone.utc)


def _spans(user_id: int, start: datetime, end: datetime, now: datetime):
    """(game, from, to) for play between two moments, cut to them."""
    rows = db.session.execute(
        select(PlaySession).where(
            PlaySession.user_id == user_id,
            PlaySession.started_at < end.replace(tzinfo=None),
            func.coalesce(PlaySession.ended_at, PlaySession.last_heartbeat_at) >= start.replace(tzinfo=None),
            func.coalesce(PlaySession.client, 'web').notin_(UNTIMED_CLIENTS),
        ).order_by(PlaySession.started_at)
    ).scalars().all()
    for row in rows:
        if row.status == 'active':
            # Between two heartbeats the game is still running; after a missed one it may not be.
            stop = min(now, _utc(row.last_heartbeat_at) + timedelta(seconds=120))
        else:
            stop = _utc(row.ended_at or row.last_heartbeat_at)
        first, last = max(start, _utc(row.started_at)), min(end, stop)
        if last > first:
            yield row.game_uuid, first, last


def played_seconds(user_id: int, start: datetime, end: datetime, now: datetime | None = None) -> int:
    """Two games open at once count once."""
    total, reached = 0.0, None
    for _game, first, last in _spans(user_id, start, end, _now(now)):
        first = max(first, reached) if reached else first
        if last > first:
            total += (last - first).total_seconds()
            reached = last
    return int(total)


def _in_bedtime(clock: str, start: str, end: str) -> bool:
    return start <= clock < end if start < end else clock >= start or clock < end


def _next(clock: str, local: datetime, tz: ZoneInfo) -> datetime:
    hour, minute = (int(part) for part in clock.split(':'))
    found = datetime.combine(local.date(), time(hour, minute), tz)
    if found <= local:
        found = datetime.combine(local.date() + timedelta(days=1), time(hour, minute), tz)
    return found.astimezone(timezone.utc)


def status(user, now: datetime | None = None) -> dict | None:
    """What a child has left today, or None for someone without limits."""
    row = db.session.get(PlayLimit, user.id) if is_child(user) else None
    if row is None:
        return None
    now = _now(now)
    tz = ZoneInfo(row.timezone)
    local = now.astimezone(tz)
    day_start, day_end = _day(local, tz)
    granted = db.session.execute(
        select(PlayTimeRequest.minutes, PlayTimeRequest.decided_at).where(
            PlayTimeRequest.user_id == user.id, PlayTimeRequest.status == 'granted',
            PlayTimeRequest.decided_at >= min(day_start, now - timedelta(minutes=MAX_ASK)),
        )).all()
    extra = sum(minutes for minutes, at in granted if _utc(at) >= day_start)
    # Extra time also holds off bedtime, from the moment it was given.
    pass_until = max((_utc(at) + timedelta(minutes=minutes) for minutes, at in granted), default=now)
    allowance = row.weekend_minutes if local.weekday() >= 5 else row.weekday_minutes
    used = played_seconds(user.id, day_start, day_end, now)
    left, reason = None, None
    if allowance is not None:
        left, reason = (allowance + extra) * 60 - used, 'limit'
    bedtime = False
    if row.bedtime_start:
        bedtime = _in_bedtime(local.strftime('%H:%M'), row.bedtime_start, row.bedtime_end)
        stops = pass_until if bedtime else max(_next(row.bedtime_start, local, tz), pass_until)
        until_bed = int((stops - now).total_seconds())
        if left is None or until_bed < left:
            left, reason = until_bed, 'bedtime'
    left = None if left is None else max(0, left)
    return {
        'allowed': left is None or left > 0,
        'seconds_left': left,
        'reason': reason,
        'used_seconds': used,
        'allowance_minutes': allowance,
        'extra_minutes': extra,
        'bedtime_start': row.bedtime_start,
        'bedtime_end': row.bedtime_end,
        'asked': _pending(user.id) is not None,
    }


def refusal(state: dict | None) -> str | None:
    """Why there is no playing now, in words for the child, or None."""
    if state is None or state['allowed']:
        return None
    if state['reason'] == 'bedtime':
        return f"It is bedtime. You can play again at {state['bedtime_end']}."
    return 'Your play time for today is used up.'


class OutOfTime(PermissionError):
    def __init__(self, state: dict):
        super().__init__(refusal(state))
        self.state = state


# -- asking for more ---------------------------------------------------------

def _pending(user_id: int) -> PlayTimeRequest | None:
    return db.session.execute(
        select(PlayTimeRequest).filter_by(user_id=user_id, status='pending').limit(1)).scalars().first()


def _asked_minutes(value) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= MAX_ASK:
        raise ValueError(f'Ask for between 1 and {MAX_ASK} minutes')
    return value


def ask(child, fields: dict) -> dict:
    from oneirodex.utils.notifications import notify_staff

    if status(child) is None:
        raise ValueError('There is no play-time limit on this account')
    minutes = _asked_minutes(fields.get('minutes'))
    note = str(fields.get('note') or '').strip()[:200] or None
    row = _pending(child.id)
    if row is not None:
        raise ValueError('You already asked. Wait for an answer first.')
    row = PlayTimeRequest(user_id=child.id, minutes=minutes, note=note, status='pending')
    db.session.add(row)
    db.session.commit()
    notify_staff(
        kind='play_time', title=f'{child.name} asks for {minutes} more minutes', body=note, link='/family',
        actor_user_id=child.id, payload={'request_id': row.id}, pref_flag=None, min_role='admin',
    )
    return status(child)


def decide(request_id: int, admin, fields: dict) -> None:
    row = db.session.execute(
        select(PlayTimeRequest).filter_by(id=request_id).with_for_update()).scalars().first()
    if row is None:
        raise LookupError('Request not found')
    if row.status != 'pending':
        raise ValueError('Someone already answered this')
    grant = fields.get('grant')
    if not isinstance(grant, bool):
        raise ValueError('grant must be true or false')
    if grant and fields.get('minutes') is not None:
        row.minutes = _asked_minutes(fields['minutes'])
    row.status = 'granted' if grant else 'refused'
    row.decided_at, row.decided_by = datetime.now(timezone.utc), admin.id
    db.session.commit()
    _tell(row, admin)


def give(child, admin, fields: dict) -> None:
    """Extra time nobody asked for. It also answers a request that was waiting."""
    minutes = _asked_minutes(fields.get('minutes'))
    row = _pending(child.id)
    if row is None:
        row = PlayTimeRequest(user_id=child.id)
        db.session.add(row)
    row.minutes, row.status = minutes, 'granted'
    row.decided_at, row.decided_by = datetime.now(timezone.utc), admin.id
    db.session.commit()
    _tell(row, admin)


def _tell(row: PlayTimeRequest, admin) -> None:
    from oneirodex.utils.notifications import notify_user

    title = f'You got {row.minutes} more minutes' if row.status == 'granted' else 'No extra play time this time'
    notify_user(row.user_id, kind='play_time', title=title, link='/family', actor_user_id=admin.id)


# -- the Family page ---------------------------------------------------------

def week_summary(user_id: int, monday: date, tz: ZoneInfo, now: datetime | None = None) -> dict:
    """Play on each day of a week, and what was played most."""
    now = _now(now)
    days, games = [], {}
    for offset in range(7):
        local = datetime.combine(monday + timedelta(days=offset), time(12), tz)
        start, end = _day(local, tz)
        days.append(played_seconds(user_id, start, end, now))
        for game, first, last in _spans(user_id, start, end, now):
            games[game] = games.get(game, 0) + (last - first).total_seconds()
    top = sorted(games, key=lambda uuid: -games[uuid])[:SUMMARY_GAMES]
    names = dict(db.session.execute(select(Game.uuid, Game.name).where(Game.uuid.in_(top))).all()) if top else {}
    return {
        'week_of': monday.isoformat(), 'days': days, 'total_seconds': sum(days),
        'games': [{'uuid': uuid, 'name': names.get(uuid, 'A game'), 'seconds': int(games[uuid])} for uuid in top],
    }


def family(zone_name: str) -> dict:
    """Every child account with its limits, today, this week and last week."""
    children = [user for user in db.session.execute(
        select(User).where(User.state.is_not(False)).order_by(func.lower(User.name))).scalars() if is_child(user)]
    waiting = {row.user_id: row for row in db.session.execute(
        select(PlayTimeRequest).filter_by(status='pending')).scalars()}
    now = datetime.now(timezone.utc)
    found = []
    for child in children:
        limits = settings(child.id)
        tz = ZoneInfo(limits['timezone']) if limits else zone(zone_name)
        today = now.astimezone(tz).date()
        monday = today - timedelta(days=today.weekday())
        row = waiting.get(child.id)
        this_week = week_summary(child.id, monday, tz, now)
        found.append({
            'id': child.id, 'name': child.name, 'limits': limits, 'today': status(child, now),
            'played_today': this_week['days'][today.weekday()],
            'this_week': this_week,
            'last_week': week_summary(child.id, monday - timedelta(days=7), tz, now),
            'request': row and {'id': row.id, 'minutes': row.minutes, 'note': row.note,
                                'created_at': _utc(row.created_at).isoformat()},
        })
    return {'children': found}


def _hours_text(seconds: int) -> str:
    hours, minutes = divmod(round(seconds / 60), 60)
    return ' '.join(part for part in (f'{hours} h' if hours else '', f'{minutes} min' if minutes or not hours else '')
                    if part)


def send_weekly_summaries(now: datetime | None = None) -> int:
    """On Monday from 8 in the morning, tell the admins how much each limited child played last week.

    A server that was off on Monday catches up until Wednesday.
    """
    from oneirodex.utils.notifications import notify_staff

    now = _now(now)
    sent = 0
    for row in db.session.execute(select(PlayLimit)).scalars().all():
        tz = ZoneInfo(row.timezone)
        local = now.astimezone(tz)
        monday = local.date() - timedelta(days=local.weekday() + 7)
        if row.summary_week == monday or local.weekday() > 2 or (local.weekday() == 0 and local.hour < 8):
            continue
        child = db.session.get(User, row.user_id)
        row.summary_week = monday
        db.session.commit()
        if child is None or not is_child(child) or child.state is False:
            continue
        week = week_summary(child.id, monday, tz, now)
        games = ', '.join(f"{game['name']} ({_hours_text(game['seconds'])})" for game in week['games'])
        notify_staff(
            kind='play_time', title=f"{child.name} played {_hours_text(week['total_seconds'])} last week",
            body=games or None, link='/family', pref_flag=None, min_role='admin')
        sent += 1
    return sent
