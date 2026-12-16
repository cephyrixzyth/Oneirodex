"""Store playtime on owned titles, and where a play status came from.

Revision ID: 3c4d5e6f7a81
Revises: 9f3a4b5c6d7e

Steam's owned-games answer already carries playtime and the last time played;
these columns keep them instead of dropping them. ``user_game_status.source``
tells a status Oneirodex set by itself ('auto') from one a member picked
(NULL), so automatic rules never overwrite a member's choice.
"""
from alembic import op
import sqlalchemy as sa

revision = '3c4d5e6f7a81'
down_revision = '9f3a4b5c6d7e'
branch_labels = None
depends_on = None

_TITLE_COLUMNS = (
    ('playtime_minutes', sa.Integer()),
    ('playtime_recent_minutes', sa.Integer()),
    ('last_played_at', sa.DateTime()),
    ('achievements_unlocked', sa.Integer()),
    ('achievements_total', sa.Integer()),
    ('achievements_synced_at', sa.DateTime()),
)


def _columns(inspector, table):
    return {column['name'] for column in inspector.get_columns(table)}


def upgrade():
    inspector = sa.inspect(op.get_bind())
    tables = set(inspector.get_table_names())
    if 'user_owned_titles' in tables:
        existing = _columns(inspector, 'user_owned_titles')
        for name, kind in _TITLE_COLUMNS:
            if name not in existing:
                op.add_column('user_owned_titles', sa.Column(name, kind, nullable=True))
    if 'user_game_status' in tables and 'source' not in _columns(inspector, 'user_game_status'):
        op.add_column('user_game_status', sa.Column('source', sa.String(16), nullable=True))


def downgrade():
    inspector = sa.inspect(op.get_bind())
    tables = set(inspector.get_table_names())
    if 'user_game_status' in tables and 'source' in _columns(inspector, 'user_game_status'):
        op.drop_column('user_game_status', 'source')
    if 'user_owned_titles' in tables:
        existing = _columns(inspector, 'user_owned_titles')
        for name, _kind in reversed(_TITLE_COLUMNS):
            if name in existing:
                op.drop_column('user_owned_titles', name)
