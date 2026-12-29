"""Every few minutes: game night reminders, weekly play-time summaries, and the library's own rules."""
from __future__ import annotations

import logging

from oneirodex.utils.periodic_worker import PeriodicWorker

logger = logging.getLogger(__name__)

_scheduler = PeriodicWorker('oneirodex-reminders')
_CHECK_SECONDS = 120


def start_household_reminders(app):
    def run_once():
        with app.app_context():
            from oneirodex.runtime_native.db_session import native_db as db
            from oneirodex.utils.game_nights import send_reminders
            from oneirodex.utils import automation, cleanup, detail_history
            from oneirodex.utils.play_limits import send_weekly_summaries

            for job in (send_reminders, send_weekly_summaries, automation.run_due, cleanup.run_due,
                        detail_history.forget_old):
                try:
                    job()
                except Exception as exc:  # noqa: BLE001 -- one failure must not stop the loop
                    db.session.rollback()
                    logger.warning('[REMINDERS] %s.%s failed: %s', job.__module__, job.__name__, type(exc).__name__)

    return _scheduler.start(run_once, interval=_CHECK_SECONDS, delay=75)
