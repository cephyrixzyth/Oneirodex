"""Record game disk deletions for restart recovery."""
from alembic import op
import sqlalchemy as sa

revision = '61fc429b0d37'
down_revision = '8c9d0e1f2a3b'
branch_labels = None
depends_on = None


def upgrade():
    # First boot creates current mapped tables before replaying Alembic.
    if sa.inspect(op.get_bind()).has_table('game_disk_deletions'):
        return
    op.create_table(
        'game_disk_deletions',
        sa.Column('game_uuid', sa.String(36), primary_key=True),
        sa.Column('operation_id', sa.String(32), nullable=False),
        sa.Column('original_path', sa.Text(), nullable=False),
        sa.Column('staged_path', sa.Text(), nullable=False),
        sa.Column('phase', sa.String(16), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )


def downgrade():
    if op.get_bind().execute(sa.text('SELECT 1 FROM game_disk_deletions LIMIT 1')).first():
        raise RuntimeError('Reconcile game disk deletions before downgrading')
    op.drop_table('game_disk_deletions')
