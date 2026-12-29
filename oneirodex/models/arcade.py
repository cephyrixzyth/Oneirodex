"""A member's own arcade: named rooms on floors, what stands in them, and the files they brought."""
from oneirodex.models.household import _now
from oneirodex.models.orm import db

__all__ = ['ArcadeFile', 'ArcadeRoom']


def _owner():
    return db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True)


class ArcadeFile(db.Model):
    """A picture, a clip or a sound for a cabinet or a room."""

    __tablename__ = 'arcade_files'

    id = db.Column(db.Integer, primary_key=True)
    user_id = _owner()
    kind = db.Column(db.String(8), nullable=False)  # picture | clip | sound
    title = db.Column(db.String(120), nullable=False)
    file_name = db.Column(db.String(64), nullable=False, unique=True)
    media_type = db.Column(db.String(40), nullable=False)
    size_bytes = db.Column(db.BigInteger, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class ArcadeRoom(db.Model):
    __tablename__ = 'arcade_rooms'

    id = db.Column(db.Integer, primary_key=True)
    user_id = _owner()
    name = db.Column(db.String(40), nullable=False)
    #: 0 is the ground floor. Rooms of a floor stand in a row, by position.
    floor = db.Column(db.Integer, nullable=False, default=0)
    position = db.Column(db.Integer, nullable=False, default=0)
    look = db.Column(db.String(20), nullable=False, default='neon')
    #: Lamps that flicker now and then.
    flicker = db.Column(db.Boolean, nullable=False, default=False)
    #: Which new games get a cabinet here by themselves: '', all, arcade or console.
    fill = db.Column(db.String(8), nullable=False, default='')
    music_id = db.Column(db.Integer, db.ForeignKey('arcade_files.id', ondelete='SET NULL'), nullable=True)
    #: [{spot, games: [{uuid, core}], number, shape, ...}]; what is left out is chosen by the game.
    cabinets = db.Column(db.JSON, nullable=False, default=list)
    #: Games taken out of a room that fills itself, so they stay out.
    left_out = db.Column(db.JSON, nullable=False, default=list)
    #: Goes up with every change, so two devices do not undo each other's work.
    revision = db.Column(db.Integer, nullable=False, default=1)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)
