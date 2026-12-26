"""Hardware with receipts, spare keys, series, what the LAN cache holds, and a copy's value."""
from alembic import op
import sqlalchemy as sa

revision = 'cf3a4b5c6d70'
down_revision = 'be2f3a4b5c69'
branch_labels = None
depends_on = None

TABLES = ('hardware_receipts', 'user_hardware', 'spare_keys', 'game_series_lookups', 'game_series',
          'download_cache_items', 'download_cache_logs')


def _tables():
    return set(sa.inspect(op.get_bind()).get_table_names())


def _copy_columns():
    return {column['name'] for column in sa.inspect(op.get_bind()).get_columns('user_game_copies')}


def _money(name):
    return sa.Column(name, sa.Numeric(10, 2), nullable=True)


def _stamp(name, nullable=False):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def _member(name):
    return sa.Column(name, sa.Integer(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True)


def upgrade():
    tables = _tables()
    if 'user_game_copies' in tables and 'value_now' not in _copy_columns():
        op.add_column('user_game_copies', _money('value_now'))
    if 'user_hardware' not in tables:
        op.create_table(
            'user_hardware',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('name', sa.String(120), nullable=False),
            sa.Column('kind', sa.String(16), nullable=False),
            sa.Column('system', sa.String(80), nullable=True),
            sa.Column('serial', sa.String(80), nullable=True),
            sa.Column('condition', sa.String(16), nullable=True),
            _money('price_paid'),
            _money('value_now'),
            sa.Column('currency', sa.String(3), nullable=True),
            sa.Column('acquired_on', sa.Date(), nullable=True),
            sa.Column('location', sa.String(120), nullable=True),
            sa.Column('lent_to', sa.String(120), nullable=True),
            sa.Column('lent_on', sa.Date(), nullable=True),
            sa.Column('notes', sa.Text(), nullable=True),
            _stamp('created_at'),
        )
        op.create_index('ix_user_hardware_user_id', 'user_hardware', ['user_id'])
    if 'hardware_receipts' not in tables:
        op.create_table(
            'hardware_receipts',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('hardware_id', sa.Integer(), sa.ForeignKey('user_hardware.id', ondelete='CASCADE'),
                      nullable=False),
            sa.Column('file_name', sa.String(160), nullable=False),
            sa.Column('media_type', sa.String(40), nullable=False),
            sa.Column('data', sa.LargeBinary(), nullable=False),
        )
        op.create_index('ix_hardware_receipts_hardware_id', 'hardware_receipts', ['hardware_id'])
    if 'spare_keys' not in tables:
        op.create_table(
            'spare_keys',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('title', sa.String(200), nullable=False),
            sa.Column('store', sa.String(40), nullable=False),
            sa.Column('note', sa.String(300), nullable=True),
            sa.Column('secret', sa.Text(), nullable=False),
            _member('added_by'),
            _stamp('added_at'),
            _member('redeemed_by'),
            _stamp('redeemed_at', nullable=True),
        )
        op.create_index('ix_spare_keys_added_by', 'spare_keys', ['added_by'])
        op.create_index('ix_spare_keys_redeemed_by', 'spare_keys', ['redeemed_by'])
    if 'game_series' not in tables:
        op.create_table(
            'game_series',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('igdb_key', sa.String(24), nullable=False, unique=True),
            sa.Column('name', sa.String(255), nullable=False),
            sa.Column('entries', sa.JSON(), nullable=False),
            _stamp('fetched_at'),
        )
    if 'game_series_lookups' not in tables:
        op.create_table(
            'game_series_lookups',
            sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='CASCADE'),
                      primary_key=True),
            sa.Column('igdb_id', sa.Integer(), nullable=False),
            sa.Column('series_keys', sa.JSON(), nullable=False),
        )
    if 'download_cache_items' not in tables:
        op.create_table(
            'download_cache_items',
            sa.Column('service', sa.String(40), primary_key=True),
            sa.Column('item', sa.String(40), primary_key=True),
            sa.Column('stored_bytes', sa.BigInteger(), nullable=False),
            sa.Column('served_bytes', sa.BigInteger(), nullable=False),
            _stamp('last_used_at'),
        )
    if 'download_cache_logs' not in tables:
        op.create_table(
            'download_cache_logs',
            sa.Column('path', sa.String(512), primary_key=True),
            sa.Column('inode', sa.BigInteger(), nullable=False),
            sa.Column('position', sa.BigInteger(), nullable=False),
            _stamp('read_at', nullable=True),
        )


def downgrade():
    tables = _tables()
    for table in TABLES:
        if table in tables:
            op.drop_table(table)
    if 'user_game_copies' in tables and 'value_now' in _copy_columns():
        op.drop_column('user_game_copies', 'value_now')
