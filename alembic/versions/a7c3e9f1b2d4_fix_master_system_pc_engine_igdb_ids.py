"""Drop release cache rows fetched under the wrong IGDB platform ids.

Master System libraries used IGDB platform 86 (TurboGrafx-16/PC Engine) and PC
Engine libraries used 128 (SuperGrafx). The ids are now 64 and 86; rows cached
under the old ids describe the wrong system, so they are removed and the next
catalog refresh for those systems fetches the right ones.
"""
from alembic import op
import sqlalchemy as sa

revision = 'a7c3e9f1b2d4'
down_revision = 'f6b2d0e4a8c3'
branch_labels = None
depends_on = None


def upgrade():
    if not sa.inspect(op.get_bind()).has_table('igdb_platform_releases'):
        return
    op.execute(sa.text(
        "DELETE FROM igdb_platform_releases WHERE "
        "(library_platform = 'SEGA_MS' AND igdb_platform_id = 86) OR "
        "(library_platform = 'PCE' AND igdb_platform_id = 128)"
    ))


def downgrade():
    # Deleted cache rows are refetched by a catalog refresh; nothing to restore.
    pass
