"""Files Oneirodex has handed to a Noctiflux server, and what came back.

One row per submitted file. ``kind`` is ``game`` (a library file converted in
place, such as a disc image compressed to CHD) or ``download`` (a finished
download unpacked into a library folder). Rows are admin records, not a
member's, so they outlive the account that sent them.
"""
from datetime import datetime, timezone
from uuid import uuid4

from oneirodex.models.orm import db

__all__ = ['NoctifluxJob']


def _now():
    return datetime.now(timezone.utc)


class NoctifluxJob(db.Model):
    __tablename__ = 'noctiflux_jobs'

    id = db.Column(db.Integer, primary_key=True)
    uuid = db.Column(db.String(36), unique=True, nullable=False, default=lambda: str(uuid4()))
    kind = db.Column(db.String(16), nullable=False, default='game')
    game_uuid = db.Column(db.String(36), db.ForeignKey('games.uuid', ondelete='SET NULL'),
                          nullable=True, index=True)
    library_uuid = db.Column(db.String(36), db.ForeignKey('libraries.uuid', ondelete='SET NULL'),
                             nullable=True)
    requested_by = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='SET NULL'), nullable=True)
    recipe = db.Column(db.String(64), nullable=False)
    blueprint_id = db.Column(db.String(64), nullable=False)
    # queued -> sent -> processing -> finishing -> done | failed | cancelled
    status = db.Column(db.String(16), nullable=False, default='queued', index=True)
    source_path = db.Column(db.Text, nullable=False)
    remote_path = db.Column(db.Text, nullable=True)
    noctiflux_file_id = db.Column(db.String(64), nullable=True)
    output_path = db.Column(db.Text, nullable=True)
    destination_dir = db.Column(db.Text, nullable=True)
    bytes_before = db.Column(db.BigInteger, nullable=True)
    bytes_after = db.Column(db.BigInteger, nullable=True)
    # The game's identity hashes when it was sent, kept so a converted file
    # still answers to the DAT and RetroAchievements entries of the original.
    source_hashes = db.Column(db.JSON, nullable=True)
    originals_kept_at = db.Column(db.Text, nullable=True)
    message = db.Column(db.Text, nullable=True)
    attempts = db.Column(db.Integer, nullable=False, default=0)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)
    finished_at = db.Column(db.DateTime(timezone=True), nullable=True)

    ACTIVE = ('queued', 'sent', 'processing', 'finishing')

    def to_dict(self) -> dict:
        def iso(value):
            return value.isoformat() if value else None

        return {
            'uuid': self.uuid, 'kind': self.kind, 'game_uuid': self.game_uuid,
            'library_uuid': self.library_uuid, 'recipe': self.recipe,
            'blueprint_id': self.blueprint_id, 'status': self.status,
            'source_path': self.source_path, 'output_path': self.output_path,
            'destination_dir': self.destination_dir,
            'bytes_before': self.bytes_before, 'bytes_after': self.bytes_after,
            'originals_kept_at': self.originals_kept_at, 'message': self.message,
            'created_at': iso(self.created_at), 'finished_at': iso(self.finished_at),
        }
