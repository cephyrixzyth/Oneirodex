"""Gamepad-to-keyboard profiles per member and game (INSP-25)."""
from alembic import op
import sqlalchemy as sa

revision = '9f3a4b5c6d7e'
down_revision = '8e2f3a4b5c6d'
branch_labels = None
depends_on = None


def upgrade():
    if 'controller_profiles' in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        'controller_profiles',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='CASCADE'), nullable=False),
        sa.Column('mapping', sa.JSON(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('user_id', 'game_uuid', name='uq_controller_profile_user_game'),
    )
    op.create_index('ix_controller_profiles_user_id', 'controller_profiles', ['user_id'])
    op.create_index('ix_controller_profiles_game_uuid', 'controller_profiles', ['game_uuid'])


def downgrade():
    op.drop_index('ix_controller_profiles_game_uuid', table_name='controller_profiles')
    op.drop_index('ix_controller_profiles_user_id', table_name='controller_profiles')
    op.drop_table('controller_profiles')
