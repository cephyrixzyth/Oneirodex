"""How a member arranged the 3D library room."""
from oneirodex.models.household import _now
from oneirodex.models.orm import db

__all__ = ['MemberRoom']


class MemberRoom(db.Model):
    __tablename__ = 'member_rooms'

    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    #: The room it is built in; empty follows the member's own theme.
    theme = db.Column(db.String(60), nullable=False, default='', server_default='')
    #: [{kind, x, z, turn, game_uuid?}], in metres from the middle of the room.
    pieces = db.Column(db.JSON, nullable=False, default=list)
    open_to_friends = db.Column(db.Boolean, nullable=False, default=False, server_default=db.text('false'))
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)
