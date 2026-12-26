"""RetroArch cloud sync files, named playthroughs, and which device made a save."""
from alembic import op
import sqlalchemy as sa

revision = '9c0d1e2f3a47'
down_revision = '8b9c0d1e2f36'
branch_labels = None
depends_on = None

_SAVE_COLUMNS = (
    ('emulator_saves', 'device_name', sa.String(100)),
    ('emulator_save_generations', 'device_name', sa.String(100)),
    ('emulator_save_generations', 'saved_at', sa.DateTime()),
)


def _tables():
    return set(sa.inspect(op.get_bind()).get_table_names())


def _columns(table):
    return {column['name'] for column in sa.inspect(op.get_bind()).get_columns(table)}


def upgrade():
    for table, name, kind in _SAVE_COLUMNS:
        if name not in _columns(table):
            op.add_column(table, sa.Column(name, kind, nullable=True))
    tables = _tables()
    if 'retroarch_files' not in tables:
        op.create_table(
            'retroarch_files',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='SET NULL'), nullable=True),
            sa.Column('path', sa.String(512), nullable=False),
            sa.Column('link', sa.String(8), nullable=False),
            sa.Column('md5', sa.String(32), nullable=False),
            sa.Column('size_bytes', sa.BigInteger(), nullable=False),
            sa.Column('version', sa.Integer(), nullable=False),
            sa.Column('save_revision', sa.Integer(), nullable=True),
            sa.Column('device_name', sa.String(100), nullable=True),
            sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint('user_id', 'path', name='uq_retroarch_file_path'),
        )
        op.create_index('ix_retroarch_files_user_id', 'retroarch_files', ['user_id'])
        op.create_index('ix_retroarch_files_game_uuid', 'retroarch_files', ['game_uuid'])
    if 'retroarch_file_versions' not in tables:
        op.create_table(
            'retroarch_file_versions',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('file_id', sa.Integer(), sa.ForeignKey('retroarch_files.id', ondelete='CASCADE'), nullable=False),
            sa.Column('version', sa.Integer(), nullable=False),
            sa.Column('md5', sa.String(32), nullable=False),
            sa.Column('size_bytes', sa.BigInteger(), nullable=False),
            sa.Column('device_name', sa.String(100), nullable=True),
            sa.Column('saved_at', sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint('file_id', 'version', name='uq_retroarch_file_version'),
        )
        op.create_index('ix_retroarch_file_versions_file_id', 'retroarch_file_versions', ['file_id'])
    if 'save_playthroughs' not in tables:
        op.create_table(
            'save_playthroughs',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='CASCADE'), nullable=False),
            sa.Column('name', sa.String(60), nullable=False),
            sa.Column('active', sa.Boolean(), nullable=False),
            sa.Column('pinned', sa.Boolean(), nullable=False),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
            sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint('user_id', 'game_uuid', 'name', name='uq_save_playthrough_name'),
        )
        op.create_index('ix_save_playthroughs_user_id', 'save_playthroughs', ['user_id'])
        op.create_index('ix_save_playthroughs_game_uuid', 'save_playthroughs', ['game_uuid'])


def downgrade():
    tables = _tables()
    for table in ('save_playthroughs', 'retroarch_file_versions', 'retroarch_files'):
        if table in tables:
            op.drop_table(table)
    for table, name, _kind in reversed(_SAVE_COLUMNS):
        if name in _columns(table):
            op.drop_column(table, name)
