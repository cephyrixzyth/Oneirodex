"""Remember which app walkthroughs an account finished or skipped."""
from alembic import op
import sqlalchemy as sa

revision = '8b9c0d1e2f36'
down_revision = '7a8b9c0d1e25'
branch_labels = None
depends_on = None


def _has_column():
    inspector = sa.inspect(op.get_bind())
    return 'walkthroughs_done' in {
        column['name'] for column in inspector.get_columns('user_preferences')
    }


def upgrade():
    if not _has_column():
        op.add_column('user_preferences', sa.Column('walkthroughs_done', sa.Text(), nullable=True))


def downgrade():
    if _has_column():
        op.drop_column('user_preferences', 'walkthroughs_done')
