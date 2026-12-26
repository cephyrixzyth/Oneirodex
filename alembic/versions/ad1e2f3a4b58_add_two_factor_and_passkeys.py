"""Authenticator apps with recovery codes, and passkeys."""
from alembic import op
import sqlalchemy as sa

revision = 'ad1e2f3a4b58'
down_revision = '9c0d1e2f3a47'
branch_labels = None
depends_on = None


def _tables():
    return set(sa.inspect(op.get_bind()).get_table_names())


def upgrade():
    tables = _tables()
    if 'user_second_factors' not in tables:
        op.create_table(
            'user_second_factors',
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True),
            sa.Column('secret', sa.Text(), nullable=False),
            sa.Column('confirmed_at', sa.DateTime(timezone=True), nullable=True),
            sa.Column('last_step', sa.BigInteger(), nullable=False),
            sa.Column('recovery', sa.JSON(), nullable=False),
        )
    if 'user_passkeys' not in tables:
        op.create_table(
            'user_passkeys',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('name', sa.String(60), nullable=False),
            sa.Column('credential_id', sa.LargeBinary(), nullable=False, unique=True),
            sa.Column('credential', sa.LargeBinary(), nullable=False),
            sa.Column('sign_count', sa.BigInteger(), nullable=False),
            sa.Column('rp_id', sa.String(253), nullable=False),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
            sa.Column('last_used_at', sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index('ix_user_passkeys_user_id', 'user_passkeys', ['user_id'])


def downgrade():
    tables = _tables()
    for table in ('user_passkeys', 'user_second_factors'):
        if table in tables:
            op.drop_table(table)
