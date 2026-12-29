"""Scores and achievements of the arcade's own games."""
from alembic import op
import sqlalchemy as sa

revision = 'e7b3c1f9a254'
down_revision = 'a4f7c1e9b2d6'
branch_labels = None
depends_on = None


def _owner():
    return sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)


def upgrade():
    have = sa.inspect(op.get_bind()).get_table_names()
    if 'arcade_scores' not in have:
        op.create_table(
            'arcade_scores',
            _owner(),
            sa.Column('game', sa.String(16), primary_key=True),
            sa.Column('best', sa.Integer(), nullable=False),
            sa.Column('plays', sa.Integer(), nullable=False),
            sa.Column('best_at', sa.DateTime(timezone=True), nullable=False),
        )
    if 'arcade_badges' not in have:
        op.create_table(
            'arcade_badges',
            _owner(),
            sa.Column('badge', sa.String(20), primary_key=True),
            sa.Column('earned_at', sa.DateTime(timezone=True), nullable=False),
        )


def downgrade():
    op.drop_table('arcade_badges')
    op.drop_table('arcade_scores')
