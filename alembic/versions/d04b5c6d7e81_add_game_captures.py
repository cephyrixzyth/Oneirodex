"""Screenshots and clips found in the captures folder."""
from alembic import op
import sqlalchemy as sa

revision = 'd04b5c6d7e81'
down_revision = 'cf3a4b5c6d70'
branch_labels = None
depends_on = None


def _exists():
    return 'game_captures' in sa.inspect(op.get_bind()).get_table_names()


def upgrade():
    if _exists():
        return
    op.create_table(
        'game_captures',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('path', sa.String(1024), nullable=False, unique=True),
        sa.Column('kind', sa.String(8), nullable=False),
        sa.Column('size', sa.BigInteger(), nullable=False),
        sa.Column('modified', sa.BigInteger(), nullable=False),
        sa.Column('taken_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('owner_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=True),
        sa.Column('shared', sa.Boolean(), nullable=False),
        sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='SET NULL'), nullable=True),
        sa.Column('session_id', sa.Integer(), sa.ForeignKey('play_sessions.id', ondelete='SET NULL'), nullable=True),
        sa.Column('matched_by', sa.String(8), nullable=True),
    )
    for column in ('taken_at', 'owner_id', 'game_uuid', 'session_id'):
        op.create_index(f'ix_game_captures_{column}', 'game_captures', [column])


def downgrade():
    if _exists():
        op.drop_table('game_captures')
