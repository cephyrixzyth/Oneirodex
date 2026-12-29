"""Browser games opened to friends with a link."""
from alembic import op
import sqlalchemy as sa

revision = 'f6b1d8e3a927'
down_revision = 'e4a9c7d2b615'
branch_labels = None
depends_on = None


def _when(name):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=False)


def upgrade():
    existing = set(sa.inspect(op.get_bind()).get_table_names())
    if 'play_rooms' not in existing:
        op.create_table(
            'play_rooms',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('token_hash', sa.String(64), nullable=False, unique=True),
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True),
            sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='CASCADE'), nullable=False),
            _when('created_at'),
            _when('seen_at'),
        )
    if 'play_room_guests' not in existing:
        op.create_table(
            'play_room_guests',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('room_id', sa.Integer(), sa.ForeignKey('play_rooms.id', ondelete='CASCADE'), nullable=False,
                      index=True),
            sa.Column('key_hash', sa.String(64), nullable=False),
            sa.Column('name', sa.String(40), nullable=False),
            sa.Column('offer', sa.Text(), nullable=False),
            sa.Column('answer', sa.Text(), nullable=True),
            _when('created_at'),
        )


def downgrade():
    op.drop_table('play_room_guests')
    op.drop_table('play_rooms')
