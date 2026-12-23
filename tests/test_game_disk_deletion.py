from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from threading import Event
from uuid import uuid4

import pytest
from sqlalchemy import delete
from sqlalchemy.orm import Session

from oneirodex.models import Game, GameDiskDeletion, Library, ScanJob
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.game_delete_mutations import (
    GameDeleteMutationData,
    _delete_full_game,
)
from oneirodex.utils.services import game_disk_delete
from oneirodex.utils.gamenames import should_skip_scan_dir


@pytest.fixture
def game_on_disk(app, db_session, tmp_path):
    app.config['DATA_FOLDER_GAMES'] = str(tmp_path)
    library = Library(name='Disk deletion fixture', platform=LibraryPlatform.PCWIN)
    db_session.add(library)
    db_session.flush()
    folder = tmp_path / 'fixture-game'
    folder.mkdir()
    media = folder / 'data.bin'
    media.write_bytes(b'fixture game bytes')
    game = Game(name='Fixture game', library_uuid=library.uuid, full_disk_path=str(folder))
    db_session.add(game)
    db_session.commit()
    return game.uuid, media


def test_rejected_catalog_delete_restores_game(app, db_session, game_on_disk, monkeypatch):
    game_uuid, media = game_on_disk
    data = GameDeleteMutationData()

    def reject_catalog_write(*args, **kwargs):
        raise RuntimeError('Injected catalog write failure')

    monkeypatch.setattr(data, 'delete_game', reject_catalog_write)

    response = _delete_full_game(app, data, {'game_uuid': game_uuid})

    assert response.status_code == 500
    assert data.game(game_uuid) is not None
    assert media.read_bytes() == b'fixture game bytes'
    assert db_session.get(GameDiskDeletion, game_uuid) is None


def test_disk_delete_removes_regular_file_and_catalog_entry(app, db_session, game_on_disk):
    game_uuid, media = game_on_disk
    game = db_session.query(Game).filter_by(uuid=game_uuid).one()
    game.full_disk_path = str(media)
    db_session.commit()

    response = _delete_full_game(app, GameDeleteMutationData(), {'game_uuid': game_uuid})

    assert response.status_code == 200
    assert not media.exists()
    assert media.parent.is_dir()
    assert GameDeleteMutationData().game(game_uuid) is None
    assert db_session.get(GameDiskDeletion, game_uuid) is None


def test_concurrent_delete_attempts_leave_one_result(db_session, game_on_disk, monkeypatch):
    game_uuid, media = game_on_disk
    engine = db_session.get_bind()
    moving = Event()
    release = Event()
    move = game_disk_delete._move_entry

    def hold_first_move(*args, **kwargs):
        moving.set()
        assert release.wait(10)
        return move(*args, **kwargs)

    monkeypatch.setattr(game_disk_delete, '_move_entry', hold_first_move)

    def remove_game():
        with Session(engine) as session:
            def delete_catalog(uuid, job):
                session.execute(delete(Game).where(Game.uuid == uuid))
                job.phase = 'committed'
                session.commit()

            return game_disk_delete.delete_game_from_disk(
                session, game_uuid, str(media.parent), allowed_bases=[media.parent.parent],
                delete_catalog=delete_catalog,
            )

    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(remove_game)
        try:
            assert moving.wait(10)
            second = pool.submit(remove_game)
            with pytest.raises(game_disk_delete.GameDeletionConflict):
                second.result(timeout=5)
        finally:
            release.set()
        assert first.result(timeout=10) is False

    assert not media.exists()
    assert db_session.get(GameDiskDeletion, game_uuid) is None


def test_lost_catalog_commit_acknowledgement_preserves_committed_delete(
    app, db_session, game_on_disk, monkeypatch,
):
    game_uuid, media = game_on_disk
    data = GameDeleteMutationData()
    delete_game = data.delete_game

    def lose_ack(*args, **kwargs):
        delete_game(*args, **kwargs)
        raise RuntimeError('Injected lost acknowledgement after commit')

    monkeypatch.setattr(data, 'delete_game', lose_ack)
    response = _delete_full_game(app, data, {'game_uuid': game_uuid})

    assert response.status_code == 200
    assert data.game(game_uuid) is None
    assert not media.exists()
    assert db_session.get(GameDiskDeletion, game_uuid) is None


def test_committed_game_purge_retries_when_worker_recovers(
    app, db_session, game_on_disk, monkeypatch,
):
    game_uuid, media = game_on_disk
    data = GameDeleteMutationData()

    def blocked_purge(*_args, **_kwargs):
        raise PermissionError('Injected file lock')

    with monkeypatch.context() as patch:
        patch.setattr(game_disk_delete, '_purge_entry', blocked_purge)
        response = _delete_full_game(app, data, {'game_uuid': game_uuid})

    assert response.status_code == 200
    assert b'"cleanup_pending":true' in response.body
    assert data.game(game_uuid) is None
    job = db_session.get(GameDiskDeletion, game_uuid)
    assert job.phase == 'committed'
    assert not media.exists()
    assert Path(job.staged_path).is_dir()
    assert game_disk_delete.reconcile_game_disk_deletions(
        db_session, allowed_bases=data.allowed_bases(app),
    ) == 0
    assert db_session.get(GameDiskDeletion, game_uuid) is None


@pytest.mark.parametrize('replacement', [False, True])
def test_worker_recovers_prepared_deletion_without_overwriting_replacement(
    app, db_session, game_on_disk, replacement,
):
    game_uuid, media = game_on_disk
    job = _stage_fixture(db_session, game_uuid, media.parent)
    original = Path(job.original_path)
    staged = Path(job.staged_path)
    if replacement:
        original.mkdir()
        media.write_bytes(b'new fixture bytes')

    # The request that prepared this row is long gone; a fresh one is left alone.
    assert game_disk_delete.reconcile_game_disk_deletions(
        db_session, allowed_bases=GameDeleteMutationData().allowed_bases(app),
    ) == 0
    assert db_session.get(GameDiskDeletion, game_uuid).phase == 'prepared'

    pending = game_disk_delete.reconcile_game_disk_deletions(
        db_session, allowed_bases=GameDeleteMutationData().allowed_bases(app), grace=timedelta(0),
    )

    assert should_skip_scan_dir(staged.parent.name, [], [])
    assert pending == int(replacement)
    assert media.read_bytes() == (b'new fixture bytes' if replacement else b'fixture game bytes')
    assert staged.exists() == replacement
    assert (db_session.get(GameDiskDeletion, game_uuid) is not None) == replacement


def _stage_fixture(session, game_uuid, original, *, phase='prepared'):
    operation_id = uuid4().hex
    staged = game_disk_delete._staged_path(original, operation_id)
    job = GameDiskDeletion(
        game_uuid=game_uuid, operation_id=operation_id, original_path=str(original),
        staged_path=str(staged), phase=phase, created_at=datetime.now(timezone.utc),
        parent_identity=game_disk_delete._identity(original.parent.stat()),
        entry_identity=game_disk_delete._identity(original.stat()),
    )
    session.add(job)
    session.commit()
    staged.parent.mkdir(mode=0o700)
    original.rename(staged)
    return job


def test_recovery_retains_journal_when_storage_is_replaced(app, db_session, game_on_disk):
    game_uuid, media = game_on_disk
    root = media.parent.parent
    storage = root / 'storage'
    storage.mkdir()
    original = storage / media.parent.name
    media.parent.rename(original)
    job = _stage_fixture(db_session, game_uuid, original, phase='committed')
    staged = Path(job.staged_path)
    offline = root / 'offline-storage'
    storage.rename(offline)
    storage.mkdir()

    assert game_disk_delete.reconcile_game_disk_deletions(db_session, allowed_bases=[root]) == 1
    assert db_session.get(GameDiskDeletion, game_uuid) is not None
    assert (offline / staged.relative_to(storage) / media.name).read_bytes() == b'fixture game bytes'

    storage.rmdir()
    offline.rename(storage)
    assert game_disk_delete.reconcile_game_disk_deletions(db_session, allowed_bases=[root]) == 0
    assert not staged.exists()
    assert db_session.get(GameDiskDeletion, game_uuid) is None


def test_recovery_retries_other_jobs_when_first_entry_changed(db_session, game_on_disk):
    game_uuid, media = game_on_disk
    original = media.parent
    root = original.parent
    job = _stage_fixture(db_session, game_uuid, original, phase='committed')
    staged = Path(job.staged_path)
    staged.rename(root / 'relocated-fixture')
    staged.write_bytes(b'other fixture')
    subsequent = root / 'subsequent-game.bin'
    subsequent.write_bytes(b'second fixture')
    later = _stage_fixture(db_session, str(uuid4()), subsequent, phase='committed')
    later_uuid, later_path = later.game_uuid, Path(later.staged_path)

    assert game_disk_delete.reconcile_game_disk_deletions(db_session, allowed_bases=[root], limit=1) == 1
    assert staged.read_bytes() == b'other fixture'
    assert game_disk_delete.reconcile_game_disk_deletions(db_session, allowed_bases=[root], limit=1) == 0
    assert not later_path.exists()
    assert db_session.get(GameDiskDeletion, later_uuid) is None
    assert db_session.get(GameDiskDeletion, game_uuid) is not None


def test_worker_finishes_an_interrupted_purge(db_session, game_on_disk):
    game_uuid, media = game_on_disk
    original = media.parent
    (original / 'remaining.bin').write_bytes(b'remaining fixture')
    job = _stage_fixture(db_session, game_uuid, original, phase='committed')
    staged = Path(job.staged_path)
    (staged / media.name).unlink()
    assert (staged / 'remaining.bin').read_bytes() == b'remaining fixture'

    assert game_disk_delete.reconcile_game_disk_deletions(db_session, allowed_bases=[original.parent]) == 0
    assert not staged.exists()
    assert db_session.get(GameDiskDeletion, game_uuid) is None


def test_committed_journal_survives_an_original_file_returning(db_session, game_on_disk):
    game_uuid, media = game_on_disk
    original = media.parent
    job = _stage_fixture(db_session, game_uuid, original, phase='committed')
    Path(job.staged_path).rename(original)

    assert game_disk_delete.reconcile_game_disk_deletions(db_session, allowed_bases=[original.parent]) == 1
    assert media.read_bytes() == b'fixture game bytes'
    assert db_session.get(GameDiskDeletion, game_uuid) is not None


def test_scan_admitted_after_early_guard_blocks_staging(app, db_session, game_on_disk, monkeypatch):
    game_uuid, media = game_on_disk
    data = GameDeleteMutationData()
    path_stat = data.game_path_stat

    def stat_after_scan_admission(path):
        db_session.add(ScanJob(status='Running'))
        db_session.commit()
        return path_stat(path)

    monkeypatch.setattr(data, 'game_path_stat', stat_after_scan_admission)
    response = _delete_full_game(app, data, {'game_uuid': game_uuid})

    assert response.status_code == 403
    assert data.game(game_uuid) is not None
    assert media.read_bytes() == b'fixture game bytes'
    assert db_session.get(GameDiskDeletion, game_uuid) is None


def test_delete_falls_back_when_storage_lacks_noreplace_rename(
    app, db_session, game_on_disk, monkeypatch,
):
    # NFS, SMB and FUSE shares without rename2 (Unraid /mnt/user) say EINVAL.
    import errno

    game_uuid, media = game_on_disk

    def unsupported(*args, **kwargs):
        raise OSError(errno.EINVAL, 'Invalid argument')

    monkeypatch.setattr(game_disk_delete, '_rename_noreplace_syscall', unsupported)

    response = _delete_full_game(app, GameDeleteMutationData(), {'game_uuid': game_uuid})

    assert response.status_code == 200
    assert not media.parent.exists()
    assert GameDeleteMutationData().game(game_uuid) is None
    assert db_session.get(GameDiskDeletion, game_uuid) is None
    assert not [p for p in media.parent.parent.iterdir() if p.name.startswith('.oneirodex-delete-')]


def test_fallback_rename_never_replaces_an_existing_entry(tmp_path, monkeypatch):
    import errno

    def unsupported(*args, **kwargs):
        raise OSError(errno.ENOSYS, 'Function not implemented')

    monkeypatch.setattr(game_disk_delete, '_rename_noreplace_syscall', unsupported)
    (tmp_path / 'source').write_text('moved')
    (tmp_path / 'destination').write_text('kept')

    with pytest.raises(FileExistsError):
        game_disk_delete._rename_without_replace(
            tmp_path / 'source', tmp_path / 'destination', source_fd=None, destination_fd=None,
        )
    assert (tmp_path / 'destination').read_text() == 'kept'


def test_symlinked_game_is_refused_with_a_clear_message(app, db_session, game_on_disk):
    game_uuid, media = game_on_disk
    link = media.parent.parent / 'linked-game'
    link.symlink_to(media.parent, target_is_directory=True)
    game = db_session.query(Game).filter_by(uuid=game_uuid).one()
    game.full_disk_path = str(link)
    db_session.commit()

    response = _delete_full_game(app, GameDeleteMutationData(), {'game_uuid': game_uuid})

    assert response.status_code == 409
    assert b'symlink' in response.body
    assert media.read_bytes() == b'fixture game bytes'
    assert GameDeleteMutationData().game(game_uuid) is not None
    assert db_session.get(GameDiskDeletion, game_uuid) is None


def test_mount_with_forced_modes_fails_cleanly_without_blocking_the_game(
    app, db_session, game_on_disk, monkeypatch,
):
    # SMB/CIFS file_mode=0777 or uid= mounts can't keep the quarantine private.
    game_uuid, media = game_on_disk
    real_fstat = game_disk_delete.os.fstat

    def forced_modes(fd):
        info = real_fstat(fd)
        values = list(info)
        values[0] = (info.st_mode & ~0o777) | 0o777
        return game_disk_delete.os.stat_result(values)

    monkeypatch.setattr(game_disk_delete.os, 'fstat', forced_modes)

    response = _delete_full_game(app, GameDeleteMutationData(), {'game_uuid': game_uuid})

    assert response.status_code == 503
    assert b'Remove from library' in response.body
    assert media.read_bytes() == b'fixture game bytes'
    assert db_session.get(GameDiskDeletion, game_uuid) is None
    assert not [p for p in media.parent.parent.iterdir() if p.name.startswith('.oneirodex-delete-')]
    monkeypatch.undo()
    assert _delete_full_game(app, GameDeleteMutationData(), {'game_uuid': game_uuid}).status_code == 200


def test_worker_abandons_a_journal_that_never_finishes(db_session, game_on_disk):
    from datetime import timedelta

    game_uuid, media = game_on_disk
    root = media.parent.parent
    storage = root / 'storage'
    storage.mkdir()
    original = storage / media.parent.name
    media.parent.rename(original)
    job = _stage_fixture(db_session, game_uuid, original, phase='committed')
    staged = Path(job.staged_path)
    offline = root / 'offline-storage'
    storage.rename(offline)
    storage.mkdir()  # a different folder now answers at the old name

    assert game_disk_delete.reconcile_game_disk_deletions(db_session, allowed_bases=[root]) == 1
    assert db_session.get(GameDiskDeletion, game_uuid) is not None

    job = db_session.get(GameDiskDeletion, game_uuid)
    job.created_at = datetime.now(timezone.utc) - game_disk_delete.ABANDON_AFTER - timedelta(minutes=1)
    db_session.commit()

    assert game_disk_delete.reconcile_game_disk_deletions(db_session, allowed_bases=[root]) == 0
    assert db_session.get(GameDiskDeletion, game_uuid) is None
    # Abandoning never deletes: the quarantined files are left for the admin.
    assert (offline / staged.relative_to(storage) / media.name).read_bytes() == b'fixture game bytes'
