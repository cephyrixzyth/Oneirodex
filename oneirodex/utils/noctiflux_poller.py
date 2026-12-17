"""Background follow-up of files out with Noctiflux.

Once a minute, while any job is still out, ask Noctiflux how each one is doing
and take finished results back into the library. Nothing runs while no job is
active, so an install without Noctiflux never makes a request.
"""
from __future__ import annotations

import logging

from oneirodex.utils.periodic_worker import PeriodicWorker

logger = logging.getLogger(__name__)

POLL_SECONDS = 60
_scheduler = PeriodicWorker('oneirodex-noctiflux')


def start_noctiflux_poller(app):
    def run_once():
        try:
            with app.app_context():
                from oneirodex.utils.noctiflux_jobs import poll_jobs

                counts = poll_jobs()
                if counts['done'] or counts['failed']:
                    logger.info('Noctiflux jobs: %s finished, %s failed', counts['done'], counts['failed'])
        except Exception:
            logger.exception('Noctiflux poll failed')

    return _scheduler.start(run_once, interval=POLL_SECONDS, delay=30)
