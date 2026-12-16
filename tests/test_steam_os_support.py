"""Windows / macOS / Linux support from Steam, and the Runs on Linux filter."""
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import select

from oneirodex.models import Game, Library
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import steam_os_support
from oneirodex.utils.steam_store_specs import (
    merge_store_specs,
    public_store_specs,
    store_specs_from_steam_details,
)


@pytest.fixture
def library(db_session):
    lib = Library(name=f'OS_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(lib)
    db_session.commit()
    return lib


def _game(db_session, library, name, app_id=None, specs=None):
    game = Game(uuid=str(uuid4()), name=name, library_uuid=library.uuid,
                steam_app_id=app_id, store_specs=specs)
    db_session.add(game)
    db_session.commit()
    return game


def test_steam_details_keep_the_os_list():
    specs = store_specs_from_steam_details(
        {'platforms': {'windows': True, 'mac': False, 'linux': True}})
    assert specs == {'platforms': ['windows', 'linux']}
    assert public_store_specs({'platforms': ['linux', 'windows', 'bogus']}) == {
        'platforms': ['windows', 'linux']}
    # Newest OS answer wins; requirements stay fill-only.
    merged = merge_store_specs(
        {'languages': [{'name': 'English'}], 'platforms': ['windows']},
        {'platforms': ['windows', 'linux']},
    )
    assert merged['platforms'] == ['windows', 'linux']
    assert merged['languages'] == [{'name': 'English'}]


def test_backfill_asks_only_games_without_an_answer(db_session, library):
    pending = _game(db_session, library, 'Old match', app_id=10)
    known = _game(db_session, library, 'Known', app_id=20, specs={'platforms': ['windows']})
    _game(db_session, library, 'Not on Steam')
    asked = []

    def fake_fetch(app_id):
        asked.append(app_id)
        return ['windows', 'linux']

    result = steam_os_support.backfill(fetch=fake_fetch)
    assert asked == [10]
    assert result == {'asked': 1, 'filled': 1}
    db_session.refresh(pending)
    assert pending.store_specs == {'platforms': ['windows', 'linux']}
    db_session.refresh(known)
    assert known.store_specs == {'platforms': ['windows']}
    assert steam_os_support.backfill(fetch=fake_fetch) == {'asked': 0, 'filled': 0}


def test_backfill_stops_when_steam_does_not_answer(db_session, library):
    _game(db_session, library, 'A', app_id=30)
    _game(db_session, library, 'B', app_id=31)
    result = steam_os_support.backfill(fetch=lambda app_id: None)
    assert result == {'asked': 1, 'filled': 0}


def test_runs_on_linux_filter(db_session, library):
    linux = _game(db_session, library, 'Native', specs={'platforms': ['windows', 'linux']})
    _game(db_session, library, 'Windows only', specs={'platforms': ['windows']})
    _game(db_session, library, 'Unknown')
    rows = db.session.execute(
        select(Game.uuid).where(Game.library_uuid == library.uuid,
                                steam_os_support.runs_on_clause('linux'))
    ).scalars().all()
    assert rows == [linux.uuid]

    from oneirodex.utils.browse_filters import apply_badge_filters

    query = apply_badge_filters(select(Game.uuid).where(Game.library_uuid == library.uuid),
                                {'runs_on_linux': '1'}, user=SimpleNamespace(preferences=None))
    assert db.session.execute(query).scalars().all() == [linux.uuid]
