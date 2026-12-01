"""Track command eligibility observed on the last authenticated heartbeat."""
from alembic import op
import sqlalchemy as sa

revision = 'd87ab4f0c531'
down_revision = '61fc429b0d37'
branch_labels = None
depends_on = None


def upgrade():
    columns = sa.inspect(op.get_bind()).get_columns('client_devices')
    if any(column['name'] == 'command_eligible' for column in columns):
        return
    op.add_column(
        'client_devices',
        sa.Column('command_eligible', sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    # Full companions could receive commands before this column existed. Keep
    # them selectable while offline; their next heartbeat recomputes the flag.
    op.execute(
        "UPDATE client_devices SET command_eligible = TRUE WHERE device_kind = 'companion'"
    )


def downgrade():
    op.drop_column('client_devices', 'command_eligible')
