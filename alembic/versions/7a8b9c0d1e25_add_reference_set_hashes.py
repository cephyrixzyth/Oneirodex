"""Hashes of the dumps a reference DAT lists beyond its one entry per title."""
from alembic import op
import sqlalchemy as sa

revision = '7a8b9c0d1e25'
down_revision = 'c7d1e4a9b3f2'
branch_labels = None
depends_on = None


def upgrade():
    if 'reference_set_hashes' in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        'reference_set_hashes',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('set_id', sa.Integer(), sa.ForeignKey('reference_sets.id', ondelete='CASCADE'), nullable=False),
        sa.Column('name', sa.String(512), nullable=False),
        sa.Column('normalized_name', sa.String(512), nullable=False),
        sa.Column('crc', sa.String(16), nullable=True),
        sa.Column('md5', sa.String(32), nullable=True),
        sa.Column('sha1', sa.String(40), nullable=True),
    )
    op.create_index('ix_reference_set_hashes_crc', 'reference_set_hashes', ['crc'])
    op.create_index('ix_reference_set_hashes_md5', 'reference_set_hashes', ['md5'])
    op.create_index('ix_reference_set_hashes_sha1', 'reference_set_hashes', ['sha1'])


def downgrade():
    op.drop_index('ix_reference_set_hashes_sha1', table_name='reference_set_hashes')
    op.drop_index('ix_reference_set_hashes_md5', table_name='reference_set_hashes')
    op.drop_index('ix_reference_set_hashes_crc', table_name='reference_set_hashes')
    op.drop_table('reference_set_hashes')
