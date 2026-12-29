"""Goals a member sets themselves: hours, new games or finished games in a week, month or year, or one game to finish.

Nothing is ticked off by hand. Progress is counted from play sessions and
play status in the member's own time zone, and a repeating goal starts again
with each period.
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import func, select

from oneirodex.models import Game, PlayGoal, PlaySession, user_game_status
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.play_habits import _clamp_offset

MAX_GOALS = 12
#: The largest target that still makes sense for each repeating kind.
KINDS = {'hours': 8760, 'games': 1000, 'finish': 1000}
PERIODS = ('week', 'month', 'year')
FINISHED = ('beaten', 'completed')


def _period(name: str, today: date) -> tuple[date, date]:
    """First day, and the day after the last."""
    if name == 'week':
        start = today - timedelta(days=today.weekday())
        return start, start + timedelta(days=7)
    if name == 'month':
        start = today.replace(day=1)
        return start, (start + timedelta(days=32)).replace(day=1)
    return date(today.year, 1, 1), date(today.year + 1, 1, 1)


def _done(goal: PlayGoal, start: date, end: date, shift: timedelta) -> int:
    lower, upper = (datetime.combine(day, time()) - shift for day in (start, end))
    if goal.kind == 'finish':
        when = user_game_status.c.updated_at
        return db.session.execute(select(func.count()).select_from(user_game_status).where(
            user_game_status.c.user_id == goal.user_id, user_game_status.c.status.in_(FINISHED),
            when >= lower, when < upper)).scalar_one()
    count = (func.count(PlaySession.game_uuid.distinct()) if goal.kind == 'games'
             else func.coalesce(func.sum(PlaySession.duration_seconds), 0))
    found = db.session.execute(select(count).where(
        PlaySession.user_id == goal.user_id, PlaySession.duration_seconds > 0,
        PlaySession.started_at >= lower, PlaySession.started_at < upper)).scalar_one()
    return int(found) // 3600 if goal.kind == 'hours' else int(found)


def view(user, offset_minutes=0, *, now: datetime | None = None) -> list[dict]:
    from oneirodex.utils.library_acl import user_can_access_game

    shift = timedelta(minutes=_clamp_offset(offset_minutes))
    today = ((now or datetime.now(timezone.utc)) + shift).date()
    goals = db.session.execute(
        select(PlayGoal).filter_by(user_id=user.id).order_by(PlayGoal.created_at, PlayGoal.id)).scalars().all()
    # A game this member may no longer open keeps its goal, without its name.
    titles = {game.uuid: game.name if user_can_access_game(user, game) else None
              for game in db.session.execute(select(Game).where(
                  Game.uuid.in_([goal.game_uuid for goal in goals if goal.game_uuid]))).scalars()}
    finished = set(db.session.execute(select(user_game_status.c.game_uuid).where(
        user_game_status.c.user_id == user.id, user_game_status.c.status.in_(FINISHED),
        user_game_status.c.game_uuid.in_(titles))).scalars())
    rows = []
    for goal in goals:
        row = {'id': goal.id, 'kind': goal.kind, 'target': goal.target, 'period': goal.period, 'game': None}
        if goal.kind == 'game':
            row['game'] = {'uuid': goal.game_uuid, 'name': titles.get(goal.game_uuid)}
            row['progress'] = int(goal.game_uuid in finished)
            row['ends_on'] = goal.due_on.isoformat() if goal.due_on else None
            row['days_left'] = max(0, (goal.due_on - today).days) if goal.due_on else None
            row['late'] = bool(goal.due_on and goal.due_on < today and not row['progress'])
        else:
            start, end = _period(goal.period, today)
            row['progress'] = _done(goal, start, end, shift)
            row['ends_on'] = (end - timedelta(days=1)).isoformat()
            row['days_left'] = (end - today).days - 1
            row['late'] = False
        row['reached'] = row['progress'] >= goal.target
        rows.append(row)
    return rows


def add(user, body: dict) -> None:
    from oneirodex.utils.library_acl import user_can_access_game

    if db.session.execute(select(func.count()).select_from(PlayGoal).filter_by(user_id=user.id)).scalar_one() >= MAX_GOALS:
        raise ValueError(f'You can have {MAX_GOALS} goals at a time')
    kind = body.get('kind')
    goal = PlayGoal(user_id=user.id, kind=kind, target=1)
    if kind == 'game':
        game = db.session.execute(select(Game).filter_by(uuid=str(body.get('game_uuid') or ''))).scalars().first()
        if game is None or not user_can_access_game(user, game):
            raise LookupError('Game not found')
        goal.game_uuid = game.uuid
        if body.get('due_on'):
            try:
                goal.due_on = date.fromisoformat(str(body['due_on']))
            except ValueError:
                raise ValueError('Choose a date') from None
    elif kind in KINDS:
        target = body.get('target')
        if isinstance(target, bool) or not isinstance(target, int) or not 1 <= target <= KINDS[kind]:
            raise ValueError(f'Choose a number from 1 to {KINDS[kind]}')
        if body.get('period') not in PERIODS:
            raise ValueError('Choose a week, a month or a year')
        goal.target, goal.period = target, body['period']
    else:
        raise ValueError('Choose what the goal counts')
    db.session.add(goal)
    db.session.commit()


def remove(user, goal_id: int) -> None:
    goal = db.session.get(PlayGoal, goal_id)
    if goal is None or goal.user_id != user.id:
        raise LookupError('Goal not found')
    db.session.delete(goal)
    db.session.commit()
