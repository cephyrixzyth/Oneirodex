"""Accent, text size, spacing, motion, menu size and panel titles per member."""
from alembic import op
import sqlalchemy as sa

revision = 'a4f7c1e9b2d6'
down_revision = 'b4e8d2a6f917'
branch_labels = None
depends_on = None

TABLE = 'user_preferences'


def _has_column():
    return 'look' in {column['name'] for column in sa.inspect(op.get_bind()).get_columns(TABLE)}


def upgrade():
    if not _has_column():
        op.add_column(TABLE, sa.Column('look', sa.JSON(), nullable=True))


def downgrade():
    if _has_column():
        op.drop_column(TABLE, 'look')
