"""Private RSS/JSON feeds of a member's lists, by hashed token (INSP-26)."""
from alembic import op
import sqlalchemy as sa

revision = '45eb4a588126'
down_revision = 'c2d3e4f5a6b7'
branch_labels = None
depends_on = None


def upgrade():
    if 'list_feeds' in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        'list_feeds',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('kind', sa.String(16), nullable=False),
        sa.Column('collection_uuid', sa.String(36), nullable=True),
        sa.Column('token_hash', sa.String(64), nullable=False, unique=True),
        sa.Column('token_hint', sa.String(8), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('last_read_at', sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index('ix_list_feeds_user_id', 'list_feeds', ['user_id'])


def downgrade():
    op.drop_index('ix_list_feeds_user_id', table_name='list_feeds')
    op.drop_table('list_feeds')
