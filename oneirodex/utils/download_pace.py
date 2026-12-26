"""How fast downloads may go: a limit, other hours, and room for whoever is playing.

The limit is for all downloads together. The server runs several processes, so
each transfer keeps a small file fresh in a shared temporary folder; counting
those files tells every process how many ways to share the limit.
"""
from __future__ import annotations

import asyncio
import logging
import os
import re
import tempfile
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

logger = logging.getLogger(__name__)

SETTINGS_KEY = 'downloadPace'
WHILE_PLAYING = ('off', 'slow', 'pause')
REFRESH_SECONDS = 5
# A transfer whose file is older than this has ended without tidying up.
STALE_SECONDS = 30
# A session with no sign of life for this long is over.
PLAYING_WINDOW = timedelta(minutes=3)
PAUSED = -1.0
# A paused download still sends a little, or browsers and proxies give up on it.
PAUSED_BYTES = 1024
_MB = 1024 * 1024
MAX_MB = 10_000
_CLOCK = re.compile(r'([01]\d|2[0-3]):[0-5]\d')

DEFAULTS = {
    'limit_mb': 0,
    'hours_from': '', 'hours_to': '', 'hours_limit_mb': 0,
    'while_playing': 'off', 'playing_limit_mb': 2,
}


def _speed(value, label: str) -> float:
    try:
        number = float(value or 0)
    except (TypeError, ValueError):
        raise ValueError(f'{label} must be a number') from None
    if not 0 <= number <= MAX_MB:
        raise ValueError(f'{label} must be between 0 and {MAX_MB}')
    return round(number, 2)


def clean(body: dict) -> dict:
    start, end = str(body.get('hours_from') or ''), str(body.get('hours_to') or '')
    if bool(start) != bool(end) or any(value and not _CLOCK.fullmatch(value) for value in (start, end)):
        raise ValueError('Give both a start and an end time, such as 18:00 and 23:00')
    if start and start == end:
        raise ValueError('The start and end time are the same')
    playing = str(body.get('while_playing') or 'off')
    if playing not in WHILE_PLAYING:
        raise ValueError('Pick off, slow or pause')
    limits = {
        'limit_mb': _speed(body.get('limit_mb'), 'The limit'),
        'hours_limit_mb': _speed(body.get('hours_limit_mb'), 'The limit for those hours'),
        'playing_limit_mb': _speed(body.get('playing_limit_mb'), 'The limit while someone plays'),
    }
    if playing == 'slow' and not limits['playing_limit_mb']:
        raise ValueError('Give a speed to slow down to while someone plays')
    return {**limits, 'hours_from': start, 'hours_to': end, 'while_playing': playing}


def load() -> dict:
    from oneirodex.utils.global_settings import global_settings_row

    row = global_settings_row()
    stored = (row.settings or {}).get(SETTINGS_KEY) if row else None
    return {**DEFAULTS, **(stored if isinstance(stored, dict) else {})}


def save(body: dict) -> dict:
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.global_settings import global_settings_row_or_create

    settings = clean(body)
    row = global_settings_row_or_create()
    row.settings = {**(row.settings or {}), SETTINGS_KEY: settings}
    db.session.commit()
    return settings


def someone_is_playing(now: datetime | None = None) -> bool:
    from sqlalchemy import select

    from oneirodex.models import PlaySession
    from oneirodex.runtime_native.db_session import native_db as db

    since = ((now or datetime.now(timezone.utc)) - PLAYING_WINDOW).astimezone(timezone.utc).replace(tzinfo=None)
    return db.session.execute(
        select(PlaySession.id).where(PlaySession.status == 'active', PlaySession.last_heartbeat_at >= since)
        .limit(1)).first() is not None


def _in_hours(clock: str, start: str, end: str) -> bool:
    if not start:
        return False
    return start <= clock < end if start < end else clock >= start or clock < end


def rate(settings: dict, *, clock: str, playing: bool) -> float | None:
    """Bytes a second for all downloads together; None is no limit, PAUSED is paused.

    The chosen hours have their own limit instead of the usual one, where 0 is
    none. Someone playing only ever slows things down further.
    """
    limit = settings['limit_mb']
    if _in_hours(clock, settings['hours_from'], settings['hours_to']):
        limit = settings['hours_limit_mb']
    if playing and settings['while_playing'] == 'pause':
        return PAUSED
    if playing and settings['while_playing'] == 'slow':
        limit = min(limit or MAX_MB, settings['playing_limit_mb'])
    return limit * _MB if limit else None


def current_rate() -> float | None:
    settings = load()
    playing = settings['while_playing'] != 'off' and someone_is_playing()
    # The server's own clock, which is what TZ in the container sets.
    return rate(settings, clock=datetime.now().strftime('%H:%M'), playing=playing)


class _Transfer:
    """This transfer's mark in the shared folder."""

    def __init__(self, folder: Path | None = None):
        self.folder = folder or Path(tempfile.gettempdir()) / 'oneirodex-transfers'
        self.path = self.folder / uuid.uuid4().hex

    def count(self) -> int:
        """Say this transfer is alive, and how many there are."""
        try:
            self.folder.mkdir(parents=True, exist_ok=True)
            self.path.touch()
            now, alive = time.time(), 0
            for entry in os.scandir(self.folder):
                try:
                    if now - entry.stat().st_mtime <= STALE_SECONDS:
                        alive += 1
                    else:
                        os.unlink(entry.path)
                except OSError:
                    continue
            return max(1, alive)
        except OSError:
            return 1

    def close(self) -> None:
        self.path.unlink(missing_ok=True)


async def paced(chunks, scope, *, read_rate=current_rate, folder: Path | None = None,
                sleep=asyncio.sleep, clock=time.monotonic):
    """Pass ``chunks`` on no faster than the limit allows.

    ``scope`` opens a database scope for the worker thread that reads the
    settings. A limit that cannot be read never holds up a download.
    """
    transfer = _Transfer(folder)

    def share() -> float | None:
        try:
            with scope():
                allowed = read_rate()
        except Exception as exc:  # noqa: BLE001 -- see the docstring
            logger.warning('Could not read the download limit: %s', type(exc).__name__)
            return None
        if allowed is None or allowed == PAUSED:
            # Keep being counted: a limit may start while this one runs.
            transfer.count()
            return allowed
        return allowed / transfer.count()

    allowed, checked, due = None, None, clock()
    try:
        async for chunk in chunks:
            view = memoryview(chunk)
            while view:
                now = clock()
                if checked is None or now - checked >= REFRESH_SECONDS:
                    allowed, checked = await asyncio.to_thread(share), clock()
                    due = max(due, checked) if allowed else checked
                if allowed is None:
                    piece = len(view)
                elif allowed == PAUSED:
                    piece = PAUSED_BYTES
                else:
                    # A quarter of a second at a time keeps the speed even.
                    piece = max(4096, int(allowed / 4))
                part, view = view[:piece], view[piece:]
                yield bytes(part) if len(part) != len(chunk) else chunk
                if allowed == PAUSED:
                    await sleep(REFRESH_SECONDS)
                elif allowed:
                    # Time lost on a slow line is not made up for in a burst.
                    due = max(due, clock() - 1) + len(part) / allowed
                    wait = due - clock()
                    if wait > 0:
                        await sleep(wait)
    finally:
        transfer.close()
