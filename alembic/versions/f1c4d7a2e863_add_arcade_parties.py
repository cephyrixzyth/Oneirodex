"""Friends together in one arcade: the party, who is in it, and how their browsers find each other."""
from alembic import op
import sqlalchemy as sa

revision = 'f1c4d7a2e863'
down_revision = 'd8f3b6c2e491'
branch_labels = None
depends_on = None


def _seat(name):
    return sa.Column(name, sa.Integer(), sa.ForeignKey('arcade_seats.id', ondelete='CASCADE'), nullable=False)


def upgrade():
    have = sa.inspect(op.get_bind()).get_table_names()
    if 'arcade_parties' not in have:
        op.create_table(
            'arcade_parties',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('host_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'),
                      nullable=False, unique=True),
            *(sa.Column(name, sa.Boolean(), nullable=False) for name in ('open_to_friends', 'locked', 'guests_move')),
            *(sa.Column(name, sa.JSON(), nullable=False) for name in ('invited', 'barred', 'silenced', 'place')),
            sa.Column('turn', sa.Integer(), nullable=False),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        )
    if 'arcade_seats' not in have:
        op.create_table(
            'arcade_seats',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('party_id', sa.Integer(), sa.ForeignKey('arcade_parties.id', ondelete='CASCADE'), nullable=False),
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('look', sa.JSON(), nullable=False),
            sa.Column('playing', sa.String(36), nullable=True),
            sa.Column('seen_at', sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index('ix_arcade_seats_party_id', 'arcade_seats', ['party_id'])
        op.create_index('ix_arcade_seats_user_id', 'arcade_seats', ['user_id'])
    if 'arcade_signals' not in have:
        op.create_table(
            'arcade_signals',
            sa.Column('id', sa.Integer(), primary_key=True),
            _seat('from_seat'),
            _seat('to_seat'),
            sa.Column('body', sa.JSON(), nullable=False),
        )
        op.create_index('ix_arcade_signals_from_seat', 'arcade_signals', ['from_seat'])
        op.create_index('ix_arcade_signals_to_seat', 'arcade_signals', ['to_seat'])


def downgrade():
    op.drop_table('arcade_signals')
    op.drop_table('arcade_seats')
    op.drop_table('arcade_parties')
