"""Copies of an admin's own GOG installers."""
from alembic import op
import sqlalchemy as sa

revision = 'e15c6d7e8f92'
down_revision = 'd04b5c6d7e81'
branch_labels = None
depends_on = None


def _exists():
    return 'gog_copies' in sa.inspect(op.get_bind()).get_table_names()


def upgrade():
    if _exists():
        return
    op.create_table(
        'gog_copies',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('owner_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('product_id', sa.String(32), nullable=False),
        sa.Column('title', sa.String(255), nullable=False),
        sa.Column('system', sa.String(8), nullable=False),
        sa.Column('language', sa.String(16), nullable=False),
        sa.Column('extras', sa.Boolean(), nullable=False),
        sa.Column('status', sa.String(12), nullable=False),
        sa.Column('error', sa.String(300), nullable=True),
        sa.Column('version', sa.String(128), nullable=True),
        sa.Column('newer', sa.String(128), nullable=True),
        sa.Column('folder', sa.String(200), nullable=False),
        sa.Column('done_bytes', sa.BigInteger(), nullable=False),
        sa.Column('total_bytes', sa.BigInteger(), nullable=False),
        sa.Column('files', sa.JSON(), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('checked_at', sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint('product_id', 'system', 'language', name='uq_gog_copy'),
    )
    for column in ('owner_id', 'status'):
        op.create_index(f'ix_gog_copies_{column}', 'gog_copies', [column])


def downgrade():
    if _exists():
        op.drop_table('gog_copies')
