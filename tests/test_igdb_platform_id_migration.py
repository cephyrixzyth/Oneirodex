"""Migration a7c3e9f1b2d4 drops release cache rows cached under the old platform ids."""
import importlib.util
from pathlib import Path

MIGRATION = Path(__file__).parents[1] / 'alembic' / 'versions' / 'a7c3e9f1b2d4_fix_master_system_pc_engine_igdb_ids.py'


def _load():
    spec = importlib.util.spec_from_file_location('migration_a7c3e9f1b2d4', MIGRATION)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_upgrade_drops_only_rows_from_the_wrong_platform(app, db_session):
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from unittest.mock import patch

    from oneirodex.models import IgdbPlatformRelease

    rows = [
        ('SEGA_MS', 9101, 86), ('SEGA_MS', 9102, 64),
        ('PCE', 9103, 128), ('PCE', 9104, 86),
        ('SUPERGRAFX', 9105, 128),
    ]
    for platform, game_id, igdb_platform in rows:
        db_session.add(IgdbPlatformRelease(
            library_platform=platform, igdb_game_id=game_id, region_code='us',
            igdb_platform_id=igdb_platform, name=f'Game {game_id}',
        ))
    db_session.commit()

    module = _load()
    connection = db_session.connection()
    with patch.object(module, 'op', Operations(MigrationContext.configure(connection))):
        module.upgrade()
    db_session.commit()

    left = {
        row.igdb_game_id for row in db_session.query(IgdbPlatformRelease)
        .filter(IgdbPlatformRelease.igdb_game_id.in_([r[1] for r in rows]))
    }
    assert left == {9102, 9104, 9105}
