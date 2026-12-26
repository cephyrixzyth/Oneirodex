"""What a LanCache on the network already holds, read from its access log.

A LanCache keeps the files Steam and other stores download, so the next PC gets
them at LAN speed. It has no list of games. Its log does name the Steam depot
of every piece, so mounting its log folder read-only is enough to say how much
of a game has passed through it. It cannot say whether the cache has since
thrown some of that away to make room, so the pages say "seen", not "complete".
"""
from __future__ import annotations

import json
import logging
import os
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import delete, func, select

from oneirodex.models import DownloadCacheItem, DownloadCacheLog, Game
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.periodic_worker import PeriodicWorker

logger = logging.getLogger(__name__)

LOG_NAMES = ('access.log', 'access.log.1')
#: Read at most this much in one go, so a first read of a huge log is in steps.
STEP_BYTES = 64 * 1024 * 1024
POLL_SECONDS = 120
#: Something nobody asked for in this long has most likely been thrown away.
FORGET_AFTER = timedelta(days=365)
#: Steam numbers a game's depots just after its app id.
DEPOTS_PER_APP = 10

_LINE = re.compile(
    r'\[(?P<service>[^\]]*)\] .*? \[(?P<time>[^\]]+)\] "(?P<request>[^"]*)" (?P<status>\d{3}) (?P<bytes>\d+) '
    r'"[^"]*" "[^"]*" "(?P<cache>[^"]*)"')
_DEPOT = re.compile(r'/depot/(\d{1,10})/')


def log_folder() -> Path:
    return Path((os.getenv('LANCACHE_LOG_DIR') or '/lancache-logs').strip())


def parse_line(line: str) -> tuple[str, str, int, bool, datetime] | None:
    """(service, depot, bytes, from the cache, when) for a finished piece, from either log format."""
    if line.startswith('{'):
        try:
            row = json.loads(line)
            service, status, size = row['cache_identifier'], str(row['status']), int(row['bytes_sent'])
            path, cache = row['path'], row['upstream_cache_status']
            when = datetime.fromtimestamp(float(row['timestamp']), tz=timezone.utc)
        except (ValueError, KeyError, TypeError, OverflowError, OSError):
            return None
    else:
        match = _LINE.match(line)
        if not match:
            return None
        service, status, size, cache = match['service'], match['status'], int(match['bytes']), match['cache']
        path = match['request'].split(' ')[1] if match['request'].count(' ') else ''
        try:
            when = datetime.strptime(match['time'], '%d/%b/%Y:%H:%M:%S %z')
        except ValueError:
            return None
    if status not in ('200', '206') or not service or not size:
        return None
    service = service.lower()[:40]
    depot = _DEPOT.search(path) if service == 'steam' else None
    return service, depot[1] if depot else '', size, cache == 'HIT', when


def _record(found: dict[tuple[str, str], list]) -> None:
    for (service, item), (stored, served, when) in found.items():
        row = db.session.get(DownloadCacheItem, (service, item))
        if row is None:
            row = DownloadCacheItem(service=service, item=item, stored_bytes=0, served_bytes=0, last_used_at=when)
            db.session.add(row)
        row.stored_bytes += stored
        row.served_bytes += served
        row.last_used_at = max(row.last_used_at, when)


def _read(handle, limit: int) -> tuple[dict, int]:
    """Totals of the whole lines in the next ``limit`` bytes, and how many bytes those lines are."""
    found: dict[tuple[str, str], list] = {}
    used = 0
    while used < limit:
        line = handle.readline(65536)
        if not line.endswith(b'\n'):
            if len(line) < 65536:
                break  # still being written
            used += len(line)
            continue
        used += len(line)
        parsed = parse_line(line.decode('utf-8', 'replace').strip())
        if parsed is None:
            continue
        service, item, size, hit, when = parsed
        total = found.setdefault((service, item), [0, 0, when])
        total[1 if hit else 0] += size
        total[2] = max(total[2], when)
    return found, used


def read_log(folder: Path | None = None, *, step: int = STEP_BYTES) -> bool:
    """Read what is new. True when there is more waiting.

    The row for a log file is locked, so of several server processes one reads.
    """
    path = (folder or log_folder()) / LOG_NAMES[0]
    try:
        stat = path.stat()
    except OSError:
        return False
    key = str(path)[-512:]
    if db.session.get(DownloadCacheLog, key) is None:
        from sqlalchemy.dialects.postgresql import insert

        db.session.execute(insert(DownloadCacheLog).values(path=key, inode=stat.st_ino, position=0)
                           .on_conflict_do_nothing())
        db.session.commit()
    row = db.session.execute(
        select(DownloadCacheLog).where(DownloadCacheLog.path == key).with_for_update(skip_locked=True)
        .execution_options(populate_existing=True)).scalars().first()
    if row is None:
        return False
    more = False
    if row.inode != stat.st_ino:
        # The log was rotated: finish the old file, then start on the new one.
        old = path.with_name(LOG_NAMES[1])
        try:
            if old.stat().st_ino == row.inode:
                more = _advance(row, old, step)
        except OSError:
            pass
        if not more:
            row.inode, row.position = stat.st_ino, 0
            more = True
    else:
        if stat.st_size < row.position:
            row.position = 0  # emptied in place
        more = _advance(row, path, step)
    row.read_at = datetime.now(timezone.utc)
    db.session.execute(delete(DownloadCacheItem).where(DownloadCacheItem.last_used_at < row.read_at - FORGET_AFTER))
    db.session.commit()
    return more


def _advance(row: DownloadCacheLog, path: Path, step: int) -> bool:
    with open(path, 'rb') as handle:
        handle.seek(row.position)
        found, used = _read(handle, step)
    _record(found)
    row.position += used
    return used >= step


# -- answers -----------------------------------------------------------------

def is_set_up() -> bool:
    return (log_folder() / LOG_NAMES[0]).is_file()


def for_steam_apps(app_ids) -> dict[int, dict]:
    """What was seen of each Steam app: its own depots, up to the next game known here."""
    wanted = sorted({int(app_id) for app_id in app_ids if app_id})
    if not wanted:
        return {}
    depots = {}
    for row in db.session.execute(select(DownloadCacheItem).where(
            DownloadCacheItem.service == 'steam', DownloadCacheItem.item != '')).scalars():
        depots[int(row.item)] = row
    if not depots:
        return {}
    known = set(wanted) | set(db.session.execute(
        select(Game.steam_app_id).where(Game.steam_app_id.isnot(None))).scalars())
    found = {}
    for app_id in wanted:
        rows = []
        for depot in range(app_id, app_id + DEPOTS_PER_APP):
            if depot != app_id and depot in known:
                break
            if depot in depots:
                rows.append(depots[depot])
        if rows:
            # 0 when it was cached before the log began: it is there, but how much is unknown.
            found[app_id] = {'bytes': sum(row.stored_bytes for row in rows), 'last_used_at': max(row.last_used_at for row in rows).isoformat()}
    return found


def summary() -> dict:
    rows = db.session.execute(
        select(DownloadCacheItem.service, func.sum(DownloadCacheItem.stored_bytes).label('stored'),
               func.sum(DownloadCacheItem.served_bytes).label('served'),
               func.max(DownloadCacheItem.last_used_at).label('used'))
        .group_by(DownloadCacheItem.service).order_by(func.sum(DownloadCacheItem.served_bytes).desc())).all()
    read_at = db.session.execute(select(func.max(DownloadCacheLog.read_at))).scalar()
    return {
        'set_up': is_set_up(), 'folder': str(log_folder()), 'read_at': read_at.isoformat() if read_at else None,
        'services': [{'service': row.service, 'stored_bytes': int(row.stored), 'served_bytes': int(row.served),
                      'last_used_at': row.used.isoformat()} for row in rows],
    }


_worker = PeriodicWorker('oneirodex-download-cache')


def start_download_cache_reader(app):
    def run_once():
        try:
            with app.app_context():
                while not _worker.stopping and is_set_up() and read_log():
                    pass
        except Exception as exc:  # noqa: BLE001 -- the next round tries again
            logger.warning('Could not read the download cache log: %s', type(exc).__name__)

    return _worker.start(run_once, interval=POLL_SECONDS, delay=30)
