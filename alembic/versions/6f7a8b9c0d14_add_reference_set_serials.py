"""Disc serials listed by a reference DAT, one row per serial."""
from alembic import op
import sqlalchemy as sa

revision = '6f7a8b9c0d14'
down_revision = '5e6f7a8b9c03'
branch_labels = None
depends_on = None


def upgrade():
    if 'reference_set_serials' in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        'reference_set_serials',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('set_id', sa.Integer(), sa.ForeignKey('reference_sets.id', ondelete='CASCADE'), nullable=False),
        sa.Column('serial', sa.String(32), nullable=False),
        sa.Column('name', sa.String(512), nullable=False),
        sa.Column('normalized_name', sa.String(512), nullable=False),
    )
    op.create_index('ix_reference_set_serials_set_serial', 'reference_set_serials', ['set_id', 'serial'])


def downgrade():
    op.drop_index('ix_reference_set_serials_set_serial', table_name='reference_set_serials')
    op.drop_table('reference_set_serials')
