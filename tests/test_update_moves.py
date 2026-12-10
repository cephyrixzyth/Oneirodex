"""Organize updates: approved moves, undo and crash recovery (update-organization phase 2)."""
import errno
import os
from unittest import mock

import pytest

from oneirodex.utils.services import update_moves as moves


@pytest.fixture
def setup(app, db_session, tmp_path):
    from oneirodex.models import Game, Library
    from oneirodex.platform import LibraryPlatform

    root = tmp_path / 'library'
    (root / 'Grim Dawn').mkdir(parents=True)
    (root / 'incoming').mkdir()
    library = Library(name='Moves PC', platform=LibraryPlatform.PCWIN, last_scan_folder=str(root))
    db_session.add(library)
    db_session.commit()
    game = Game(name='Grim Dawn', library_uuid=library.uuid, full_disk_path=str(root / 'Grim Dawn'))
    db_session.add(game)
    db_session.commit()
    return library, game, root


def _unmatched(db_session, library, path):
    from oneirodex.models import UnmatchedFolder

    path.mkdir(parents=True)
    (path / 'patch.bin').write_bytes(b'x')
    row = UnmatchedFolder(library_uuid=library.uuid, folder_path=str(path), status='Unmatched', content_type='Games')
    db_session.add(row)
    db_session.commit()
    return row


def _run(db_session, library, root, requested):
    return moves.execute_moves(
        db_session, library=library, requested=requested, update_folder_name='updates',
        allowed_bases=[str(root)],
    )


def test_move_then_undo_round_trip(setup, db_session):
    from oneirodex.models import GameUpdate, UnmatchedFolder, UpdateMove

    library, game, root = setup
    source = root / 'incoming' / 'Grim Dawn Update v1.2.3'
    row = _unmatched(db_session, library, source)
    dest_rel = 'Grim Dawn/updates/Grim Dawn Update v1.2.3'

    summary = _run(db_session, library, root, [{'id': row.id, 'destination_relative': dest_rel}])

    assert [item['id'] for item in summary['moved']] == [row.id]
    assert (root / dest_rel / 'patch.bin').exists() and not source.exists()
    assert db_session.get(UnmatchedFolder, row.id) is None
    move = db_session.get(UpdateMove, summary['moved'][0]['move_id'])
    assert move.state == 'moved' and move.game_uuid == game.uuid
    assert db_session.query(GameUpdate).filter_by(game_uuid=game.uuid).count() == 1

    moves.undo_move(db_session, move_id=move.id, allowed_bases=[str(root)])

    assert (source / 'patch.bin').exists() and not (root / dest_rel).exists()
    assert db_session.get(UpdateMove, move.id).state == 'undone'
    assert db_session.query(GameUpdate).filter_by(game_uuid=game.uuid).count() == 0
    restored = db_session.query(UnmatchedFolder).filter_by(folder_path=str(source)).one()
    assert restored.status == 'Unmatched'


def test_new_game_folder_is_created_and_removed_on_undo(setup, db_session):
    library, _game, root = setup
    row = _unmatched(db_session, library, root / 'incoming' / 'Brand New Game Update v1.0.1')
    dest_rel = 'Brand New Game/updates/Brand New Game Update v1.0.1'

    summary = _run(db_session, library, root, [{'id': row.id, 'destination_relative': dest_rel}])
    assert summary['moved'] and (root / dest_rel).is_dir()

    moves.undo_move(db_session, move_id=summary['moved'][0]['move_id'], allowed_bases=[str(root)])
    assert not (root / 'Brand New Game').exists()


def test_changed_plan_is_skipped_not_moved(setup, db_session):
    library, _game, root = setup
    source = root / 'incoming' / 'Grim Dawn Update v1.2.3'
    row = _unmatched(db_session, library, source)
    summary = _run(db_session, library, root, [{'id': row.id, 'destination_relative': 'Elsewhere/updates/x'}])
    assert summary['moved'] == [] and summary['skipped'][0]['id'] == row.id
    assert source.exists()


def test_failed_commit_reverses_the_rename(setup, db_session):
    from oneirodex.models import UpdateMove

    library, _game, root = setup
    source = root / 'incoming' / 'Grim Dawn Update v1.2.3'
    row = _unmatched(db_session, library, source)
    dest_rel = 'Grim Dawn/updates/Grim Dawn Update v1.2.3'
    with mock.patch('oneirodex.utils.scanning.process_game_updates', side_effect=RuntimeError('boom')):
        summary = _run(db_session, library, root, [{'id': row.id, 'destination_relative': dest_rel}])
    assert summary['failed'] and source.exists() and not (root / dest_rel).exists()
    assert db_session.query(UpdateMove).filter_by(library_uuid=library.uuid).one().state == 'failed'


def test_read_only_error_stops_the_run(setup, db_session):
    library, _game, root = setup
    first = _unmatched(db_session, library, root / 'incoming' / 'Grim Dawn Update v1.2.3')
    second = _unmatched(db_session, library, root / 'incoming' / 'Brand New Game Update v1.0.1')
    requested = [
        {'id': first.id, 'destination_relative': 'Grim Dawn/updates/Grim Dawn Update v1.2.3'},
        {'id': second.id, 'destination_relative': 'Brand New Game/updates/Brand New Game Update v1.0.1'},
    ]
    with mock.patch.object(moves.os, 'rename', side_effect=OSError(errno.EROFS, 'read-only')):
        summary = _run(db_session, library, root, requested)
    assert summary['stopped'] == 'This library is mounted read-only'
    assert len(summary['failed']) == 1 and len(summary['skipped']) == 1
    assert not (root / 'Brand New Game').exists()


def test_running_scan_blocks_the_run(setup, db_session):
    from oneirodex.models import ScanJob

    library, _game, root = setup
    db_session.add(ScanJob(library_uuid=library.uuid, status='Running'))
    db_session.commit()
    with pytest.raises(moves.UpdateMoveBlocked):
        _run(db_session, library, root, [])


def test_undo_refuses_when_original_location_is_taken(setup, db_session):
    library, _game, root = setup
    source = root / 'incoming' / 'Grim Dawn Update v1.2.3'
    row = _unmatched(db_session, library, source)
    summary = _run(db_session, library, root, [
        {'id': row.id, 'destination_relative': 'Grim Dawn/updates/Grim Dawn Update v1.2.3'},
    ])
    source.mkdir()
    with pytest.raises(moves.UpdateMoveBlocked):
        moves.undo_move(db_session, move_id=summary['moved'][0]['move_id'], allowed_bases=[str(root)])
    assert (root / 'Grim Dawn/updates/Grim Dawn Update v1.2.3').exists()


@pytest.mark.parametrize('on_disk, expected', [('destination', 'moved'), ('source', 'failed'), ('neither', 'failed')])
def test_reconcile_settles_interrupted_moves(setup, db_session, on_disk, expected):
    from datetime import datetime, timedelta, timezone

    from oneirodex.models import UpdateMove

    library, _game, root = setup
    source_rel = 'incoming/Grim Dawn Update v1.2.3'
    dest_rel = 'Grim Dawn/updates/Grim Dawn Update v1.2.3'
    if on_disk == 'destination':
        (root / dest_rel).mkdir(parents=True)
    elif on_disk == 'source':
        (root / source_rel).mkdir(parents=True)
    move = UpdateMove(
        run_id='r1', library_uuid=library.uuid, folder_name='Grim Dawn Update v1.2.3',
        source_relative=source_rel, destination_relative=dest_rel, state='moving',
        created_at=datetime.now(timezone.utc) - timedelta(hours=1),
    )
    db_session.add(move)
    db_session.commit()

    review = moves.reconcile_update_moves(db_session)

    assert db_session.get(UpdateMove, move.id).state == expected
    assert review == (1 if on_disk == 'neither' else 0)


def test_recent_moves_have_no_absolute_paths(setup, db_session):
    library, _game, root = setup
    row = _unmatched(db_session, library, root / 'incoming' / 'Grim Dawn Update v1.2.3')
    _run(db_session, library, root, [
        {'id': row.id, 'destination_relative': 'Grim Dawn/updates/Grim Dawn Update v1.2.3'},
    ])
    listed = moves.recent_moves(db_session, library_uuid=library.uuid)
    assert listed and str(root) not in repr(listed) and os.sep + 'library' not in repr(listed)


def test_reconcile_leaves_recent_moves_alone(setup, db_session):
    from datetime import datetime, timezone

    from oneirodex.models import UpdateMove

    library, _game, _root = setup
    move = UpdateMove(
        run_id='r2', library_uuid=library.uuid, folder_name='x', source_relative='incoming/x',
        destination_relative='Grim Dawn/updates/x', state='moving', created_at=datetime.now(timezone.utc),
    )
    db_session.add(move)
    db_session.commit()
    moves.reconcile_update_moves(db_session)
    assert db_session.get(UpdateMove, move.id).state == 'moving'


def _set_mode(db_session, library, mode):
    library.organize_updates_mode = mode
    db_session.commit()


def _after_scan(db_session, library, root):
    return moves.organize_after_scan(
        db_session, library, update_folder_name='updates', allowed_bases=[str(root)],
    )


def test_after_scan_off_does_nothing(setup, db_session):
    library, _game, root = setup
    source = root / 'incoming' / 'Grim Dawn Update v1.2.3'
    _unmatched(db_session, library, source)
    assert _after_scan(db_session, library, root) is None
    assert source.exists()


def test_after_scan_plan_only_logs_and_moves_nothing(setup, db_session):
    library, _game, root = setup
    source = root / 'incoming' / 'Grim Dawn Update v1.2.3'
    _unmatched(db_session, library, source)
    _set_mode(db_session, library, 'plan')
    with mock.patch('oneirodex.utils.event_logging.log_system_event') as log:
        result = _after_scan(db_session, library, root)
    assert result == {'mode': 'plan', 'ready': 1, 'moved': 0}
    assert source.exists()
    assert '1 ready' in log.call_args[0][0]


def test_after_scan_move_waits_for_a_reviewed_run(setup, db_session):
    library, _game, root = setup
    source = root / 'incoming' / 'Grim Dawn Update v1.2.3'
    _unmatched(db_session, library, source)
    _set_mode(db_session, library, 'move')
    with mock.patch('oneirodex.utils.event_logging.log_system_event') as log:
        result = _after_scan(db_session, library, root)
    assert result['moved'] == 0 and source.exists()
    assert 'after a person has moved updates' in log.call_args[0][0]


def test_after_scan_move_moves_ready_updates_after_a_reviewed_run(setup, db_session):
    from datetime import datetime, timezone

    from oneirodex.models import UpdateMove, User

    library, _game, root = setup
    person = User(name='organizer', email='organizer@example.test', user_id='organizer-1', role='admin', state=True)
    person.set_password('synthetic organize-updates fixture password')
    db_session.add(person)
    db_session.commit()
    db_session.add(UpdateMove(
        run_id='earlier', library_uuid=library.uuid, folder_name='x', source_relative='incoming/x',
        destination_relative='Grim Dawn/updates/x', state='undone', created_by=person.id,
        created_at=datetime.now(timezone.utc),
    ))
    db_session.commit()
    ready = root / 'incoming' / 'Grim Dawn Update v1.2.3'
    _unmatched(db_session, library, ready)
    from oneirodex.models import Game

    (root / 'Alan Wake').mkdir()
    db_session.add(Game(name='Alan Wake', library_uuid=library.uuid, full_disk_path=str(root / 'Alan Wake')))
    db_session.commit()
    skipped = root / 'incoming' / 'Alan Wake 2 update 1.2.8 - 1.2.10'
    _unmatched(db_session, library, skipped)
    _set_mode(db_session, library, 'move')

    result = _after_scan(db_session, library, root)

    assert result == {'mode': 'move', 'ready': 1, 'moved': 1}
    assert not ready.exists() and (root / 'Grim Dawn/updates/Grim Dawn Update v1.2.3').exists()
    assert skipped.exists()
    automatic = db_session.query(UpdateMove).filter_by(library_uuid=library.uuid, state='moved').one()
    assert automatic.created_by is None
