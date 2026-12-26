"""Walkthroughs, soundtrack tracks and playlists, and the PC a member plays on."""
from alembic import op
import sqlalchemy as sa

revision = 'be2f3a4b5c69'
down_revision = 'ad1e2f3a4b58'
branch_labels = None
depends_on = None


def _tables():
    return set(sa.inspect(op.get_bind()).get_table_names())


def _game():
    return sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='CASCADE'), nullable=False)


def upgrade():
    tables = _tables()
    if 'game_guides' not in tables:
        op.create_table(
            'game_guides',
            sa.Column('id', sa.Integer(), primary_key=True),
            _game(),
            sa.Column('title', sa.String(160), nullable=False),
            sa.Column('kind', sa.String(12), nullable=False),
            sa.Column('file_name', sa.String(64), nullable=False, unique=True),
            sa.Column('size_bytes', sa.BigInteger(), nullable=False),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index('ix_game_guides_game_uuid', 'game_guides', ['game_uuid'])
    if 'user_guide_places' not in tables:
        op.create_table(
            'user_guide_places',
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True),
            sa.Column('guide_id', sa.Integer(), sa.ForeignKey('game_guides.id', ondelete='CASCADE'),
                      primary_key=True),
            sa.Column('place', sa.Float(), nullable=False),
            sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        )
    if 'game_tracks' not in tables:
        op.create_table(
            'game_tracks',
            sa.Column('id', sa.Integer(), primary_key=True),
            _game(),
            sa.Column('path', sa.String(1024), nullable=False),
            sa.Column('title', sa.String(255), nullable=False),
            sa.Column('position', sa.Integer(), nullable=False),
            sa.UniqueConstraint('game_uuid', 'path', name='uq_game_track_path'),
        )
        op.create_index('ix_game_tracks_game_uuid', 'game_tracks', ['game_uuid'])
    if 'music_playlists' not in tables:
        op.create_table(
            'music_playlists',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('name', sa.String(80), nullable=False),
            sa.Column('track_ids', sa.JSON(), nullable=False),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index('ix_music_playlists_user_id', 'music_playlists', ['user_id'])
    if 'user_pc_specs' not in tables:
        op.create_table(
            'user_pc_specs',
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True),
            sa.Column('cpu', sa.String(120), nullable=True),
            sa.Column('gpu', sa.String(120), nullable=True),
            sa.Column('ram_gb', sa.Float(), nullable=True),
            sa.Column('free_gb', sa.Float(), nullable=True),
        )


def downgrade():
    tables = _tables()
    for table in ('user_pc_specs', 'music_playlists', 'game_tracks', 'user_guide_places', 'game_guides'):
        if table in tables:
            op.drop_table(table)
