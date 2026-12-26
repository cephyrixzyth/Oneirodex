"""Database backups an admin can take, download and schedule from the app.

``pg_dump`` in custom format reads one consistent snapshot while Oneirodex
keeps running, so a backup never needs downtime. When and what to back up is
set on Admin > Server (:mod:`oneirodex.utils.backup_settings`); the
``ONEIRODEX_BACKUP_DIR``, ``ONEIRODEX_BACKUP_KEEP`` and
``ONEIRODEX_AUTO_BACKUP`` variables are the defaults until an admin saves there.

A database-only backup is a ``.dump`` file. With saves and uploads included it
is a ``.tar.gz`` holding ``database.dump`` and ``files/`` (see
:data:`FILE_FOLDERS`).

What is *not* in a backup: game files, covers, themes and the key rings
(``ONEIRODEX_*_KEYRING_FILE``). Store credentials and encrypted saves can only
be read back with those key rings, so the page says to keep them separately.

Restoring replaces the whole database, so it happens while nothing else is
using it: at the next start (:mod:`oneirodex.utils.backup_restore`).
"""
from __future__ import annotations

import logging
import os
import re
import shutil
import subprocess
import tarfile
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

logger = logging.getLogger(__name__)

NAME_RE = re.compile(
    r'^oneirodex-(?P<stamp>\d{8}-\d{6})(?:-v(?P<version>[0-9][0-9A-Za-z.\-]*?))?\.(?P<kind>dump|tar\.gz)$'
)
#: Path of the database inside a backup that also holds files.
DUMP_MEMBER = 'database.dump'
STALE_PARTIAL_SECONDS = 24 * 3600
_lock = threading.Lock()


class BackupError(RuntimeError):
    """A sentence safe to show an admin (never a password or a raw stderr)."""


def file_folders() -> dict[str, Path]:
    """What "saves and uploads" means: archive name -> folder on this server.

    Only things people made and nothing can download again.
    """
    from oneirodex.utils.library_paths import library_dir
    from oneirodex.utils.pc_save_sync import pc_saves_root
    from oneirodex.utils.retroarch_sync import storage_root as retroarch_root
    from oneirodex.utils.runtime_config import get_runtime_config

    config = get_runtime_config() or {}
    library = Path(library_dir())
    uploads = Path(config.get('UPLOAD_FOLDER') or library)
    return {
        'saves': Path(config.get('EMULATOR_SAVES_PATH') or library / 'saves'),
        'pc_saves': pc_saves_root(),
        'retroarch': retroarch_root(),
        'guides': library / 'guides',
        'avatars': uploads / 'images' / 'avatars_users',
        'chat-attachments': uploads / 'chat-attachments',
        'chat-emoji': uploads / 'chat-emoji',
    }


def database_url() -> str:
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


def pg_env_and_args(url: str) -> tuple[dict, list[str]]:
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
    # The Linux standalone bundle keeps its libraries beside the programs.
    libs = (os.getenv('ONEIRODEX_PG_LIB_DIR') or '').strip()
    if libs:
        env['LD_LIBRARY_PATH'] = os.pathsep.join(filter(None, [libs, env.get('LD_LIBRARY_PATH')]))
    sslmode = (parsed.query or {}).get('sslmode')
    if sslmode:
        env['PGSSLMODE'] = str(sslmode if isinstance(sslmode, str) else sslmode[0])
    return env, ['--dbname', str(parsed.database or '')]


def pg_tool(name: str) -> str:
    """A PostgreSQL client program: the bundled one when there is one, else PATH."""
    bundled = (os.getenv('ONEIRODEX_PG_BIN_DIR') or '').strip()
    found = (shutil.which(name, path=bundled) if bundled else None) or shutil.which(name)
    if not found:
        raise BackupError(f'{name} is not installed on this server (postgresql-client).')
    return found


def taken_at(name: str) -> datetime:
    """When a backup was made, from its name: copying a file changes its date."""
    match = NAME_RE.match(name)
    if not match:
        raise LookupError('No such backup')
    return datetime.strptime(match['stamp'], '%Y%m%d-%H%M%S').replace(tzinfo=timezone.utc)


def describe(path: Path) -> dict:
    return {
        'name': path.name,
        'size_bytes': path.stat().st_size,
        'created_at': taken_at(path.name).isoformat(),
        'has_files': path.name.endswith('.tar.gz'),
    }


def list_backups(folder: Path) -> list[dict]:
    try:
        paths = [path for path in folder.iterdir() if NAME_RE.match(path.name) and path.is_file()]
    except OSError:
        return []
    rows = []
    for path in paths:
        try:
            rows.append(describe(path))
        except (OSError, ValueError):
            continue  # removed meanwhile, or a name with an impossible date
    rows.sort(key=lambda row: row['name'], reverse=True)
    return rows


def resolve(folder: Path, name: str) -> Path:
    """The backup file for a listed name; refuses anything else."""
    if not NAME_RE.match(str(name or '')):
        raise LookupError('No such backup')
    path = folder / name
    if not path.is_file():
        raise LookupError('No such backup')
    return path


def prune(folder: Path, keep: int) -> list[str]:
    removed = []
    for row in list_backups(folder)[max(1, keep):]:
        try:
            (folder / row['name']).unlink()
            removed.append(row['name'])
        except OSError:
            logger.warning('Could not remove the old backup %s', row['name'])
    # Half-written files of a server that was stopped mid-backup.
    for path in folder.glob('.oneirodex-*.partial'):
        try:
            if time.time() - path.stat().st_mtime > STALE_PARTIAL_SECONDS:
                path.unlink()
        except OSError:
            pass
    return removed


def ensure_folder(folder: Path) -> None:
    """Create the folder private to this app. An existing one keeps its access."""
    try:
        if not folder.is_dir():
            folder.mkdir(parents=True, exist_ok=True)
            os.chmod(folder, 0o700)
    except OSError as exc:
        raise BackupError(f'Cannot write to the backup folder {folder}.') from exc


def _dump_database(target: Path, runner) -> None:
    env, args = pg_env_and_args(database_url())
    command = [pg_tool('pg_dump'), '--format=custom', '--no-owner', '--no-privileges',
               '--file', str(target), *args]
    try:
        result = (runner or subprocess.run)(command, env=env, capture_output=True, timeout=3600)
    except subprocess.TimeoutExpired as exc:
        raise BackupError('The backup took longer than an hour and was stopped.') from exc
    if getattr(result, 'returncode', 1) != 0 or not target.is_file() or target.stat().st_size == 0:
        # stderr can carry the host name; log the class of failure only.
        logger.warning('Database backup failed (pg_dump exit %s)', getattr(result, 'returncode', None))
        raise BackupError(
            'pg_dump could not finish. Check that the database is up and the backup folder has free space.')


def _add_folder(archive: tarfile.TarFile, label: str, root: Path) -> None:
    """Add regular files only. One deleted while we read is left out, not fatal."""
    for current, _dirs, names in os.walk(root):
        for name in sorted(names):
            path = Path(current, name)
            if path.is_symlink() or not path.is_file():
                continue
            try:
                handle = path.open('rb')
            except FileNotFoundError:
                continue
            with handle:
                info = archive.gettarinfo(fileobj=handle,
                                          arcname=f'files/{label}/{path.relative_to(root).as_posix()}')
                archive.addfile(info, handle)


def _pack(dump: Path, target: Path) -> None:
    with tarfile.open(target, 'w:gz', compresslevel=1) as archive:
        archive.add(dump, arcname=DUMP_MEMBER)
        for label, root in file_folders().items():
            _add_folder(archive, label, root)


def create_backup(folder: Path, *, include_files: bool = False, now: datetime | None = None,
                  runner=None) -> dict:
    """Back up now into ``folder``. Returns the new backup's description."""
    from oneirodex.runtime_info import app_version

    if not _lock.acquire(blocking=False):
        raise BackupError('A backup is already running.')
    try:
        ensure_folder(folder)
        stamp = (now or datetime.now(timezone.utc)).strftime('%Y%m%d-%H%M%S')
        version = re.sub(r'[^0-9A-Za-z.\-]', '', str(app_version or ''))
        stem = f'oneirodex-{stamp}{"-v" + version if version else ""}'
        dump = folder / f'.{stem}.dump.partial'
        packed = folder / f'.{stem}.tar.gz.partial'
        final = folder / f'{stem}{".tar.gz" if include_files else ".dump"}'
        try:
            # Private from the first byte; pg_dump and tarfile reopen the file.
            for path in (dump, packed) if include_files else (dump,):
                path.touch(mode=0o600)
            # The database first: a save written after it is an extra file, not
            # a row pointing at a file the backup lacks.
            _dump_database(dump, runner)
            if include_files:
                _pack(dump, packed)
                packed.replace(final)
            else:
                dump.replace(final)
        except OSError as exc:
            logger.warning('Backup failed: %s', type(exc).__name__)
            raise BackupError(
                f'Cannot write to the backup folder {folder}. Check its free space and permissions.') from exc
        finally:
            for path in (dump, packed):
                try:
                    path.unlink(missing_ok=True)
                except OSError:
                    pass
        return describe(final)
    finally:
        _lock.release()
