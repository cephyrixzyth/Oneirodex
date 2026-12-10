"""Suspected mismatches: games whose folder name disagrees with their title, for review."""


def _library(db_session, name, platform):
    from oneirodex.models import Library

    library = Library(name=name, platform=platform)
    db_session.add(library)
    db_session.commit()
    return library


def _game(db_session, library, name, folder, igdb_id, **fields):
    from oneirodex.models import Game

    game = Game(
        name=name, library_uuid=library.uuid, igdb_id=igdb_id,
        full_disk_path=f'/games/{folder}', **fields,
    )
    db_session.add(game)
    db_session.commit()
    return game


def test_lists_disagreeing_pc_games_and_skips_kept_ones(app, db_session):
    from oneirodex.platform import LibraryPlatform
    from oneirodex.runtime_native.scan_unmatched_mutations import ScanUnmatchedMutationData
    from oneirodex.runtime_native.scan_unmatched_reads import ScanUnmatchedReadsData

    pc = _library(db_session, 'Mismatch PC', LibraryPlatform.PCWIN)
    snes = _library(db_session, 'Mismatch SNES', LibraryPlatform.SNES)
    wrong = _game(db_session, pc, 'Star Trek: Armada', 'Star Trek Deep Space Nine Dominion Wars', 990001)
    _game(db_session, pc, 'Hades II', 'Hades II', 990002)
    _game(db_session, pc, 'Star Wars', 'Star Wars Battle for Naboo', 990003, match_locked=True)
    _game(db_session, snes, 'Some Other Title', 'Totally Different Folder', 990004)

    data = ScanUnmatchedReadsData()
    items = data.suspected_mismatch_payloads(pc.uuid)

    assert [item['game_uuid'] for item in items] == [wrong.uuid]
    item = items[0]
    assert item['folder_name'] == 'Star Trek Deep Space Nine Dominion Wars'
    assert item['library_name'] == 'Mismatch PC'
    assert 0 <= item['score'] < 0.9

    result = ScanUnmatchedMutationData().keep_matches([wrong.uuid, 'missing'], actor_id=None)
    db_session.refresh(wrong)
    assert result == {'kept': [wrong.uuid]}
    assert wrong.match_locked is True
    assert data.suspected_mismatch_payloads(pc.uuid) == []


def _with_platforms(db_session, game, *names):
    from oneirodex.models import Platform

    for name in names:
        platform = db_session.query(Platform).filter_by(name=name).first() or Platform(name=name)
        game.platforms.append(platform)
    db_session.commit()
    return game


def test_lists_rom_games_by_file_name_and_by_system(app, db_session):
    from oneirodex.platform import LibraryPlatform
    from oneirodex.runtime_native.scan_unmatched_reads import ScanUnmatchedReadsData

    snes = _library(db_session, 'Mismatch ROMs', LibraryPlatform.SNES)
    right = _with_platforms(
        db_session,
        _game(db_session, snes, 'Super Mario World', 'Super Mario World (USA).sfc', 990101),
        'Super Nintendo Entertainment System', 'Game Boy Advance',
    )
    renamed = _game(db_session, snes, 'Kirby Super Star', 'Star Fox (USA) (Rev 2).sfc', 990102)
    other = _with_platforms(
        db_session,
        _game(db_session, snes, 'Final Fight One', 'Final Fight One (USA).sfc', 990103),
        'Game Boy Advance',
    )
    unknown = _with_platforms(
        db_session,
        _game(db_session, snes, 'Tetris Attack', 'Tetris Attack (USA).sfc', 990104),
        'Some Future Handheld',
    )

    items = ScanUnmatchedReadsData().suspected_mismatch_payloads(snes.uuid)

    assert [item['game_uuid'] for item in items] == [other.uuid, renamed.uuid]
    system, name = items
    assert system['reasons'] == ['system']
    assert system['other_systems'] == ['Game Boy Advance']
    assert system['library_platform'] == LibraryPlatform.SNES.value
    assert system['score'] == 1.0
    assert name['reasons'] == ['name']
    assert name['folder_name'] == 'Star Fox (USA) (Rev 2).sfc'
    assert name['folder_title'] == 'Star Fox'
    assert name['other_systems'] == []
    assert right.uuid not in {item['game_uuid'] for item in items}
    assert unknown.uuid not in {item['game_uuid'] for item in items}


def test_requested_recheck_moves_an_off_system_rom_to_its_own_system(app, db_session):
    from unittest.mock import patch

    from oneirodex.platform import LibraryPlatform
    from oneirodex.utils.match_audit import recheck_game_match

    snes = _library(db_session, 'Recheck ROMs', LibraryPlatform.SNES)
    game = _with_platforms(
        db_session,
        _game(db_session, snes, 'Final Fight', 'Final Fight (USA).sfc', 990201),
        'Arcade',
    )
    snes_entry = {
        'id': 990202, 'name': 'Final Fight', 'slug': 'final-fight-snes-990202',
        'platforms': [{'name': 'Super Nintendo Entertainment System'}],
    }
    searches = []

    def igdb(name, platform_id, limit=10, **kwargs):
        searches.append((name, platform_id))
        return [dict(snes_entry)]

    with patch('oneirodex.utils.services.scan_identify.search_igdb_for_game', side_effect=igdb), \
            patch('oneirodex.utils.services.scan_identify.enumerate_companies'), \
            patch('oneirodex.utils.software_identify.resolve_stage_d_store_candidate') as stores:
        change = recheck_game_match(game, snes, requested=True)

    assert change is not None and change['new'] == 'Final Fight'
    assert game.igdb_id == 990202
    assert searches[0] == ('Final Fight', 19)
    stores.assert_not_called()


def test_requested_recheck_keeps_an_on_system_rom_that_fits(app, db_session):
    from unittest.mock import patch

    from oneirodex.platform import LibraryPlatform
    from oneirodex.utils.match_audit import recheck_game_match

    snes = _library(db_session, 'Keep ROMs', LibraryPlatform.SNES)
    game = _with_platforms(
        db_session,
        _game(db_session, snes, 'Star Fox', 'Star Fox (USA).sfc', 990301),
        'Super Nintendo Entertainment System',
    )
    twin = {'id': 990302, 'name': 'Star Fox', 'platforms': [{'name': 'Super Nintendo Entertainment System'}]}
    with patch('oneirodex.utils.services.scan_identify.search_igdb_for_game', return_value=[twin]):
        assert recheck_game_match(game, snes, requested=True) is None
    assert game.igdb_id == 990301
    assert game.match_checked_at is not None
