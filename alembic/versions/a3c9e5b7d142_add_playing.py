"""Pictures on saved states, a notebook per game, and play goals."""
from alembic import op
import sqlalchemy as sa

revision = 'a3c9e5b7d142'
down_revision = 'f2b8d4a6c031'
branch_labels = None
depends_on = None


def _inspector():
    return sa.inspect(op.get_bind())


def _tables():
    return {
        'game_notebooks': (
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True),
            sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='CASCADE'), primary_key=True),
            sa.Column('text', sa.Text(), nullable=False),
            sa.Column('items', sa.JSON(), nullable=False),
            sa.Column('pins', sa.JSON(), nullable=False),
            sa.Column('shared', sa.Boolean(), nullable=False),
            sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        ),
        'play_goals': (
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False,
                      index=True),
            sa.Column('kind', sa.String(16), nullable=False),
            sa.Column('target', sa.Integer(), nullable=False),
            sa.Column('period', sa.String(8), nullable=True),
            sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='CASCADE'), nullable=True,
                      index=True),
            sa.Column('due_on', sa.Date(), nullable=True),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        ),
    }


def upgrade():
    inspector = _inspector()
    existing = set(inspector.get_table_names())
    if 'picture' not in {column['name'] for column in inspector.get_columns('emulator_saves')}:
        op.add_column('emulator_saves', sa.Column('picture', sa.LargeBinary(), nullable=True))
    for name, columns in _tables().items():
        if name not in existing:
            op.create_table(name, *columns)


def downgrade():
    inspector = _inspector()
    existing = set(inspector.get_table_names())
    for name in ('play_goals', 'game_notebooks'):
        if name in existing:
            op.drop_table(name)
    if 'picture' in {column['name'] for column in inspector.get_columns('emulator_saves')}:
        op.drop_column('emulator_saves', 'picture')
