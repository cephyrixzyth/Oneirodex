"""Organize updates: audit, write-ahead and undo log for update folder moves."""
from alembic import op
import sqlalchemy as sa

revision = 'e5a1c9d3f7b2'
down_revision = 'b3c7e1a9d4f2'
branch_labels = None
depends_on = None


def upgrade():
    # First boot creates current mapped tables before replaying Alembic.
    if sa.inspect(op.get_bind()).has_table('update_moves'):
        return
    op.create_table(
        'update_moves',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('run_id', sa.String(36), nullable=False),
        sa.Column(
            'library_uuid', sa.String(36),
            sa.ForeignKey('libraries.uuid', ondelete='CASCADE'), nullable=False,
        ),
        sa.Column('game_uuid', sa.String(36), nullable=True),
        sa.Column('game_name', sa.String(255), nullable=True),
        sa.Column('folder_name', sa.String(512), nullable=False),
        sa.Column('source_relative', sa.Text(), nullable=False),
        sa.Column('destination_relative', sa.Text(), nullable=False),
        sa.Column('new_game_relative', sa.Text(), nullable=True),
        sa.Column('state', sa.String(16), nullable=False),
        sa.Column('error', sa.String(255), nullable=True),
        sa.Column('created_by', sa.Integer(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('moved_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('undone_at', sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index('ix_update_moves_run_id', 'update_moves', ['run_id'])
    op.create_index('ix_update_moves_library_uuid', 'update_moves', ['library_uuid'])
    op.create_index('ix_update_moves_state', 'update_moves', ['state'])


def downgrade():
    if op.get_bind().execute(sa.text("SELECT 1 FROM update_moves WHERE state = 'moving' LIMIT 1")).first():
        raise RuntimeError('Reconcile in-flight update moves before downgrading')
    op.drop_table('update_moves')
