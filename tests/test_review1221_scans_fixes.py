"""Regressions for scan scheduling, watch, enrichment and job-state fixes."""
import threading
import time
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from sqlalchemy import select

from oneirodex.models import Library, ScanJob, UnmatchedFolder
from oneirodex.platform import LibraryPlatform
from oneirodex.utils import library_watch, noctiflux_jobs, scan_scheduler
from oneirodex.utils.services import game_enrich
from oneirodex.utils.services import scan_orchestration as scans


def test_watch_ignores_files_the_scan_writes_itself():
    root = '/library'
    for name in (
        'oneirodex.proposal.json',
        'oneirodex.json',
        '.oneirodex.proposal.json.ab12cd.tmp',
    ):
        assert library_watch.classify_watch_path(root, f'/library/Game/{name}') is None
    real = library_watch.classify_watch_path(root, '/library/Game/setup.exe')
    assert real is not None and real['kind'] == 'change'


def test_enrichment_runs_on_a_bounded_pool():
    running = 0
    peak = 0
    done = threading.Event()
    lock = threading.Lock()
    remaining = [12]

    def job():
        nonlocal running, peak
        with lock:
            running += 1
            peak = max(peak, running)
        time.sleep(0.02)
        with lock:
            running -= 1
            remaining[0] -= 1
            if remaining[0] == 0:
                done.set()

    for _ in range(12):
        game_enrich._submit_enrichment(job)
    assert done.wait(10)
    assert 1 <= peak <= game_enrich._ENRICH_MAX_WORKERS


def test_enrichment_pool_survives_a_failing_job():
    done = threading.Event()

    def boom():
        raise RuntimeError('nope')

    game_enrich._submit_enrichment(boom)
    game_enrich._submit_enrichment(done.set)
    assert done.wait(10)


def test_tail_guard_yields_everything_without_a_job():
    assert list(scans._tail_guard([1, 2, 3], None)) == [1, 2, 3]


def test_noctiflux_retry_ignores_the_record_of_an_earlier_attempt():
    records = {
        'old': {'id': 'old', 'variables': {'oneirodex.job': 'j1', 'oneirodex.attempt': '1'}},
        'new': {'id': 'new', 'variables': {'oneirodex.job': 'j1', 'oneirodex.attempt': '2'}},
        'legacy': {'id': 'legacy', 'variables': {'oneirodex.job': 'j1'}},
    }

    class Fake:
        def __init__(self, order):
            self.order = order

        def search(self, _path, limit=0):
            return [{'id': key} for key in self.order]

        def file(self, identifier):
            return records[identifier]

    job = SimpleNamespace(uuid='j1', attempts=2, remote_path='/r', source_path='/s')
    assert noctiflux_jobs._find_record(Fake(['legacy', 'old', 'new']), job)['id'] == 'new'
    first = SimpleNamespace(uuid='j1', attempts=1, remote_path='/r', source_path='/s')
    assert noctiflux_jobs._find_record(Fake(['legacy']), first)['id'] == 'legacy'
    assert noctiflux_jobs._find_record(Fake(['legacy', 'old']), job) is None


@pytest.fixture
def library(db_session):
    row = Library(name='Review scan fixes', platform=LibraryPlatform.PCWIN)
    db_session.add(row)
    db_session.commit()
    return row


def _job(db_session, library, folder, status, **extra):
    values = dict(
        library_uuid=library.uuid, scan_folder=str(folder), folders={str(folder): True},
        content_type='Games', status=status, is_enabled=False,
        last_run=datetime.now(timezone.utc) - timedelta(hours=1),
    )
    values.update(extra)
    row = ScanJob(**values)
    db_session.add(row)
    db_session.commit()
    return row


@pytest.mark.integration
def test_failed_recurring_scan_goes_back_on_its_schedule(app, db_session, library, tmp_path):
    recurring = _job(
        db_session, library, tmp_path, 'Failed', schedule='24_hours',
        schedule_kind='preset', error_message='Cannot access folder',
    )
    once = _job(db_session, library, tmp_path, 'Failed', schedule_kind='once')
    scan_scheduler._rearm_recurring_jobs()
    db_session.refresh(recurring)
    db_session.refresh(once)
    assert recurring.status == 'Scheduled'
    assert recurring.is_enabled is True
    assert recurring.next_run is not None
    assert recurring.error_message == 'Cannot access folder'
    assert once.status == 'Failed'


@pytest.mark.integration
def test_scheduler_skips_a_due_job_without_a_folder(app, db_session, library, tmp_path, monkeypatch):
    past = datetime.now(timezone.utc) - timedelta(minutes=5)
    _job(db_session, library, tmp_path, 'Scheduled', is_enabled=True,
         next_run=past - timedelta(minutes=5), scan_folder=None)
    good = _job(db_session, library, tmp_path, 'Scheduled', is_enabled=True, next_run=past)
    started = []
    from oneirodex.utils import scan_queue

    monkeypatch.setattr(scan_queue, 'drain_scan_queue', lambda *a, **k: None)
    monkeypatch.setattr(scan_queue, 'is_scan_busy', lambda: False)
    monkeypatch.setattr(
        scan_queue, 'restart_or_queue_scan',
        lambda job_id, **_kwargs: started.append(job_id),
    )
    scan_scheduler._run_due_jobs(app)
    assert started == [good.id]


@pytest.mark.integration
def test_new_unmatched_folder_records_its_scan_job(app, db_session, library, tmp_path):
    from oneirodex.utils.scanning import log_unmatched_folder

    job = _job(db_session, library, tmp_path, 'Running', is_enabled=True)
    folder = str(tmp_path / 'Mystery Game')
    log_unmatched_folder(job.id, folder, 'Unmatched', library.uuid)
    row = db_session.execute(
        select(UnmatchedFolder).where(UnmatchedFolder.folder_path == folder)
    ).scalar_one()
    assert row.scan_job_id == job.id


@pytest.mark.integration
def test_cancel_does_not_touch_a_finished_job_and_delete_refuses_a_busy_one(
    app, db_session, library, tmp_path,
):
    from oneirodex.runtime_native.scan_job_mutations import ScanJobMutationData

    data = ScanJobMutationData()
    finished = _job(db_session, library, tmp_path, 'Completed')
    assert data.cancel(finished.id)[1] == 'error'
    db_session.refresh(finished)
    assert finished.status == 'Completed'

    running = _job(db_session, library, tmp_path, 'Running', is_enabled=True)
    assert data.delete(running.id) == 'busy'
    assert data.cancel(running.id)[1] == 'message'
    db_session.refresh(running)
    assert running.status == 'Stopping'

    queued = _job(db_session, library, tmp_path, 'Queued', is_enabled=True)
    assert data.cancel(queued.id)[1] == 'message'
    db_session.refresh(queued)
    assert queued.status == 'Cancelled'
    assert data.delete(queued.id) is True
