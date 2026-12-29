"""Copies outside the library, grades, own fields, swaps, photos, value over time and known barcodes."""
from alembic import op
import sqlalchemy as sa

revision = 'b7d1f3a5c284'
down_revision = 'a3c9e5b7d142'
branch_labels = None
depends_on = None

COPIES = 'user_game_copies'


def _inspector():
    return sa.inspect(op.get_bind())


def _copy_columns():
    return (
        sa.Column('title', sa.String(255), nullable=True),
        sa.Column('system', sa.String(80), nullable=True),
        sa.Column('barcode', sa.String(14), nullable=True),
        sa.Column('grade_game', sa.String(16), nullable=True),
        sa.Column('grade_box', sa.String(16), nullable=True),
        sa.Column('grade_manual', sa.String(16), nullable=True),
        sa.Column('graded_by', sa.String(40), nullable=True),
        sa.Column('grade', sa.String(20), nullable=True),
        sa.Column('cert_number', sa.String(40), nullable=True),
        sa.Column('own_fields', sa.JSON(), nullable=True),
        sa.Column('swap', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('swap_note', sa.String(200), nullable=True),
    )


def _copy_id():
    return sa.Column('copy_id', sa.Integer(), sa.ForeignKey(f'{COPIES}.id', ondelete='CASCADE'), nullable=False,
                     index=True)


def _tables():
    return {
        'copy_photos': (
            sa.Column('id', sa.Integer(), primary_key=True),
            _copy_id(),
            sa.Column('data', sa.LargeBinary(), nullable=False),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        ),
        'copy_values': (
            sa.Column('id', sa.Integer(), primary_key=True),
            _copy_id(),
            sa.Column('noted_on', sa.Date(), nullable=False),
            sa.Column('value', sa.Numeric(10, 2), nullable=False),
            sa.Column('currency', sa.String(3), nullable=True),
            sa.UniqueConstraint('copy_id', 'noted_on', name='uq_copy_values_day'),
        ),
        'known_barcodes': (
            sa.Column('code', sa.String(14), primary_key=True),
            sa.Column('title', sa.String(255), nullable=False),
            sa.Column('system', sa.String(80), nullable=True),
            sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='SET NULL'), nullable=True,
                      index=True),
        ),
    }


def _game_link(ondelete):
    for key in _inspector().get_foreign_keys(COPIES):
        if key['constrained_columns'] == ['game_uuid']:
            op.drop_constraint(key['name'], COPIES, type_='foreignkey')
    op.create_foreign_key('user_game_copies_game_uuid_fkey', COPIES, 'games', ['game_uuid'], ['uuid'],
                          ondelete=ondelete)


def upgrade():
    have = {column['name'] for column in _inspector().get_columns(COPIES)}
    for column in _copy_columns():
        if column.name not in have:
            op.add_column(COPIES, column)
    # A copy outlives its game in the library, so it has to know its own name.
    op.execute("""
        UPDATE user_game_copies AS c SET title = left(g.name, 255) FROM games AS g
        WHERE g.uuid = c.game_uuid AND c.title IS NULL
    """)
    op.alter_column(COPIES, 'game_uuid', existing_type=sa.String(36), nullable=True)
    _game_link('SET NULL')
    existing = set(_inspector().get_table_names())
    for name, columns in _tables().items():
        if name not in existing:
            op.create_table(name, *columns)
    # What copies are worth now is the first point of their line.
    op.execute("""
        INSERT INTO copy_values (copy_id, noted_on, value, currency)
        SELECT id, updated_at::date, value_now, currency FROM user_game_copies WHERE value_now IS NOT NULL
        ON CONFLICT DO NOTHING
    """)


def downgrade():
    existing = set(_inspector().get_table_names())
    for name in ('known_barcodes', 'copy_values', 'copy_photos'):
        if name in existing:
            op.drop_table(name)
    op.execute('DELETE FROM user_game_copies WHERE game_uuid IS NULL')
    op.alter_column(COPIES, 'game_uuid', existing_type=sa.String(36), nullable=False)
    _game_link('CASCADE')
    have = {column['name'] for column in _inspector().get_columns(COPIES)}
    for column in _copy_columns():
        if column.name in have:
            op.drop_column(COPIES, column.name)
