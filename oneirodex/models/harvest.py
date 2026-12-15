"""Member records added by the capability-harvest features.

Every row here belongs to one member and goes with their account.
"""
from datetime import datetime, timezone

from sqlalchemy import Date, Numeric

from oneirodex.models.orm import db

__all__ = ['UserGameCopy']


def _now():
    return datetime.now(timezone.utc)


class UserGameCopy(db.Model):
    """A copy of a game a member keeps (INSP-18): physical detail, private to them.

    Condition, completeness, price, shelf location and who borrowed it never
    appear in another member's view or in a library export.
    """

    __tablename__ = 'user_game_copies'

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True)
    game_uuid = db.Column(db.String(36), db.ForeignKey('games.uuid', ondelete='CASCADE'), nullable=False, index=True)
    kind = db.Column(db.String(16), nullable=False, default='physical')  # physical | digital
    edition = db.Column(db.String(120), nullable=True)
    region = db.Column(db.String(32), nullable=True)
    condition = db.Column(db.String(16), nullable=True)  # sealed | mint | good | fair | poor
    completeness = db.Column(db.String(16), nullable=True)  # cib | boxed | loose | manual
    price_paid = db.Column(Numeric(10, 2), nullable=True)
    currency = db.Column(db.String(3), nullable=True)
    acquired_on = db.Column(Date, nullable=True)
    location = db.Column(db.String(120), nullable=True)
    lent_to = db.Column(db.String(120), nullable=True)
    lent_on = db.Column(Date, nullable=True)
    notes = db.Column(db.Text, nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)

    def to_dict(self):
        return {
            'id': self.id,
            'game_uuid': self.game_uuid,
            'kind': self.kind,
            'edition': self.edition,
            'region': self.region,
            'condition': self.condition,
            'completeness': self.completeness,
            'price_paid': str(self.price_paid) if self.price_paid is not None else None,
            'currency': self.currency,
            'acquired_on': self.acquired_on.isoformat() if self.acquired_on else None,
            'location': self.location,
            'lent_to': self.lent_to,
            'lent_on': self.lent_on.isoformat() if self.lent_on else None,
            'notes': self.notes,
            'updated_at': self.updated_at.isoformat() if self.updated_at else None,
        }
