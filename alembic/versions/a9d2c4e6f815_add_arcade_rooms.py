"""A member's own arcade rooms and the pictures, clips and sounds in them."""
from alembic import op
import sqlalchemy as sa

revision = 'a9d2c4e6f815'
down_revision = 'b7d1f3a5c284'
branch_labels = None
depends_on = None


def _owner():
    return sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False,
                     index=True)


def _tables():
    return {
        'arcade_files': (
            sa.Column('id', sa.Integer(), primary_key=True),
            _owner(),
            sa.Column('kind', sa.String(8), nullable=False),
            sa.Column('title', sa.String(120), nullable=False),
            sa.Column('file_name', sa.String(64), nullable=False, unique=True),
            sa.Column('media_type', sa.String(40), nullable=False),
            sa.Column('size_bytes', sa.BigInteger(), nullable=False),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        ),
        'arcade_rooms': (
            sa.Column('id', sa.Integer(), primary_key=True),
            _owner(),
            sa.Column('name', sa.String(40), nullable=False),
            sa.Column('floor', sa.Integer(), nullable=False),
            sa.Column('position', sa.Integer(), nullable=False),
            sa.Column('look', sa.String(20), nullable=False),
            sa.Column('flicker', sa.Boolean(), nullable=False),
            sa.Column('fill', sa.String(8), nullable=False),
            sa.Column('music_id', sa.Integer(), sa.ForeignKey('arcade_files.id', ondelete='SET NULL'), nullable=True),
            sa.Column('cabinets', sa.JSON(), nullable=False),
            sa.Column('left_out', sa.JSON(), nullable=False),
            sa.Column('revision', sa.Integer(), nullable=False),
            sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        ),
    }


def upgrade():
    have = set(sa.inspect(op.get_bind()).get_table_names())
    for name, columns in _tables().items():
        if name not in have:
            op.create_table(name, *columns)


def downgrade():
    for name in reversed(_tables()):
        op.drop_table(name)
