"""Companion command queue in the database."""
from alembic import op
import sqlalchemy as sa

revision = 'c7d1e4a9b3f2'
down_revision = '6f7a8b9c0d14'
branch_labels = None
depends_on = None


def upgrade():
    if 'client_commands' in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        'client_commands',
        sa.Column('seq', sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column('id', sa.String(36), nullable=False, unique=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('game_uuid', sa.String(64), nullable=False),
        sa.Column('action', sa.String(32), nullable=False),
        sa.Column('status', sa.String(16), nullable=False),
        sa.Column('kind', sa.String(16), nullable=True),
        sa.Column('version_uuid', sa.String(64), nullable=True),
        sa.Column('path', sa.Text(), nullable=True),
        sa.Column('select_item', sa.Boolean(), nullable=True),
        sa.Column('target_device_id', sa.String(128), nullable=True),
        sa.Column('claimed_device_id', sa.String(128), nullable=True),
        sa.Column('lease_id', sa.String(36), nullable=True),
        sa.Column('attempts', sa.Integer(), nullable=False),
        sa.Column('result', sa.String(64), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('claimed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('retry_at', sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index('ix_client_commands_user_id', 'client_commands', ['user_id'])


def downgrade():
    op.drop_index('ix_client_commands_user_id', table_name='client_commands')
    op.drop_table('client_commands')
