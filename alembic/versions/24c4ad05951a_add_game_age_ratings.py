"""Age ratings on games for child access (INSP-17)."""
from alembic import op
import sqlalchemy as sa

revision = '24c4ad05951a'
down_revision = '45eb4a588126'
branch_labels = None
depends_on = None


def upgrade():
    columns = {column['name'] for column in sa.inspect(op.get_bind()).get_columns('games')}
    if 'age_rating_years' not in columns:
        op.add_column('games', sa.Column('age_rating_years', sa.Integer(), nullable=True))
    if 'age_ratings' not in columns:
        op.add_column('games', sa.Column('age_ratings', sa.JSON(), nullable=True))


def downgrade():
    op.drop_column('games', 'age_ratings')
    op.drop_column('games', 'age_rating_years')
