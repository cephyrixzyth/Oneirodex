"""Files handed to a Noctiflux server for processing."""
from alembic import op
import sqlalchemy as sa

revision = '5e6f7a8b9c03'
down_revision = '4d5e6f7a8b92'
branch_labels = None
depends_on = None


def upgrade():
    if 'noctiflux_jobs' in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        'noctiflux_jobs',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('uuid', sa.String(36), nullable=False, unique=True),
        sa.Column('kind', sa.String(16), nullable=False),
        sa.Column('game_uuid', sa.String(36), sa.ForeignKey('games.uuid', ondelete='SET NULL'), nullable=True),
        sa.Column('library_uuid', sa.String(36), sa.ForeignKey('libraries.uuid', ondelete='SET NULL'),
                  nullable=True),
        sa.Column('requested_by', sa.Integer(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('recipe', sa.String(64), nullable=False),
        sa.Column('blueprint_id', sa.String(64), nullable=False),
        sa.Column('status', sa.String(16), nullable=False),
        sa.Column('source_path', sa.Text(), nullable=False),
        sa.Column('remote_path', sa.Text(), nullable=True),
        sa.Column('noctiflux_file_id', sa.String(64), nullable=True),
        sa.Column('output_path', sa.Text(), nullable=True),
        sa.Column('destination_dir', sa.Text(), nullable=True),
        sa.Column('bytes_before', sa.BigInteger(), nullable=True),
        sa.Column('bytes_after', sa.BigInteger(), nullable=True),
        sa.Column('source_hashes', sa.JSON(), nullable=True),
        sa.Column('originals_kept_at', sa.Text(), nullable=True),
        sa.Column('message', sa.Text(), nullable=True),
        sa.Column('attempts', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index('ix_noctiflux_jobs_game_uuid', 'noctiflux_jobs', ['game_uuid'])
    op.create_index('ix_noctiflux_jobs_status', 'noctiflux_jobs', ['status'])


def downgrade():
    op.drop_index('ix_noctiflux_jobs_status', table_name='noctiflux_jobs')
    op.drop_index('ix_noctiflux_jobs_game_uuid', table_name='noctiflux_jobs')
    op.drop_table('noctiflux_jobs')
