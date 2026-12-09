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
