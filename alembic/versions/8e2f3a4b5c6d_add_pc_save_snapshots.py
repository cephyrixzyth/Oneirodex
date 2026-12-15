"""PC save snapshots for cross-device save sync (INSP-1)."""
from alembic import op
import sqlalchemy as sa

revision = '8e2f3a4b5c6d'
down_revision = '7d1e2f3a4b5c'
branch_labels = None
depends_on = None


def upgrade():
    if 'pc_save_snapshots' in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        'pc_save_snapshots',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='CASCADE'), nullable=False),
        sa.Column('revision', sa.Integer(), nullable=False),
        sa.Column('parent_revision', sa.Integer(), nullable=True),
        sa.Column('device_name', sa.String(100), nullable=False),
        sa.Column('content_sha256', sa.String(64), nullable=False),
        sa.Column('size_bytes', sa.BigInteger(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('user_id', 'game_uuid', 'revision', name='uq_pc_save_revision'),
    )
    op.create_index('ix_pc_save_snapshots_user_id', 'pc_save_snapshots', ['user_id'])
    op.create_index('ix_pc_save_snapshots_game_uuid', 'pc_save_snapshots', ['game_uuid'])


def downgrade():
    op.drop_index('ix_pc_save_snapshots_game_uuid', table_name='pc_save_snapshots')
    op.drop_index('ix_pc_save_snapshots_user_id', table_name='pc_save_snapshots')
    op.drop_table('pc_save_snapshots')
