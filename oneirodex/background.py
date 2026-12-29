"""Background-worker lifecycle, lifted out of ``create_app()``.

``create_app()`` used to start six or seven daemon schedulers inline. That
coupled app construction to a running process — every script that called
``create_app()`` to get a configured app also spawned threads, and there was
no shutdown path. The servers run via uvicorn → ``asgi.py``, whose ASGI
lifespan handler is the right owner: it starts the workers once on startup and
stops them on shutdown.

Each periodic scheduler owns an interruptible wait and returns a stop handle.
"""

from __future__ import annotations

import logging
import os
import sys

logger = logging.getLogger(__name__)

#: Active workers and workers whose preceding stop attempt timed out.
_WORKER_HANDLES: list[object] = []

#: Set once :func:`start_background_workers` has run its body, so a second call
#: (e.g. a re-entered lifespan) is a no-op rather than a double-start. The
#: individual schedulers already guard themselves with module-level flags; this
#: is belt-and-braces at the entry point.
_STARTED = False


class WorkersStillRunning(RuntimeError):
    """A previous lifespan still owns a worker that has not finished its cycle."""


def _workers_enabled() -> bool:
    """Env gate. Default on; any of 0/false/no/off (case-insensitive) disables."""
    raw = os.getenv('ONEIRODEX_ENABLE_BACKGROUND_WORKERS', 'true')
    return str(raw).strip().lower() not in ('0', 'false', 'no', 'off')


def start_background_workers(app):
    """Start the background schedulers for a live server process (idempotent).

    No-op under pytest (schedulers were already skipped there) and when
    ``ONEIRODEX_ENABLE_BACKGROUND_WORKERS`` is set to a falsy value.
    """
    global _STARTED

    if 'pytest' in sys.modules or 'PYTEST_CURRENT_TEST' in os.environ:
        return
    if not _workers_enabled():
        logger.info(
            "Background workers disabled (ONEIRODEX_ENABLE_BACKGROUND_WORKERS)"
        )
        return
    if _STARTED:
        return
    if _WORKER_HANDLES:
        stop_background_workers()
    _STARTED = True

    with app.app_context():
        # A fresh install prints its one-time setup code where the operator
        # looks first: the container log.
        try:
            from oneirodex.utils.setup_code import ensure_code

            ensure_code(announce=True)
        except Exception as exc:  # noqa: BLE001 - never block startup on this
            logger.warning('Setup code not announced: %s', type(exc).__name__)

        # Database initialization is handled by the InitializationManager before workers start
        # Worker processes skip initialization entirely since it's already done
        if ('pytest' not in sys.modules and 'PYTEST_CURRENT_TEST' not in os.environ and
            os.getenv('ONEIRODEX_INITIALIZATION_COMPLETE') != 'true'):
            # This should only happen in development or if initialization wasn't run
            logger.warning("⚠️  Initialization not completed - this may cause issues")

        if ('pytest' not in sys.modules and 'PYTEST_CURRENT_TEST' not in os.environ):
            # Reclaim scans orphaned by whatever ended the last process.
            #
            # InitializationManager already does this, but only on the operator
            # path (startweb*.sh runs it once before workers). Anything else —
            # a dev server, a respawned worker, a container whose entrypoint was
            # bypassed — booted straight past it, leaving 'Running' rows that no
            # thread was working on. is_scan_busy() then reported busy and every
            # new scan queued behind a ghost for STALE_RUNNING_SECONDS (6h),
            # which is what "scanning is broken" looked like from the admin UI.
            #
            # Safe to run in every process, including multi-worker: the sweep
            # only reclaims jobs whose owning process is provably gone, so a
            # sibling worker's live scan is left alone.
            try:
                from oneirodex.utils.scan_queue import reclaim_stale_busy_jobs
                reclaimed = reclaim_stale_busy_jobs()
                if reclaimed:
                    logger.info(f"[SCAN QUEUE] Reclaimed {reclaimed} orphaned scan job(s) at startup")
            except Exception as exc:
                logger.error(f"[SCAN QUEUE] Startup reclaim failed: {exc}")

            try:
                from oneirodex.utils.scan_scheduler import start_scan_scheduler
                _record_handle(start_scan_scheduler(app))
            except Exception as exc:
                logger.warning(f"[SCAN SCHEDULER] Could not start: {exc}")
            try:
                from oneirodex.utils.library_watch import start_library_watch
                _record_handle(start_library_watch(app))
            except Exception as exc:
                logger.warning(f"[LIBRARY WATCH] Could not start: {exc}")
            try:
                from oneirodex.utils.free_games_poller import start_free_games_scheduler
                _record_handle(start_free_games_scheduler(app))

                from oneirodex.utils.discover_ml.job import start_discover_ml_scheduler
                _record_handle(start_discover_ml_scheduler(app))
            except Exception as exc:
                logger.warning(f"[FREE GAMES] Could not start: {exc}")
            try:
                from oneirodex.utils.subscriptions import start_subscription_reader
                _record_handle(start_subscription_reader(app))
            except Exception as exc:
                logger.warning(f"[SUBSCRIPTIONS] Could not start: {exc}")
            try:
                # Linked store accounts synced once at link time and then went
                # stale (GT-B27) — the live call existed, nothing re-ran it.
                from oneirodex.utils.ownership_poller import start_ownership_scheduler
                _record_handle(start_ownership_scheduler(app))
            except Exception as exc:
                logger.warning(f"[OWNERSHIP] Could not start: {exc}")
            try:
                from oneirodex.utils.store_deals_poller import start_store_deals_scheduler
                _record_handle(start_store_deals_scheduler(app))
            except Exception as exc:
                logger.warning(f"[STORE DEALS] Could not start: {exc}")
            try:
                from oneirodex.utils.email_digest_scheduler import start_email_digest_scheduler
                _record_handle(start_email_digest_scheduler(app))
            except Exception as exc:
                logger.warning(f"[EMAIL DIGEST] Could not start: {exc}")
            try:
                # Community anti-cheat list (INSP-35): one fetch a day into the
                # library volume; details read the cache, never the network.
                from oneirodex.utils.anticheat_poller import start_anticheat_scheduler
                _record_handle(start_anticheat_scheduler(app))
            except Exception as exc:
                logger.warning(f"[ANTICHEAT] Could not start: {exc}")
            try:
                # Community save-location manifest (INSP-1): one fetch a day,
                # compact index beside it; details read the index only.
                from oneirodex.utils.save_paths_poller import start_save_paths_scheduler
                _record_handle(start_save_paths_scheduler(app))
            except Exception as exc:
                logger.warning(f"[SAVE PATHS] Could not start: {exc}")
            try:
                # Abandoned play sessions (closed tab, crashed client) are
                # ended and counted even when nobody else is playing.
                from oneirodex.utils.play_session_sweeper import start_play_session_sweeper
                _record_handle(start_play_session_sweeper(app))
            except Exception as exc:
                logger.warning(f"[PLAY SESSIONS] Could not start: {exc}")
            try:
                # Game night reminders and the weekly play-time summary.
                from oneirodex.utils.household_reminders import start_household_reminders
                _record_handle(start_household_reminders(app))
            except Exception as exc:
                logger.warning(f"[REMINDERS] Could not start: {exc}")
            try:
                # Operator event hooks: off unless ENABLE_PLUGIN_HOOKS is set.
                from oneirodex.utils.plugin_hooks import start_plugin_hooks
                _record_handle(start_plugin_hooks(app))
            except Exception as exc:
                logger.warning(f"[PLUGIN HOOKS] Could not start: {exc}")
            try:
                # Files out with Noctiflux: idle unless a job is active.
                from oneirodex.utils.noctiflux_poller import start_noctiflux_poller
                _record_handle(start_noctiflux_poller(app))
            except Exception as exc:
                logger.warning(f"[NOCTIFLUX] Could not start: {exc}")
            try:
                # Hourly: ask Steam which systems older Steam matches run on.
                from oneirodex.utils.steam_os_support import start_steam_os_scheduler
                _record_handle(start_steam_os_scheduler(app))
            except Exception as exc:
                logger.warning(f"[STEAM-OS] Could not start: {exc}")
            try:
                # Home Assistant sensors over MQTT: idle until an admin adds a broker.
                from oneirodex.utils.home_assistant import start_home_assistant_publisher
                _record_handle(start_home_assistant_publisher(app))
            except Exception as exc:
                logger.warning(f"[HOME ASSISTANT] Could not start: {exc}")
            try:
                # The LAN download cache's log: idle unless its folder is mounted.
                from oneirodex.utils.download_cache import start_download_cache_reader
                _record_handle(start_download_cache_reader(app))
            except Exception as exc:
                logger.warning(f"[DOWNLOAD CACHE] Could not start: {exc}")
            try:
                # Screenshots and clips: idle unless their folder is mounted.
                from oneirodex.utils.captures import start_captures_reader
                _record_handle(start_captures_reader(app))
            except Exception as exc:
                logger.warning(f"[CAPTURES] Could not start: {exc}")
            try:
                # The library as a shelf in a media server: idle until an admin turns it on.
                from oneirodex.utils.media_shelf import start_media_shelf
                _record_handle(start_media_shelf(app))
            except Exception as exc:
                logger.warning(f"[MEDIA SHELF] Could not start: {exc}")
            try:
                # Copies of an admin's own GOG installers: off unless ENABLE_GOG_COPIES is set.
                from oneirodex.utils.gog_copies import start_gog_copies
                _record_handle(start_gog_copies(app))
            except Exception as exc:
                logger.warning(f"[GOG COPIES] Could not start: {exc}")
            try:
                # Backups on the schedule set on Admin > Server.
                from oneirodex.utils.backup_settings import start_backup_scheduler
                _record_handle(start_backup_scheduler(app))
            except Exception as exc:
                logger.warning(f"[BACKUP] Could not start: {exc}")
            try:
                from oneirodex.utils.user_deletion import start_file_cleanup_worker
                _record_handle(start_file_cleanup_worker(app))
            except Exception as exc:
                logger.warning(f"[ACCOUNT DELETION] Could not start cleanup worker: {exc}")


def _record_handle(handle) -> None:
    """Keep any non-falsy handle a ``start_*`` returned, for shutdown."""
    if handle and handle not in _WORKER_HANDLES:
        _WORKER_HANDLES.append(handle)


def stop_background_workers():
    """Stop workers before re-entry and retain failed handles for a subsequent drain."""
    global _STARTED

    for handle in _WORKER_HANDLES:
        signal = getattr(handle, 'request_stop', None)
        if signal:
            signal()
    for handle in reversed(_WORKER_HANDLES.copy()):
        stopper = getattr(handle, 'shutdown', None) or getattr(handle, 'stop', None)
        if stopper is None:
            logger.debug("No stop hook on %r; relying on daemon-thread exit", handle)
            _WORKER_HANDLES.remove(handle)
            continue
        try:
            stopper()
            _WORKER_HANDLES.remove(handle)
        except Exception as exc:
            logger.warning("Stopping %r failed: %s", handle, exc)

    _STARTED = False
    if _WORKER_HANDLES:
        raise WorkersStillRunning(f'{len(_WORKER_HANDLES)} background worker(s) are still stopping')
