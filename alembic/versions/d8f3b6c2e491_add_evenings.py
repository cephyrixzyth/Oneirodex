"""Tournaments, score boards, challenge runs, play-alongs, Up next, private games, guest mode, subscriptions."""
from alembic import op
import sqlalchemy as sa

revision = 'd8f3b6c2e491'
down_revision = 'e7b3c1f9a254'
branch_labels = None
depends_on = None


def _user(name='user_id', ondelete='CASCADE', **kwargs):
    return sa.Column(name, sa.Integer(), sa.ForeignKey('users.id', ondelete=ondelete), **kwargs)


def _game(ondelete='CASCADE', **kwargs):
    return sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete=ondelete), **kwargs)


def _when(name, nullable=False):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def _along(**kwargs):
    return sa.Column('along_id', sa.Integer(), sa.ForeignKey('play_alongs.id', ondelete='CASCADE'), **kwargs)


def _tables():
    return {
        'tournaments': (
            sa.Column('id', sa.Integer(), primary_key=True),
            _user('host_id', 'SET NULL', nullable=True, index=True),
            sa.Column('title', sa.String(120), nullable=False),
            sa.Column('kind', sa.String(16), nullable=False),
            sa.Column('extra', sa.Boolean(), nullable=False),
            _game('SET NULL', nullable=True),
            sa.Column('entrants', sa.JSON(), nullable=False),
            sa.Column('results', sa.JSON(), nullable=False),
            _when('created_at'),
            _when('finished_at', nullable=True),
        ),
        'game_scores': (
            sa.Column('id', sa.Integer(), primary_key=True),
            _user(nullable=False, index=True),
            _game(nullable=False, index=True),
            sa.Column('kind', sa.String(8), nullable=False),
            sa.Column('board', sa.String(60), nullable=False),
            sa.Column('value', sa.BigInteger(), nullable=False),
            sa.Column('splits', sa.JSON(), nullable=True),
            sa.Column('note', sa.String(200), nullable=True),
            sa.Column('achieved_on', sa.Date(), nullable=False),
            _when('created_at'),
        ),
        'challenge_runs': (
            sa.Column('id', sa.Integer(), primary_key=True),
            _user(nullable=False, index=True),
            _game(nullable=False, index=True),
            sa.Column('title', sa.String(120), nullable=False),
            sa.Column('rules', sa.JSON(), nullable=False),
            sa.Column('members', sa.JSON(), nullable=False),
            sa.Column('deaths', sa.Integer(), nullable=False),
            sa.Column('state', sa.String(8), nullable=False),
            sa.Column('shared', sa.Boolean(), nullable=False),
            _when('started_at'),
            _when('ended_at', nullable=True),
        ),
        'play_alongs': (
            sa.Column('id', sa.Integer(), primary_key=True),
            _user('host_id', 'SET NULL', nullable=True, index=True),
            _game(nullable=False, index=True),
            sa.Column('title', sa.String(120), nullable=False),
            sa.Column('parts', sa.JSON(), nullable=False),
            sa.Column('ends_on', sa.Date(), nullable=True),
            _when('created_at'),
        ),
        'play_along_members': (
            _along(primary_key=True),
            _user(primary_key=True),
            sa.Column('reached', sa.Integer(), nullable=False),
        ),
        'play_along_comments': (
            sa.Column('id', sa.Integer(), primary_key=True),
            _along(nullable=False, index=True),
            _user(nullable=False, index=True),
            sa.Column('part', sa.Integer(), nullable=False),
            sa.Column('text', sa.Text(), nullable=False),
            _when('created_at'),
        ),
        'private_games': (_user(primary_key=True), _game(primary_key=True)),
        'up_next_games': (
            _user(primary_key=True),
            _game(primary_key=True),
            sa.Column('position', sa.Integer(), nullable=False),
        ),
        'guest_locks': (
            sa.Column('id', sa.String(32), primary_key=True),
            _user(nullable=False, index=True),
            sa.Column('pin_hash', sa.String(255), nullable=False),
            sa.Column('tries', sa.Integer(), nullable=False),
            _when('wait_until', nullable=True),
            _when('created_at'),
        ),
        'subscription_games': (
            sa.Column('service', sa.String(24), primary_key=True),
            sa.Column('product_id', sa.String(32), primary_key=True),
            sa.Column('title', sa.String(255), nullable=False),
            sa.Column('title_key', sa.String(255), nullable=False, index=True),
            _when('read_at'),
        ),
    }


def upgrade():
    existing = set(sa.inspect(op.get_bind()).get_table_names())
    for name, columns in _tables().items():
        if name not in existing:
            op.create_table(name, *columns)


def downgrade():
    existing = set(sa.inspect(op.get_bind()).get_table_names())
    for name in reversed(list(_tables())):
        if name in existing:
            op.drop_table(name)
