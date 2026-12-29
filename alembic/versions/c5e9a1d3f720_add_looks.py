"""Bookmarks in walkthroughs, and a member's own room."""
from alembic import op
import sqlalchemy as sa

revision = 'c5e9a1d3f720'
down_revision = 'a9d2c4e6f815'
branch_labels = None
depends_on = None


def _inspector():
    return sa.inspect(op.get_bind())


def _has_bookmarks():
    return 'bookmarks' in {column['name'] for column in _inspector().get_columns('user_guide_places')}


def upgrade():
    if not _has_bookmarks():
        op.add_column('user_guide_places', sa.Column('bookmarks', sa.JSON(), nullable=True))
    if not _inspector().has_table('member_rooms'):
        op.create_table(
            'member_rooms',
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True),
            sa.Column('theme', sa.String(60), nullable=False, server_default=''),
            sa.Column('pieces', sa.JSON(), nullable=False),
            sa.Column('open_to_friends', sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        )


def downgrade():
    if _inspector().has_table('member_rooms'):
        op.drop_table('member_rooms')
    if _has_bookmarks():
        op.drop_column('user_guide_places', 'bookmarks')
