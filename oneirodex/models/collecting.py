"""Pictures of a copy, what it was worth over time, and the barcodes this household knows."""
from sqlalchemy import Date, Numeric

from oneirodex.models.household import _now
from oneirodex.models.orm import db

__all__ = ['CopyPhoto', 'CopyValue', 'KnownBarcode']


def _copy():
    return db.Column(db.Integer, db.ForeignKey('user_game_copies.id', ondelete='CASCADE'), nullable=False, index=True)


class CopyPhoto(db.Model):
    __tablename__ = 'copy_photos'

    id = db.Column(db.Integer, primary_key=True)
    copy_id = _copy()
    #: A WebP made here from what was sent, without its camera details.
    data = db.Column(db.LargeBinary, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class CopyValue(db.Model):
    """What a copy was worth on a day. The last answer of a day stands."""

    __tablename__ = 'copy_values'
    __table_args__ = (db.UniqueConstraint('copy_id', 'noted_on', name='uq_copy_values_day'),)

    id = db.Column(db.Integer, primary_key=True)
    copy_id = _copy()
    noted_on = db.Column(Date, nullable=False)
    value = db.Column(Numeric(10, 2), nullable=False)
    currency = db.Column(db.String(3), nullable=True)


class KnownBarcode(db.Model):
    """What a code on a box turned out to be, so it is only worked out once."""

    __tablename__ = 'known_barcodes'

    code = db.Column(db.String(14), primary_key=True)
    title = db.Column(db.String(255), nullable=False)
    system = db.Column(db.String(80), nullable=True)
    game_uuid = db.Column(db.String(36), db.ForeignKey('games.uuid', ondelete='SET NULL'), nullable=True, index=True)
