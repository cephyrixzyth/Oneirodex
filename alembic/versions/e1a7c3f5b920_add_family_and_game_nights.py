"""Play-time limits, game nights, picking a game together, phone alerts and a request's system."""
from alembic import op
import sqlalchemy as sa

revision = 'e1a7c3f5b920'
down_revision = 'e15c6d7e8f92'
branch_labels = None
depends_on = None

#: In the order they can be dropped.
TABLES = ('push_subscriptions', 'game_player_counts', 'together_swipes', 'together_rounds', 'game_night_votes',
          'game_night_games', 'game_night_guests', 'game_nights', 'play_time_requests', 'play_limits')


def _tables():
    return set(sa.inspect(op.get_bind()).get_table_names())


def _request_columns():
    return {column['name'] for column in sa.inspect(op.get_bind()).get_columns('game_requests')}


def _id():
    return sa.Column('id', sa.Integer(), primary_key=True)


def _stamp(name, nullable=False):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def _member(name='user_id', ondelete='CASCADE', **kwargs):
    return sa.Column(name, sa.Integer(), sa.ForeignKey('users.id', ondelete=ondelete), **kwargs)


def _part_of(name, table):
    return sa.Column(name, sa.Integer(), sa.ForeignKey(f'{table}.id', ondelete='CASCADE'), primary_key=True)


def _game(name='game_uuid', ondelete='CASCADE', **kwargs):
    return sa.Column(name, sa.String(36), sa.ForeignKey('games.uuid', ondelete=ondelete), **kwargs)


def _columns():
    return {
        'play_limits': (
            _member(primary_key=True),
            sa.Column('weekday_minutes', sa.Integer(), nullable=True),
            sa.Column('weekend_minutes', sa.Integer(), nullable=True),
            sa.Column('bedtime_start', sa.String(5), nullable=True),
            sa.Column('bedtime_end', sa.String(5), nullable=True),
            sa.Column('timezone', sa.String(64), nullable=False),
            sa.Column('summary_week', sa.Date(), nullable=True),
        ),
        'play_time_requests': (
            _id(),
            _member(nullable=False, index=True),
            sa.Column('minutes', sa.Integer(), nullable=False),
            sa.Column('note', sa.String(200), nullable=True),
            sa.Column('status', sa.String(16), nullable=False),
            _stamp('created_at'),
            _stamp('decided_at', nullable=True),
            _member('decided_by', 'SET NULL', nullable=True),
        ),
        'game_nights': (
            _id(),
            _member('host_id', 'SET NULL', nullable=True, index=True),
            sa.Column('title', sa.String(120), nullable=False),
            sa.Column('starts_at', sa.DateTime(timezone=True), nullable=False, index=True),
            sa.Column('timezone', sa.String(64), nullable=False),
            sa.Column('location', sa.String(120), nullable=True),
            sa.Column('notes', sa.String(1000), nullable=True),
            sa.Column('cancelled', sa.Boolean(), nullable=False),
            _game('chosen_game_uuid', 'SET NULL', nullable=True),
            sa.Column('remind_minutes', sa.Integer(), nullable=False),
            _stamp('reminded_at', nullable=True),
            sa.Column('revision', sa.Integer(), nullable=False),
            _stamp('created_at'),
        ),
        'game_night_guests': (
            _part_of('night_id', 'game_nights'),
            _member(primary_key=True, index=True),
            sa.Column('answer', sa.String(8), nullable=True),
        ),
        'game_night_games': (
            _part_of('night_id', 'game_nights'),
            _game(primary_key=True),
            _member('proposed_by', 'SET NULL', nullable=True),
            _stamp('created_at'),
        ),
        'game_night_votes': (
            _part_of('night_id', 'game_nights'),
            _game(primary_key=True),
            _member(primary_key=True),
        ),
        'together_rounds': (
            _id(),
            _member('started_by', nullable=False, index=True),
            sa.Column('member_ids', sa.JSON(), nullable=False),
            sa.Column('games', sa.JSON(), nullable=False),
            _stamp('created_at'),
        ),
        'together_swipes': (
            _part_of('round_id', 'together_rounds'),
            _member(primary_key=True),
            _game(primary_key=True),
            sa.Column('liked', sa.Boolean(), nullable=False),
        ),
        'game_player_counts': (
            sa.Column('igdb_id', sa.Integer(), primary_key=True, autoincrement=False),
            sa.Column('offline_max', sa.Integer(), nullable=True),
            sa.Column('online_max', sa.Integer(), nullable=True),
            _stamp('checked_at'),
        ),
        'push_subscriptions': (
            _id(),
            _member(nullable=False, index=True),
            sa.Column('endpoint_hash', sa.String(64), nullable=False, unique=True),
            sa.Column('endpoint', sa.String(1000), nullable=False),
            sa.Column('p256dh', sa.String(120), nullable=False),
            sa.Column('auth', sa.String(40), nullable=False),
            sa.Column('device', sa.String(80), nullable=False),
            _stamp('created_at'),
            _stamp('last_ok_at', nullable=True),
        ),
    }


def upgrade():
    tables, columns = _tables(), _columns()
    for table in reversed(TABLES):
        if table not in tables:
            op.create_table(table, *columns[table])
    if 'game_requests' in tables and 'system' not in _request_columns():
        op.add_column('game_requests', sa.Column('system', sa.String(40), nullable=True))


def downgrade():
    tables = _tables()
    for table in TABLES:
        if table in tables:
            op.drop_table(table)
    if 'game_requests' in tables and 'system' in _request_columns():
        op.drop_column('game_requests', 'system')
