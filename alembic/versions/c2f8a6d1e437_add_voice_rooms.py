"""Household voice, browser to browser: who is in a room, and how their browsers find each other."""
from alembic import op
import sqlalchemy as sa

revision = 'c2f8a6d1e437'
down_revision = 'a7c2e9f4b158'
branch_labels = None
depends_on = None


def _seat(name):
    return sa.Column(name, sa.Integer(), sa.ForeignKey('voice_seats.id', ondelete='CASCADE'), nullable=False)


def upgrade():
    have = sa.inspect(op.get_bind()).get_table_names()
    if 'voice_seats' not in have:
        op.create_table(
            'voice_seats',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('room', sa.String(96), nullable=False),
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            *(sa.Column(name, sa.Boolean(), nullable=False) for name in ('listening', 'muted', 'sharing')),
            sa.Column('seen_at', sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index('ix_voice_seats_room', 'voice_seats', ['room'])
        op.create_index('ix_voice_seats_user_id', 'voice_seats', ['user_id'])
    if 'voice_signals' not in have:
        op.create_table(
            'voice_signals',
            sa.Column('id', sa.Integer(), primary_key=True),
            _seat('from_seat'),
            _seat('to_seat'),
            sa.Column('body', sa.JSON(), nullable=False),
        )
        op.create_index('ix_voice_signals_from_seat', 'voice_signals', ['from_seat'])
        op.create_index('ix_voice_signals_to_seat', 'voice_signals', ['to_seat'])


def downgrade():
    op.drop_table('voice_signals')
    op.drop_table('voice_seats')
