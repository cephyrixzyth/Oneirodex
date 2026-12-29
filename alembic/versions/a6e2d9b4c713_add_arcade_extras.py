"""Rules for a room of the arcade, and kept rooms and cabinets that other members may copy."""
from alembic import op
import sqlalchemy as sa

revision = 'a6e2d9b4c713'
down_revision = 'f1c4d7a2e863'
branch_labels = None
depends_on = None


def _has(table, column):
    return column in {item['name'] for item in sa.inspect(op.get_bind()).get_columns(table)}


def upgrade():
    if not _has('arcade_rooms', 'rules'):
        op.add_column('arcade_rooms', sa.Column('rules', sa.JSON(), nullable=False, server_default='[]'))
        # Only for the rows that are there; new ones get theirs from the model.
        op.alter_column('arcade_rooms', 'rules', server_default=None)
    if not _has('arcade_layouts', 'shared'):
        op.add_column('arcade_layouts', sa.Column('shared', sa.Boolean(), nullable=False, server_default=sa.false()))
        op.alter_column('arcade_layouts', 'shared', server_default=None)


def downgrade():
    op.drop_column('arcade_layouts', 'shared')
    op.drop_column('arcade_rooms', 'rules')
