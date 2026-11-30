"""Track storage identity and schedule deletion recovery fairly."""
from alembic import op
import sqlalchemy as sa

revision = '71e4a025af32'
down_revision = 'd87ab4f0c531'
branch_labels = None
depends_on = None


def upgrade():
    columns = {column['name'] for column in sa.inspect(op.get_bind()).get_columns('game_disk_deletions')}
    for name, column_type in (
        ('last_attempt_at', sa.DateTime(timezone=True)),
        ('parent_identity', sa.String(80)),
        ('entry_identity', sa.String(80)),
    ):
        if name not in columns:
            op.add_column('game_disk_deletions', sa.Column(name, column_type))


def downgrade():
    op.drop_column('game_disk_deletions', 'entry_identity')
    op.drop_column('game_disk_deletions', 'parent_identity')
    op.drop_column('game_disk_deletions', 'last_attempt_at')
