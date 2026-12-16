"""A member's own rating of a game, which also places it on their tier list."""
from alembic import op
import sqlalchemy as sa

revision = '4d5e6f7a8b92'
down_revision = '3c4d5e6f7a81'
branch_labels = None
depends_on = None


def upgrade():
    if 'user_game_ratings' in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        'user_game_ratings',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='CASCADE'), nullable=False),
        sa.Column('rating', sa.SmallInteger(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('user_id', 'game_uuid', name='uq_user_game_rating_user_game'),
    )
    op.create_index('ix_user_game_ratings_user_id', 'user_game_ratings', ['user_id'])
    op.create_index('ix_user_game_ratings_game_uuid', 'user_game_ratings', ['game_uuid'])


def downgrade():
    op.drop_index('ix_user_game_ratings_game_uuid', table_name='user_game_ratings')
    op.drop_index('ix_user_game_ratings_user_id', table_name='user_game_ratings')
    op.drop_table('user_game_ratings')
