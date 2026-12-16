"""Which systems a Steam game runs on: Windows, macOS, Linux.

New Steam matches get it with the rest of the Steam metadata. Games matched
before this existed are filled in by a small hourly job that asks Steam only
for the ``platforms`` field, a few dozen games at a time, so nobody has to
run a backfill by hand. The answer lives in ``Game.store_specs['platforms']``
(an empty list means Steam was asked and named none).
"""
from __future__ import annotations

import logging
import os

from sqlalchemy import cast, not_, or_, select
from sqlalchemy.dialects.postgresql import JSONB

from oneirodex.models import Game
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.steam_store_specs import parse_os_platforms

logger = logging.getLogger(__name__)

BATCH = 40
OS_LABELS = {'windows': 'Windows', 'mac': 'macOS', 'linux': 'Linux'}


def enabled() -> bool:
    return (os.getenv('ONEIRODEX_STEAM_OS_BACKFILL') or 'true').strip().lower() not in (
        '0', 'false', 'no', 'off')


def fetch_platforms(app_id: int, *, timeout: float = 6.0) -> list[str] | None:
    """Steam's OS list for one app, or None when Steam had no answer."""
    from oneirodex.utils.steam_lookup import _get_with_retry

    url = f'https://store.steampowered.com/api/appdetails?appids={int(app_id)}&filters=platforms'
    try:
        resp = _get_with_retry(url, timeout=timeout, attempts=2)
        if resp is None or resp.status_code != 200:
            return None
        entry = (resp.json() or {}).get(str(int(app_id))) or {}
    except (ValueError, TypeError, AttributeError, OSError):
        return None
    except Exception as exc:  # noqa: BLE001 - network errors come in many shapes
        logger.info('Steam platforms for %s failed: %s', app_id, type(exc).__name__)
        return None
    if not entry.get('success'):
        return []
    data = entry.get('data')
    return parse_os_platforms(data.get('platforms') if isinstance(data, dict) else None)


def missing_platforms_clause():
    specs = cast(Game.store_specs, JSONB)
    return or_(Game.store_specs.is_(None), not_(specs.has_key('platforms')))  # noqa: W601


def runs_on_clause(os_key: str):
    return cast(Game.store_specs, JSONB)['platforms'].contains([os_key])


def backfill(limit: int = BATCH, *, fetch=fetch_platforms) -> dict:
    games = db.session.execute(
        select(Game).where(Game.steam_app_id.isnot(None), missing_platforms_clause())
        .order_by(Game.id).limit(max(1, int(limit)))
    ).scalars().all()
    filled = asked = 0
    for game in games:
        platforms = fetch(game.steam_app_id)
        asked += 1
        if platforms is None:
            # Steam did not answer (rate limit, outage): stop and try next hour.
            break
        specs = dict(game.store_specs or {})
        specs['platforms'] = platforms
        game.store_specs = specs
        filled += 1
    if filled:
        db.session.commit()
    return {'asked': asked, 'filled': filled}


def start_steam_os_scheduler(app):
    if not enabled():
        return None
    from oneirodex.utils.periodic_worker import PeriodicWorker

    worker = PeriodicWorker('oneirodex-steam-os')

    def run_once():
        try:
            with app.app_context():
                backfill()
        except Exception as exc:  # noqa: BLE001 - a scheduler must not die
            db.session.rollback()
            logger.warning('[STEAM-OS] Backfill failed: %s', type(exc).__name__)

    return worker.start(run_once, interval=3600, delay=900)
