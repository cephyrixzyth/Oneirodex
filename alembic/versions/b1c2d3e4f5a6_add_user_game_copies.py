"""Member-private copy records: condition, completeness, price, lending (INSP-18)."""
from alembic import op
import sqlalchemy as sa

revision = 'b1c2d3e4f5a6'
down_revision = 'a7c3e9f1b2d4'
branch_labels = None
depends_on = None


def upgrade():
    if 'user_game_copies' in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        'user_game_copies',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='CASCADE'), nullable=False),
        sa.Column('kind', sa.String(16), nullable=False),
        sa.Column('edition', sa.String(120), nullable=True),
        sa.Column('region', sa.String(32), nullable=True),
        sa.Column('condition', sa.String(16), nullable=True),
        sa.Column('completeness', sa.String(16), nullable=True),
        sa.Column('price_paid', sa.Numeric(10, 2), nullable=True),
        sa.Column('currency', sa.String(3), nullable=True),
        sa.Column('acquired_on', sa.Date(), nullable=True),
        sa.Column('location', sa.String(120), nullable=True),
        sa.Column('lent_to', sa.String(120), nullable=True),
        sa.Column('lent_on', sa.Date(), nullable=True),
        sa.Column('notes', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_user_game_copies_user_id', 'user_game_copies', ['user_id'])
    op.create_index('ix_user_game_copies_game_uuid', 'user_game_copies', ['game_uuid'])


def downgrade():
    op.drop_index('ix_user_game_copies_game_uuid', table_name='user_game_copies')
    op.drop_index('ix_user_game_copies_user_id', table_name='user_game_copies')
    op.drop_table('user_game_copies')
