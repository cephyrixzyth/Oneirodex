"""Keep the closest catalog candidates on each unmatched folder."""
from alembic import op
import sqlalchemy as sa

revision = 'b3c7e1a9d4f2'
down_revision = '71e4a025af32'
branch_labels = None
depends_on = None


def upgrade():
    columns = sa.inspect(op.get_bind()).get_columns('unmatched_folders')
    if any(column['name'] == 'match_candidates' for column in columns):
        return
    op.add_column('unmatched_folders', sa.Column('match_candidates', sa.JSON(), nullable=True))


def downgrade():
    op.drop_column('unmatched_folders', 'match_candidates')
