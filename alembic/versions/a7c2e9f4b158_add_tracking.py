"""Board games and plays, money spent in games, repeating tasks, and game night lists."""
from alembic import op
import sqlalchemy as sa

revision = 'a7c2e9f4b158'
down_revision = 'f6b1d8e3a927'
branch_labels = None
depends_on = None


def _user(ondelete='CASCADE', **options):
    return sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete=ondelete), **options)


def _game(**options):
    return sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='CASCADE'), **options)


def _made():
    return sa.Column('created_at', sa.DateTime(timezone=True), nullable=False)


def _tables():
    return {
        'board_games': [
            _user(nullable=False, index=True), sa.Column('name', sa.String(200), nullable=False),
            sa.Column('year', sa.SmallInteger()), sa.Column('min_players', sa.SmallInteger()),
            sa.Column('max_players', sa.SmallInteger()), sa.Column('minutes', sa.SmallInteger()),
            sa.Column('note', sa.String(500)), _made(),
        ],
        'board_game_plays': [
            sa.Column('board_game_id', sa.Integer(), sa.ForeignKey('board_games.id', ondelete='CASCADE'),
                      nullable=False, index=True),
            _user('SET NULL', nullable=True), sa.Column('played_on', sa.Date(), nullable=False),
            sa.Column('times', sa.SmallInteger(), nullable=False), sa.Column('minutes', sa.SmallInteger()),
            sa.Column('players', sa.JSON(), nullable=False), sa.Column('note', sa.String(500)),
        ],
        'game_spends': [
            _user(nullable=False, index=True), _game(nullable=False, index=True),
            sa.Column('spent_on', sa.Date(), nullable=False), sa.Column('amount', sa.Numeric(10, 2), nullable=False),
            sa.Column('currency', sa.String(3)), sa.Column('what', sa.String(120)),
        ],
        'repeating_tasks': [
            _user(nullable=False, index=True), _game(nullable=True), sa.Column('title', sa.String(120), nullable=False),
            sa.Column('weekday', sa.SmallInteger()), sa.Column('done_on', sa.Date()), sa.Column('before', sa.JSON()),
            sa.Column('streak', sa.Integer(), nullable=False), _made(),
        ],
        'game_night_items': [
            sa.Column('night_id', sa.Integer(), sa.ForeignKey('game_nights.id', ondelete='CASCADE'), nullable=False,
                      index=True),
            _user('SET NULL', nullable=True), sa.Column('text', sa.String(120), nullable=False),
            sa.Column('amount', sa.Numeric(10, 2)), sa.Column('currency', sa.String(3)), _made(),
        ],
    }


def upgrade():
    existing = set(sa.inspect(op.get_bind()).get_table_names())
    for name, columns in _tables().items():
        if name not in existing:
            op.create_table(name, sa.Column('id', sa.Integer(), primary_key=True), *columns)


def downgrade():
    for name in reversed(_tables()):
        op.drop_table(name)
