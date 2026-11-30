from pathlib import Path
from datetime import datetime, timezone
from uuid import uuid4

import pytest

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

    def blocked_purge(_path, **_kwargs):
        raise PermissionError('Injected file lock')

    with monkeypatch.context() as patch:
        patch.setattr(game_disk_delete.shutil, 'rmtree', blocked_purge)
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

    pending = game_disk_delete.reconcile_game_disk_deletions(
        db_session, allowed_bases=GameDeleteMutationData().allowed_bases(app),
    )

    assert should_skip_scan_dir(staged.name, [], [])
    assert pending == int(replacement)
    assert media.read_bytes() == (b'new fixture bytes' if replacement else b'fixture game bytes')
    assert staged.exists() == replacement
    assert (db_session.get(GameDiskDeletion, game_uuid) is not None) == replacement


def _stage_fixture(session, game_uuid, original, *, phase='prepared'):
    operation_id = uuid4().hex
    staged = original.with_name(f'.oneirodex-delete-{operation_id}')
    job = GameDiskDeletion(
        game_uuid=game_uuid, operation_id=operation_id, original_path=str(original),
        staged_path=str(staged), phase=phase, created_at=datetime.now(timezone.utc),
        parent_identity=game_disk_delete._identity(original.parent.stat()),
        entry_identity=game_disk_delete._identity(original.stat()),
    )
    session.add(job)
    session.commit()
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
    assert (offline / staged.name / media.name).read_bytes() == b'fixture game bytes'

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
