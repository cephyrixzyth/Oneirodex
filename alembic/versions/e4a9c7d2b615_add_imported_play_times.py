"""Hours played elsewhere, read from a file."""
from alembic import op
import sqlalchemy as sa

revision = 'e4a9c7d2b615'
down_revision = 'f1c4d7a2e863'
branch_labels = None
depends_on = None


def upgrade():
    if sa.inspect(op.get_bind()).has_table('imported_play_times'):
        return
    op.create_table(
        'imported_play_times',
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='CASCADE'), primary_key=True),
        sa.Column('seconds', sa.Integer(), nullable=False),
    )


def downgrade():
    op.drop_table('imported_play_times')
