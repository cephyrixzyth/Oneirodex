"""Details history and locks, warnings, accessibility options, pinned views, clean-up and automation rules."""
from alembic import op
import sqlalchemy as sa

revision = 'f2b8d4a6c031'
down_revision = 'e1a7c3f5b920'
branch_labels = None
depends_on = None

#: In the order they can be dropped.
TABLES = ('automation_runs', 'automation_rules', 'keep_votes', 'leaving_games', 'cleanup_rules', 'game_field_changes')


def _inspector():
    return sa.inspect(op.get_bind())


def _new_columns():
    return (
        ('games', sa.Column('content_topics', sa.JSON(), nullable=True)),
        ('games', sa.Column('access_features', sa.JSON(), nullable=True)),
        ('games', sa.Column('locked_fields', sa.JSON(), nullable=True)),
        ('saved_filters', sa.Column('pinned', sa.Boolean(), nullable=False, server_default=sa.false())),
        ('user_preferences', sa.Column('warn_topics', sa.Text(), nullable=True)),
    )


def _stamp(name, **kwargs):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=kwargs.pop('nullable', False), **kwargs)


def _member(ondelete='CASCADE', **kwargs):
    return sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete=ondelete), **kwargs)


def _game(**kwargs):
    return sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='CASCADE'), **kwargs)


def _rule(table, **kwargs):
    return sa.Column('rule_id', sa.Integer(), sa.ForeignKey(f'{table}.id', ondelete='CASCADE'), **kwargs)


def _tables():
    return {
        'game_field_changes': (
            sa.Column('id', sa.Integer(), primary_key=True),
            _game(nullable=False, index=True),
            sa.Column('field', sa.String(32), nullable=False),
            sa.Column('old', sa.JSON(), nullable=True),
            sa.Column('new', sa.JSON(), nullable=True),
            sa.Column('source', sa.String(40), nullable=False),
            _member(ondelete='SET NULL', nullable=True),
            _stamp('created_at', index=True),
        ),
        'cleanup_rules': (
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('name', sa.String(80), nullable=False),
            sa.Column('tree', sa.JSON(), nullable=True),
            sa.Column('unplayed_months', sa.Integer(), nullable=False),
            sa.Column('min_size_gb', sa.Integer(), nullable=True),
            sa.Column('grace_days', sa.Integer(), nullable=False),
            sa.Column('enabled', sa.Boolean(), nullable=False),
            _stamp('created_at'),
            _stamp('checked_at', nullable=True),
        ),
        'leaving_games': (
            _game(primary_key=True),
            _rule('cleanup_rules', nullable=False, index=True),
            _stamp('added_at'),
            _stamp('leaves_at'),
            sa.Column('told', sa.Boolean(), nullable=False),
        ),
        'keep_votes': (_game(primary_key=True), _member(primary_key=True), _stamp('created_at')),
        'automation_rules': (
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('name', sa.String(80), nullable=False),
            sa.Column('trigger', sa.String(24), nullable=False),
            sa.Column('tree', sa.JSON(), nullable=True),
            sa.Column('action', sa.String(24), nullable=False),
            sa.Column('options', sa.JSON(), nullable=False),
            sa.Column('enabled', sa.Boolean(), nullable=False),
            _stamp('since'),
            sa.Column('problem', sa.String(200), nullable=True),
        ),
        'automation_runs': (_rule('automation_rules', primary_key=True), _game(primary_key=True), _stamp('ran_at')),
    }


def upgrade():
    # A database made by create_all already has everything.
    inspector = _inspector()
    for table, column in _new_columns():
        if column.name not in {row['name'] for row in inspector.get_columns(table)}:
            op.add_column(table, column)
    existing = set(inspector.get_table_names())
    for name, columns in _tables().items():
        if name not in existing:
            op.create_table(name, *columns)


def downgrade():
    inspector = _inspector()
    existing = set(inspector.get_table_names())
    for name in TABLES:
        if name in existing:
            op.drop_table(name)
    for table, column in _new_columns():
        if column.name in {row['name'] for row in inspector.get_columns(table)}:
            op.drop_column(table, column.name)
