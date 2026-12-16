"""Database backups an admin can take, download and schedule from the app.

``pg_dump`` in custom format reads one consistent snapshot while Oneirodex
keeps running, so a backup never needs downtime. Files land in
``ONEIRODEX_BACKUP_DIR`` (default ``/config/backups``, the appdata share on
Unraid and the single-container image) and the newest ``ONEIRODEX_BACKUP_KEEP``
(default 7) are kept. A nightly backup runs unless ``ONEIRODEX_AUTO_BACKUP``
is false.

What is *not* in a dump: game files, covers and uploads under the library
folder, and the key rings (``ONEIRODEX_*_KEYRING_FILE``). Store credentials
and encrypted saves in the dump can only be read back with those key rings,
so the page says to keep them backed up separately.

Restoring replaces the whole database, so it is a deliberate command run with
Oneirodex stopped (see :func:`restore_command`), never a button.
"""
from __future__ import annotations

import logging
import os
import re
import shutil
import subprocess
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path

logger = logging.getLogger(__name__)

NAME_RE = re.compile(r'^oneirodex-\d{8}-\d{6}(?:-v[0-9][0-9A-Za-z.\-]*)?\.dump$')
DEFAULT_KEEP = 7
AUTO_EVERY = timedelta(hours=24)
_lock = threading.Lock()


class BackupError(RuntimeError):
    """A sentence safe to show an admin (never a password or a raw stderr)."""


def backup_dir() -> Path:
    raw = (os.getenv('ONEIRODEX_BACKUP_DIR') or '').strip()
    if raw:
        return Path(raw)
    config = (os.getenv('ONEIRODEX_CONFIG_DIR') or '/config').strip() or '/config'
    return Path(config) / 'backups'


def keep_count() -> int:
    try:
        return max(1, min(365, int(os.getenv('ONEIRODEX_BACKUP_KEEP') or DEFAULT_KEEP)))
    except ValueError:
        return DEFAULT_KEEP


def auto_enabled() -> bool:
    raw = (os.getenv('ONEIRODEX_AUTO_BACKUP') or '').strip().lower()
    return raw not in ('0', 'false', 'no', 'off')


def _database_url() -> str:
    url = (os.getenv('DATABASE_URL') or '').strip()
    if not url:
        try:
            from config import Config

            url = str(Config.SQLALCHEMY_DATABASE_URI or '')
        except Exception:  # noqa: BLE001
            url = ''
    if not url:
        raise BackupError('The database address is not configured.')
    return url


def _pg_env_and_args(url: str) -> tuple[dict, list[str]]:
    """Connection settings as environment, so the password never shows in ``ps``."""
    from sqlalchemy.engine import make_url

    parsed = make_url(url)
    if not parsed.drivername.startswith('postgresql'):
        raise BackupError('In-app backups need PostgreSQL.')
    env = dict(os.environ)
    if parsed.password:
        env['PGPASSWORD'] = str(parsed.password)
    if parsed.host:
        env['PGHOST'] = str(parsed.host)
    if parsed.port:
        env['PGPORT'] = str(parsed.port)
    if parsed.username:
        env['PGUSER'] = str(parsed.username)
    sslmode = (parsed.query or {}).get('sslmode')
    if sslmode:
        env['PGSSLMODE'] = str(sslmode if isinstance(sslmode, str) else sslmode[0])
    return env, ['--dbname', str(parsed.database or '')]


def _pg_dump() -> str:
    found = shutil.which('pg_dump')
    if not found:
        raise BackupError('pg_dump is not installed in this container (postgresql-client).')
    return found


def _describe(path: Path) -> dict:
    stat = path.stat()
    return {
        'name': path.name,
        'size_bytes': stat.st_size,
        'created_at': datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
    }


def list_backups() -> list[dict]:
    folder = backup_dir()
    if not folder.is_dir():
        return []
    rows = [_describe(path) for path in folder.iterdir() if path.is_file() and NAME_RE.match(path.name)]
    rows.sort(key=lambda row: row['name'], reverse=True)
    return rows


def resolve(name: str) -> Path:
    """The backup file for a listed name; refuses anything else."""
    if not NAME_RE.match(str(name or '')):
        raise LookupError('No such backup')
    path = backup_dir() / name
    if not path.is_file():
        raise LookupError('No such backup')
    return path


def delete_backup(name: str) -> None:
    resolve(name).unlink()


def _prune() -> list[str]:
    removed = []
    for row in list_backups()[keep_count():]:
        try:
            (backup_dir() / row['name']).unlink()
            removed.append(row['name'])
        except OSError:
            pass
    return removed


def create_backup(*, now: datetime | None = None, runner=None) -> dict:
    """Dump the database now. Returns the new backup's description."""
    from oneirodex.runtime_info import app_version

    if not _lock.acquire(blocking=False):
        raise BackupError('A backup is already running.')
    try:
        folder = backup_dir()
        try:
            folder.mkdir(parents=True, exist_ok=True)
            os.chmod(folder, 0o700)
        except OSError as exc:
            raise BackupError(f'Cannot write to the backup folder {folder}.') from exc
        stamp = (now or datetime.now(timezone.utc)).strftime('%Y%m%d-%H%M%S')
        version = re.sub(r'[^0-9A-Za-z.\-]', '', str(app_version or ''))
        name = f'oneirodex-{stamp}{"-v" + version if version else ""}.dump'
        final = folder / name
        partial = folder / f'.{name}.partial'
        env, args = _pg_env_and_args(_database_url())
        command = [_pg_dump(), '--format=custom', '--no-owner', '--no-privileges',
                   '--file', str(partial), *args]
        try:
            result = (runner or subprocess.run)(command, env=env, capture_output=True, timeout=3600)
        except subprocess.TimeoutExpired as exc:
            partial.unlink(missing_ok=True)
            raise BackupError('The backup took longer than an hour and was stopped.') from exc
        if getattr(result, 'returncode', 1) != 0 or not partial.is_file() or partial.stat().st_size == 0:
            partial.unlink(missing_ok=True)
            # stderr can carry the host name; log the class of failure only.
            logger.warning('Database backup failed (pg_dump exit %s)', getattr(result, 'returncode', None))
            raise BackupError('pg_dump could not read the database. Check the server log.')
        os.chmod(partial, 0o600)
        partial.replace(final)
        removed = _prune()
        return {**_describe(final), 'pruned': removed}
    finally:
        _lock.release()


def restore_command(name: str) -> str:
    """What to run (with Oneirodex stopped) to put a backup back."""
    return (
        f'pg_restore --clean --if-exists --no-owner --dbname "$DATABASE_URL" '
        f'{backup_dir() / name}'
    )


def summary() -> dict:
    backups = list_backups()
    return {
        'folder': str(backup_dir()),
        'keep': keep_count(),
        'auto': auto_enabled(),
        'backups': backups,
        'restore_example': restore_command(backups[0]['name']) if backups else None,
        'keyring_note': (
            'Back up your key ring files separately: store sign-ins and encrypted saves in '
            'a backup can only be read with them.'
        ),
    }


def maybe_auto_backup(*, now: datetime | None = None) -> dict | None:
    """The nightly backup: runs when the newest one is a day old."""
    if not auto_enabled():
        return None
    now = now or datetime.now(timezone.utc)
    newest = list_backups()[:1]
    if newest:
        created = datetime.fromisoformat(newest[0]['created_at'])
        if now - created < AUTO_EVERY:
            return None
    try:
        return create_backup(now=now)
    except BackupError as exc:
        logger.warning('Nightly backup skipped: %s', exc)
        return None


def start_auto_backup_scheduler(app):
    """Check hourly; back up once a day. Off with ONEIRODEX_AUTO_BACKUP=false."""
    if not auto_enabled():
        logger.info('[BACKUP] Nightly backups off (ONEIRODEX_AUTO_BACKUP=false)')
        return None
    from oneirodex.utils.periodic_worker import PeriodicWorker

    worker = PeriodicWorker('oneirodex-auto-backup')

    def run_once():
        try:
            with app.app_context():
                maybe_auto_backup()
        except Exception as exc:  # noqa: BLE001 - a scheduler must not die
            logger.warning('[BACKUP] Nightly backup check failed: %s', type(exc).__name__)

    return worker.start(run_once, interval=3600, delay=600)
