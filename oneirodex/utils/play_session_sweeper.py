"""Background sweep that closes play sessions nobody is heartbeating.

A closed tab or a crashed client leaves its session ``active``. Play requests
sweep opportunistically, but on a quiet server nothing would close the last
one; this daemon does, so the time is counted and "now playing" clears.
"""

from __future__ import annotations

import logging
from oneirodex.utils.periodic_worker import PeriodicWorker

logger = logging.getLogger(__name__)

_scheduler = PeriodicWorker('oneirodex-play-sessions')
_CHECK_SECONDS = 300


def start_play_session_sweeper(app):
    """Start the daemon that ends abandoned play sessions (idempotent)."""

    def run_once():
        try:
            with app.app_context():
                from oneirodex.runtime_native.db_session import native_db as db
                from oneirodex.utils.playtime import sweep_stale_sessions

                try:
                    sweep_stale_sessions(config=getattr(app, 'config', None))
                    db.session.commit()
                except Exception:
                    db.session.rollback()
                    raise
        except Exception as exc:  # noqa: BLE001 - housekeeping must not stop the loop
            logger.warning('[PLAY SESSIONS] sweep error: %s', exc)

    return _scheduler.start(run_once, interval=_CHECK_SECONDS, delay=90)
