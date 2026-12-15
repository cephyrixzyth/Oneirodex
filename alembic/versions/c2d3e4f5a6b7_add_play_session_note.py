"""A member's own note on a play session (INSP-19)."""
from alembic import op
import sqlalchemy as sa

revision = 'c2d3e4f5a6b7'
down_revision = 'b1c2d3e4f5a6'
branch_labels = None
depends_on = None


def upgrade():
    columns = sa.inspect(op.get_bind()).get_columns('play_sessions')
    if any(column['name'] == 'note' for column in columns):
        return
    op.add_column('play_sessions', sa.Column('note', sa.Text(), nullable=True))


def downgrade():
    op.drop_column('play_sessions', 'note')
