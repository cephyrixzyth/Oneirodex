"""What a member does in a game every day or every week, ticked off until it starts again."""
from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy import select

from oneirodex.models import Game, RepeatingTask
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.board_games import text

MAX_TASKS = 100


def _today(value) -> date:
    """The member's own day. It is at most one off the server's."""
    try:
        found = date.fromisoformat(str(value or ''))
    except ValueError:
        raise ValueError('Send today as a date') from None
    if abs(found - date.today()) > timedelta(days=1):
        raise ValueError('The clock of this device is wrong')
    return found


def round_start(task: RepeatingTask, today: date) -> date:
    """The first day of the round a day belongs to."""
    if task.weekday is None:
        return today
    return today - timedelta(days=(today.weekday() - task.weekday) % 7)


def _row(task: RepeatingTask, today: date, names: dict) -> dict:
    start = round_start(task, today)
    length = timedelta(days=1 if task.weekday is None else 7)
    done = task.done_on is not None and task.done_on >= start
    kept = task.done_on is not None and task.done_on >= start - length
    return {'id': task.id, 'title': task.title, 'weekday': task.weekday, 'done': done,
            'streak': task.streak if kept else 0, 'again_on': (start + length).isoformat(),
            'game': {'uuid': task.game_uuid, 'name': names[task.game_uuid]} if task.game_uuid in names else None}


def listing(user, today) -> dict:
    today = _today(today)
    rows = db.session.execute(select(RepeatingTask).filter_by(user_id=user.id)
                              .order_by(RepeatingTask.weekday.is_not(None), RepeatingTask.id)).scalars().all()
    names = dict(db.session.execute(select(Game.uuid, Game.name).where(
        Game.uuid.in_({row.game_uuid for row in rows if row.game_uuid}))).all())
    return {'tasks': [_row(row, today, names) for row in rows]}


def _find(user, task_id: int) -> RepeatingTask:
    row = db.session.get(RepeatingTask, task_id)
    if row is None or row.user_id != user.id:
        raise LookupError('Task not found')
    return row


def add(user, fields: dict, game=None) -> dict:
    title = text(fields.get('title'), 120)
    weekday = fields.get('weekday')
    if not title:
        raise ValueError('Say what the task is')
    if weekday is not None and (type(weekday) is not int or not 0 <= weekday <= 6):
        raise ValueError('Choose a day of the week')
    if db.session.query(RepeatingTask.id).filter_by(user_id=user.id).count() >= MAX_TASKS:
        raise ValueError(f'You can keep at most {MAX_TASKS} tasks')
    db.session.add(RepeatingTask(user_id=user.id, title=title, weekday=weekday, streak=0,
                                 game_uuid=game.uuid if game else None))
    db.session.commit()
    return listing(user, fields.get('today'))


def tick(user, task_id: int, fields: dict) -> dict:
    task, today = _find(user, task_id), _today(fields.get('today'))
    start = round_start(task, today)
    done = task.done_on is not None and task.done_on >= start
    if fields.get('done') is True and not done:
        length = timedelta(days=1 if task.weekday is None else 7)
        task.before = {'done_on': task.done_on.isoformat() if task.done_on else None, 'streak': task.streak}
        task.streak = task.streak + 1 if task.done_on and task.done_on >= start - length else 1
        task.done_on = today
    elif fields.get('done') is False and done:
        before = task.before or {}
        task.done_on = date.fromisoformat(before['done_on']) if before.get('done_on') else None
        task.streak, task.before = int(before.get('streak') or 0), None
        if task.done_on and task.done_on >= start:
            task.done_on, task.streak = None, 0
    db.session.commit()
    return listing(user, fields.get('today'))


def remove(user, task_id: int, today) -> dict:
    db.session.delete(_find(user, task_id))
    db.session.commit()
    return listing(user, today)
