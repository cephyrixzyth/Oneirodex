"""Living rooms in the arcade: things that lie anywhere, own wallpaper, and kept copies of rooms."""
from alembic import op
import sqlalchemy as sa

revision = 'b4e8d2a6f917'
down_revision = 'a9d2c4e6f815'
branch_labels = None
depends_on = None


def _columns():
    return (
        sa.Column('kind', sa.String(8), nullable=False, server_default='hall'),
        sa.Column('things', sa.JSON(), nullable=False, server_default='[]'),
        sa.Column('paper', sa.JSON(), nullable=False, server_default='{}'),
    )


def upgrade():
    inspector = sa.inspect(op.get_bind())
    have = {column['name'] for column in inspector.get_columns('arcade_rooms')}
    for column in _columns():
        if column.name not in have:
            op.add_column('arcade_rooms', column)
            op.alter_column('arcade_rooms', column.name, server_default=None)
    if 'arcade_layouts' not in inspector.get_table_names():
        op.create_table(
            'arcade_layouts',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False,
                      index=True),
            sa.Column('name', sa.String(40), nullable=False),
            sa.Column('body', sa.JSON(), nullable=False),
            sa.Column('picture', sa.Text(), nullable=False),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        )


def downgrade():
    op.drop_table('arcade_layouts')
    for column in reversed(_columns()):
        op.drop_column('arcade_rooms', column.name)
