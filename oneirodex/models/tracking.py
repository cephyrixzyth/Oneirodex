"""Board games and their plays, money spent in games, repeating tasks, and lists for a game night."""
from sqlalchemy import Date, Numeric, SmallInteger

from oneirodex.models.household import _game, _member, _now
from oneirodex.models.orm import db

__all__ = ['BoardGame', 'BoardGamePlay', 'GameSpend', 'RepeatingTask', 'NightItem']


class BoardGame(db.Model):
    """A board game somebody in the household has. Everybody at home sees it."""

    __tablename__ = 'board_games'

    id = db.Column(db.Integer, primary_key=True)
    user_id = _member(nullable=False, index=True)
    name = db.Column(db.String(200), nullable=False)
    year = db.Column(SmallInteger, nullable=True)
    min_players = db.Column(SmallInteger, nullable=True)
    max_players = db.Column(SmallInteger, nullable=True)
    minutes = db.Column(SmallInteger, nullable=True)
    note = db.Column(db.String(500), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class BoardGamePlay(db.Model):
    __tablename__ = 'board_game_plays'

    id = db.Column(db.Integer, primary_key=True)
    board_game_id = db.Column(db.Integer, db.ForeignKey('board_games.id', ondelete='CASCADE'), nullable=False,
                              index=True)
    user_id = _member('SET NULL', nullable=True)  # who wrote it down
    played_on = db.Column(Date, nullable=False)
    #: More than one when they come from another tracker, which only gave a number.
    times = db.Column(SmallInteger, nullable=False, default=1)
    minutes = db.Column(SmallInteger, nullable=True)
    #: ``[{'name': ..., 'score': text | None, 'won': bool}]``
    players = db.Column(db.JSON, nullable=False, default=list)
    note = db.Column(db.String(500), nullable=True)


class GameSpend(db.Model):
    """Money a member put into a game after getting it."""

    __tablename__ = 'game_spends'

    id = db.Column(db.Integer, primary_key=True)
    user_id = _member(nullable=False, index=True)
    game_uuid = _game(nullable=False, index=True)
    spent_on = db.Column(Date, nullable=False)
    amount = db.Column(Numeric(10, 2), nullable=False)
    currency = db.Column(db.String(3), nullable=True)
    what = db.Column(db.String(120), nullable=True)


class RepeatingTask(db.Model):
    """Something a member does in a game every day or every week."""

    __tablename__ = 'repeating_tasks'

    id = db.Column(db.Integer, primary_key=True)
    user_id = _member(nullable=False, index=True)
    game_uuid = _game(nullable=True)
    title = db.Column(db.String(120), nullable=False)
    #: The day a weekly task starts again, 0 is Monday. None is a daily task.
    weekday = db.Column(SmallInteger, nullable=True)
    done_on = db.Column(Date, nullable=True)
    #: What ``done_on`` and ``streak`` were before, to take back a slip.
    before = db.Column(db.JSON, nullable=True)
    streak = db.Column(db.Integer, nullable=False, default=0)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class NightItem(db.Model):
    """What somebody brings to a game night, or paid for it."""

    __tablename__ = 'game_night_items'

    id = db.Column(db.Integer, primary_key=True)
    night_id = db.Column(db.Integer, db.ForeignKey('game_nights.id', ondelete='CASCADE'), nullable=False, index=True)
    #: Nobody yet, for a thing still to be brought.
    user_id = _member('SET NULL', nullable=True)
    text = db.Column(db.String(120), nullable=False)
    #: None for a thing to bring.
    amount = db.Column(Numeric(10, 2), nullable=True)
    currency = db.Column(db.String(3), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
