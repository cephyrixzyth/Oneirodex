"""A member's own notebook for a game, and the goals they set themselves."""
from sqlalchemy import Date

from oneirodex.models.household import _game, _member, _now
from oneirodex.models.orm import db

__all__ = ['GameNotebook', 'ImportedPlayTime', 'PlayGoal']


class GameNotebook(db.Model):
    __tablename__ = 'game_notebooks'

    user_id = _member(primary_key=True)
    game_uuid = _game(primary_key=True)
    text = db.Column(db.Text, nullable=False, default='')
    #: ``[{'text': ..., 'done': bool}]`` in the member's order.
    items = db.Column(db.JSON, nullable=False, default=list)
    #: Achievements the member is working on, by their RetroAchievements id.
    pins = db.Column(db.JSON, nullable=False, default=list)
    #: The rest of the household may read the text and the checklist.
    shared = db.Column(db.Boolean, nullable=False, default=False)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)


class PlayGoal(db.Model):
    """Progress is never stored: it is counted from play sessions and play status."""

    __tablename__ = 'play_goals'

    id = db.Column(db.Integer, primary_key=True)
    user_id = _member(nullable=False, index=True)
    kind = db.Column(db.String(16), nullable=False)  # hours | games | finish | game
    target = db.Column(db.Integer, nullable=False, default=1)
    period = db.Column(db.String(8), nullable=True)  # week | month | year; None for one game
    game_uuid = _game(nullable=True, index=True)
    due_on = db.Column(Date, nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class ImportedPlayTime(db.Model):
    """What a file said a member played a game elsewhere. Part of the game's total, and taken out with it."""

    __tablename__ = 'imported_play_times'

    user_id = _member(primary_key=True)
    game_uuid = _game(primary_key=True)
    seconds = db.Column(db.Integer, nullable=False)
