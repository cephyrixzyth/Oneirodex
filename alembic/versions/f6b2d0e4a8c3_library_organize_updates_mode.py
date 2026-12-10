"""Per-library Organize updates mode after each scan (off, plan, move)."""
from alembic import op
import sqlalchemy as sa

revision = 'f6b2d0e4a8c3'
down_revision = 'e5a1c9d3f7b2'
branch_labels = None
depends_on = None


def upgrade():
    columns = sa.inspect(op.get_bind()).get_columns('libraries')
    if any(column['name'] == 'organize_updates_mode' for column in columns):
        return
    op.add_column(
        'libraries',
        sa.Column('organize_updates_mode', sa.String(16), nullable=False, server_default='off'),
    )


def downgrade():
    op.drop_column('libraries', 'organize_updates_mode')
