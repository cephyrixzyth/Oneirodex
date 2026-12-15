"""Short-code device pairing requests (INSP-12)."""
from alembic import op
import sqlalchemy as sa

revision = '7d1e2f3a4b5c'
down_revision = '24c4ad05951a'
branch_labels = None
depends_on = None


def upgrade():
    if 'device_pairings' in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        'device_pairings',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('pairing_id', sa.String(36), nullable=False, unique=True),
        sa.Column('code', sa.String(16), nullable=False),
        sa.Column('poll_secret_hash', sa.String(64), nullable=False),
        sa.Column('device_name', sa.String(100), nullable=False),
        sa.Column('preset', sa.String(16), nullable=False),
        sa.Column('status', sa.String(16), nullable=False),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_device_pairings_code', 'device_pairings', ['code'])
    op.create_index('ix_device_pairings_user_id', 'device_pairings', ['user_id'])


def downgrade():
    op.drop_index('ix_device_pairings_user_id', table_name='device_pairings')
    op.drop_index('ix_device_pairings_code', table_name='device_pairings')
    op.drop_table('device_pairings')
