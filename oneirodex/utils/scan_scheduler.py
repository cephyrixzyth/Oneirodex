"""Background poller for scheduled library scans."""

from __future__ import annotations

from oneirodex.utils.periodic_worker import PeriodicWorker
from datetime import datetime, timezone

from sqlalchemy import select

_scheduler = PeriodicWorker('oneirodex-scan-scheduler')
_POLL_SECONDS = 60


def start_scan_scheduler(app):
    """Start a daemon that runs due ScanJobs (idempotent)."""

    def run_once():
        try:
            with app.app_context():
                database_scope = lambda _app: app.app_context()
                _run_due_jobs(app, database_scope=database_scope)
        except Exception as exc:
            print(f"[SCAN SCHEDULER] Error: {exc}")

    return _scheduler.start(run_once, interval=_POLL_SECONDS)


def _run_due_jobs(app, *, database_scope=None):
    from oneirodex.models import ScanJob
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.scan_queue import drain_scan_queue, is_scan_busy

    # Prefer explicit FIFO Queued requests over recurring Scheduled jobs.
    # Also reclaim stale Stopping/Running so idle+Queued cannot stick forever.
    promoted = drain_scan_queue(app, database_scope=database_scope)
    if promoted:
        return

    _rearm_recurring_jobs()

    if is_scan_busy():
        return

    now = datetime.now(timezone.utc)
    jobs = db.session.execute(
        select(ScanJob).filter(
            ScanJob.is_enabled.is_(True),
            ScanJob.status == 'Scheduled',
            ScanJob.next_run.isnot(None),
        ).order_by(ScanJob.next_run)
    ).scalars().all()

    job = None
    for candidate in jobs:
        next_run = candidate.next_run
        if next_run is None:
            continue
        if next_run.tzinfo is None:
            next_run = next_run.replace(tzinfo=timezone.utc)
        if next_run > now:
            continue
        if not candidate.scan_folder:
            # One unusable row must not block every other due job.
            print(f'[SCAN SCHEDULER] Job {candidate.id} has no scan_folder; skipping')
            continue
        job = candidate
        break

    if job is None:
        return

    from oneirodex.utils.scan_queue import restart_or_queue_scan

    restart_or_queue_scan(
        job.id, app=app, scheduled=True, database_scope=database_scope,
    )


def _rearm_recurring_jobs():
    """Put a recurring job that ended Failed or Cancelled back on its schedule.

    Every failure path leaves the row terminal with no ``next_run``. Without
    this, one run against an offline share ends the schedule for good. The
    error message stays on the row until the next run starts.
    """
    from oneirodex.models import ScanJob
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.scan_queue import job_next_run_from_row

    rows = db.session.execute(
        select(ScanJob).filter(ScanJob.status.in_(('Failed', 'Cancelled')))
    ).scalars().all()
    changed = False
    for job in rows:
        if not job.scan_folder:
            continue
        try:
            next_run = job_next_run_from_row(job)
        except Exception as exc:  # noqa: BLE001
            print(f'[SCAN SCHEDULER] Job {job.id} has an unusable schedule: {exc}')
            continue
        if next_run is None:
            continue
        job.next_run = next_run
        job.status = 'Scheduled'
        job.is_enabled = True
        changed = True
    if changed:
        try:
            db.session.commit()
        except Exception as exc:  # noqa: BLE001
            db.session.rollback()
            print(f'[SCAN SCHEDULER] Could not re-arm recurring scans: {exc}')
