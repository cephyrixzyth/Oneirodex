"""Scans match games when IGDB cannot be asked, and move them onto IGDB later.

A fresh library scanned before IGDB was set up used to match nothing: every
folder was recorded as "IGDB unavailable". IGDB is now one source among
several: the store cascade (Steam, GOG, Epic) and ROM hashes still identify the
folder, and a later scan with IGDB set up gives those games IGDB's data.
"""
from __future__ import annotations

from unittest.mock import patch
from uuid import uuid4

import pytest

from oneirodex.models import Game, Library, ScanJob, UnmatchedFolder
from oneirodex.platform import LibraryPlatform
from oneirodex.utils.clients.igdb import IgdbUnavailable
from oneirodex.utils.software_identify import CUSTOM_IGDB_BASE, upsert_stage_d_custom_game

pytestmark = pytest.mark.integration

NOT_CONFIGURED = 'IGDB settings not configured in database'
SCAN_SETTINGS = {
    'use_local_metadata': False,
    'write_local_metadata': False,
    'use_local_images': False,
    'local_metadata_filename': 'oneirodex.json',
    'propose_only_scan': False,
}


@pytest.fixture
def pc_library(db_session):
    lib = Library(name=f'NoIgdb_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(lib)
    db_session.commit()
    return lib


def _job(db_session, lib):
    job = ScanJob(id=str(uuid4()), library_uuid=lib.uuid, status='Running')
    db_session.add(job)
    db_session.commit()
    return job


def _igdb_down(*_args, **_kwargs):
    raise IgdbUnavailable(NOT_CONFIGURED)


def test_scan_without_igdb_matches_from_a_store_title(app, db_session, pc_library):
    from oneirodex.utils.game_core import retrieve_and_save_game

    path = f'/tmp/oneirodex-no-igdb/{uuid4().hex[:6]}/Abandon Ship (Steam 81735)'
    details = {'steam_app_id': 81735, 'name': 'Abandon Ship', 'steam_type': 'game'}
    with patch(
        'oneirodex.utils.services.scan_identify.search_igdb_for_game', side_effect=_igdb_down,
    ), patch(
        'oneirodex.utils.services.scan_identify.fetch_steam_title_by_app_id', return_value='Abandon Ship',
    ), patch(
        'oneirodex.utils.steam_lookup.fetch_steam_app_details', return_value=details,
    ), patch(
        'oneirodex.utils.services.scan_identify.notify_admins_new_game',
    ), patch(
        'oneirodex.utils.software_identify.search_steam_games', return_value=[],
    ), patch(
        'oneirodex.utils.software_identify.search_gog_games', return_value=[],
    ), patch(
        'oneirodex.utils.software_identify.search_epic_games', return_value=[],
    ), patch(
        'oneirodex.utils.services.scan_identify.get_folder_size_in_bytes_updates', return_value=0,
    ):
        game = retrieve_and_save_game('Abandon Ship', path, library_uuid=pc_library.uuid, settings=dict(SCAN_SETTINGS))

    assert game is not None
    assert game.name == 'Abandon Ship'
    assert game.igdb_id >= CUSTOM_IGDB_BASE
    assert game.steam_app_id == 81735


def test_scan_without_igdb_still_records_a_folder_nothing_knows(app, db_session, pc_library):
    from oneirodex.utils.game_core import retrieve_and_save_game

    job = _job(db_session, pc_library)
    path = f'/tmp/oneirodex-no-igdb/{uuid4().hex[:6]}/Nothing Knows This'
    with patch(
        'oneirodex.utils.services.scan_identify.search_igdb_for_game', side_effect=_igdb_down,
    ), patch(
        'oneirodex.utils.services.scan_identify.try_stage_d_store_identify', return_value=None,
    ) as stage_d, patch(
        'oneirodex.utils.set_completion.try_dat_hash_identify', return_value=None,
    ) as dat_hash:
        game = retrieve_and_save_game(
            'Nothing Knows This', path, scan_job_id=job.id,
            library_uuid=pc_library.uuid, settings=dict(SCAN_SETTINGS),
        )

    assert game is None
    assert stage_d.called
    assert dat_hash.called
    db_session.expire_all()
    row = db_session.query(UnmatchedFolder).filter_by(folder_path=path).one()
    assert row.match_reason == 'igdb_unavailable'
    note = db_session.get(ScanJob, job.id).error_message
    assert 'IGDB is not set up' in note


def test_scan_note_tells_not_set_up_from_an_outage():
    from oneirodex.utils.services.scan_identify import igdb_unavailable_scan_note

    assert igdb_unavailable_scan_note(NOT_CONFIGURED).startswith('IGDB is not set up')
    outage = igdb_unavailable_scan_note('Failed to retrieve access token')
    assert outage.startswith('IGDB unavailable: Failed to retrieve access token')


def _store_game(db_session, lib, name='Abandon Ship', steam_app_id=81735):
    path = f'/tmp/oneirodex-no-igdb/{uuid4().hex[:6]}/{name}'
    game = upsert_stage_d_custom_game(
        candidate={
            'source': 'steam',
            'name': name,
            'steam_app_id': steam_app_id,
            'item_kind': 'game',
            'identify_path': 'stage_d',
            'match_mode': 'exact_title',
        },
        full_disk_path=path,
        library_uuid=lib.uuid,
    )
    db_session.commit()
    return game


def _igdb_hit(name='Abandon Ship', igdb_id=None):
    return {
        'id': igdb_id or (900000 + int(uuid4().int % 90000)),
        'name': name,
        'slug': f'{name.lower().replace(" ", "-")}-{uuid4().hex[:4]}',
        'summary': 'From IGDB',
        'platforms': [{'name': 'PC (Microsoft Windows)'}],
    }


def test_a_store_matched_game_moves_onto_igdb_once_it_answers(app, db_session, pc_library):
    from oneirodex.utils.match_audit import upgrade_catalog_games_to_igdb

    game = _store_game(db_session, pc_library)
    hit = _igdb_hit()
    seen = []
    with patch('oneirodex.utils.match_audit.igdb_is_configured', return_value=True), patch(
        'oneirodex.utils.services.scan_identify.search_igdb_for_game', return_value=[hit],
    ), patch(
        'oneirodex.utils.match_audit.is_person_chosen', return_value=False,
    ):
        changes = upgrade_catalog_games_to_igdb([game], pc_library, on_upgraded=seen.append)

    assert [c['new'] for c in changes] == ['Abandon Ship']
    assert seen == changes
    db_session.expire_all()
    game = db_session.get(Game, game.id)
    assert game.igdb_id == hit['id']
    assert game.summary == 'From IGDB'
    # Same product: the Steam identity it already had is kept.
    assert game.steam_app_id == 81735
    assert game.match_checked_at is not None


def test_the_upgrade_never_turns_one_game_into_another(app, db_session, pc_library):
    from oneirodex.utils.match_audit import upgrade_catalog_games_to_igdb

    game = _store_game(db_session, pc_library, name='Stargaze', steam_app_id=None)
    with patch('oneirodex.utils.match_audit.igdb_is_configured', return_value=True), patch(
        'oneirodex.utils.services.scan_identify.search_igdb_for_game', return_value=[_igdb_hit('Stargazer')],
    ), patch(
        'oneirodex.utils.match_audit.is_person_chosen', return_value=False,
    ):
        assert upgrade_catalog_games_to_igdb([game], pc_library) == []

    db_session.expire_all()
    game = db_session.get(Game, game.id)
    assert game.igdb_id >= CUSTOM_IGDB_BASE
    assert game.name == 'Stargaze'
    # Asked and answered: not searched again until the re-check interval.
    assert game.match_checked_at is not None


def test_no_upgrade_searches_while_igdb_is_not_set_up(app, db_session, pc_library):
    from oneirodex.utils.match_audit import upgrade_catalog_games_to_igdb

    game = _store_game(db_session, pc_library)
    with patch('oneirodex.utils.match_audit.igdb_is_configured', return_value=False), patch(
        'oneirodex.utils.services.scan_identify.search_igdb_for_game',
    ) as search:
        assert upgrade_catalog_games_to_igdb([game], pc_library) == []
    search.assert_not_called()


def test_an_igdb_outage_stops_the_upgrade_pass_without_stamping(app, db_session, pc_library):
    from oneirodex.utils.match_audit import upgrade_catalog_games_to_igdb

    first = _store_game(db_session, pc_library, name='Abandon Ship')
    second = _store_game(db_session, pc_library, name='Barony', steam_app_id=335240)
    with patch('oneirodex.utils.match_audit.igdb_is_configured', return_value=True), patch(
        'oneirodex.utils.services.scan_identify.search_igdb_for_game', side_effect=IgdbUnavailable('down'),
    ) as search, patch(
        'oneirodex.utils.match_audit.is_person_chosen', return_value=False,
    ):
        assert upgrade_catalog_games_to_igdb([first, second], pc_library) == []

    assert search.call_count == 1
    db_session.expire_all()
    assert db_session.get(Game, first.id).match_checked_at is None
    assert db_session.get(Game, second.id).match_checked_at is None


def test_only_plain_games_without_an_igdb_id_are_upgraded(app, db_session, pc_library):
    from oneirodex.utils.match_audit import needs_igdb_upgrade

    game = _store_game(db_session, pc_library)
    assert needs_igdb_upgrade(game)
    game.item_kind = 'software'
    assert not needs_igdb_upgrade(game)
    game.item_kind = 'game'
    game.match_locked = True
    assert not needs_igdb_upgrade(game)
    game.match_locked = False
    game.igdb_id = 1234
    assert not needs_igdb_upgrade(game)
