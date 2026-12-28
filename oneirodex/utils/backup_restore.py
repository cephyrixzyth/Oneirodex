"""Putting a backup back, at the next start.

A restore replaces the whole database, so nothing else may be using it. The one
moment that is true in every kind of install (Compose, the single container
with its built-in database, standalone) is startup, before the schema step. So
an admin *picks* a backup in the app, which only leaves a note in the default
backup folder, and the restore runs when Oneirodex is next restarted.

The database part is one transaction: if anything goes wrong the current
database stays exactly as it was and the server starts with it. The current
database is also backed up first. Saves and uploads in the backup are then
copied over the current ones; files made since are left alone.
"""
from __future__ import annotations

import json
import logging
import shutil
import subprocess
import tarfile
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from oneirodex.utils import db_backup
from oneirodex.utils.db_backup import BackupError

logger = logging.getLogger(__name__)

PENDING = 'restore-pending.json'
RUNNING = 'restore-running.json'
RESULT = 'restore-result.json'


def _note_folder() -> Path:
    from oneirodex.utils.backup_settings import default_folder

    return default_folder()


def _read(name: str) -> dict | None:
    try:
        data = json.loads((_note_folder() / name).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _write(name: str, data: dict) -> None:
    folder = _note_folder()
    db_backup.ensure_folder(folder)
    partial = folder / f'.{name}.partial'
    try:
        partial.write_text(json.dumps(data), encoding='utf-8')
        partial.replace(folder / name)
    except OSError as exc:
        raise BackupError(f'Cannot write to the backup folder {folder}.') from exc


def status() -> dict:
    """What the Backups card shows: a waiting restore, and how the last one went."""
    pending = _read(PENDING)
    result = _read(RESULT)
    return {
        'pending': Path(str(pending.get('path'))).name if pending else None,
        'last': {key: result.get(key) for key in ('name', 'ok', 'message', 'at')} if result else None,
    }


def request(path: Path) -> None:
    """Restore ``path`` at the next start."""
    from oneirodex.runtime_info import app_version
    from oneirodex.utils.app_update_check import is_newer

    match = db_backup.NAME_RE.match(path.name)
    if match and is_newer(match['version'], app_version):
        raise BackupError(
            f'This backup is from Oneirodex {match["version"]}. Update to that version before restoring it.')
    db_backup.pg_tool('pg_restore')
    db_backup.pg_tool('psql')
    _write(PENDING, {'path': str(path)})


def cancel() -> None:
    (_note_folder() / PENDING).unlink(missing_ok=True)


def _finish(name: str, ok: bool, message: str) -> None:
    # A full disk must not keep the server from starting.
    try:
        _write(RESULT, {'name': name, 'ok': ok, 'message': message,
                        'at': datetime.now(timezone.utc).isoformat()})
    except BackupError as exc:
        logger.warning('Could not note how the restore of %s went (%s): %s', name, exc, message)
    try:
        (_note_folder() / RUNNING).unlink(missing_ok=True)
    except OSError as exc:
        logger.warning('Could not remove the note of a running restore: %s', type(exc).__name__)


def apply_pending() -> dict | None:
    """Called once at startup, before the schema step. Never raises for a bad backup."""
    folder = _note_folder()
    interrupted = _read(RUNNING)
    if interrupted:
        _finish(Path(str(interrupted.get('path'))).name, False,
                'The server stopped during the restore. Check your data, and restore again if needed.')
    pending = _read(PENDING)
    if not pending:
        return status()['last'] if interrupted else None
    path = Path(str(pending.get('path')))
    # Renamed before starting, so a restore that kills the server is not retried forever.
    try:
        (folder / PENDING).replace(folder / RUNNING)
    except OSError as exc:
        logger.warning('The restore was not started, its note cannot be moved: %s', type(exc).__name__)
        return None
    try:
        _finish(path.name, True, _restore(path))
    except (BackupError, LookupError) as exc:
        _finish(path.name, False, f'{exc} Nothing was changed.')
    except Exception as exc:  # noqa: BLE001 - the server must still start
        logger.warning('Restore failed: %s', type(exc).__name__)
        _finish(path.name, False, 'The restore stopped unexpectedly. Check your data, and restore again if needed.')
    return status()['last']


def _restore(path: Path) -> str:
    path = db_backup.resolve(path.parent, path.name)
    safety = db_backup.create_backup(path.parent)
    saved = f'The database as it was before is in {safety["name"]}.'
    if path.name.endswith('.dump'):
        _restore_database(path)
        return f'The database was restored. {saved}'
    with tempfile.TemporaryDirectory(prefix='.restore-', dir=path.parent) as work:
        try:
            with tarfile.open(path, 'r:gz') as archive:
                archive.extractall(work, filter='data')
        except (tarfile.TarError, OSError, EOFError) as exc:
            raise BackupError('The backup could not be unpacked: it is damaged, or the disk is full.') from exc
        dump = Path(work, db_backup.DUMP_MEMBER)
        if not dump.is_file():
            raise BackupError('The backup holds no database.')
        _restore_database(dump)
        missed = _restore_files(Path(work, 'files'))
    if missed:
        return f'The database was restored, but {missed} saves or uploads could not be written. {saved}'
    return f'The database, saves and uploads were restored. {saved}'


def _restore_files(source: Path) -> int:
    """Copy the unpacked files over the current ones. Returns how many failed."""
    missed = 0
    for label, target in db_backup.file_folders().items():
        root = source / label
        for item in sorted(root.rglob('*')) if root.is_dir() else ():
            if not item.is_file():
                continue
            destination = target / item.relative_to(root)
            partial = destination.with_name(f'.{destination.name}.restoring')
            try:
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(item, partial)
                partial.replace(destination)
            except OSError:
                missed += 1
    return missed


def _copy_sql(source, target) -> None:
    """Feed ``pg_restore``'s SQL to ``psql``.

    Its first lines set session options, and a newer ``pg_restore`` names one an
    older server does not know. That line only turns a time limit off, so it is
    left out; everything after the options is passed through untouched.
    """
    for line in source:
        if line.startswith(b'SET transaction_timeout'):
            continue
        target.write(line)
        if line.startswith(b'SELECT pg_catalog.set_config'):
            break
    shutil.copyfileobj(source, target)


def _restore_database(dump: Path) -> None:
    env, args = db_backup.pg_env_and_args(db_backup.database_url())
    # Emptied first: a table added after the backup was made would otherwise
    # stay behind and collide with the migration that creates it.
    begin = (b"SET lock_timeout = '60s';\n"
             b'DROP SCHEMA public CASCADE;\nCREATE SCHEMA public;\n')
    psql = [db_backup.pg_tool('psql'), '--no-psqlrc', '--quiet', '--single-transaction',
            '--set', 'ON_ERROR_STOP=1', *args, '--file', '-']
    read = [db_backup.pg_tool('pg_restore'), '--no-owner', '--no-privileges', '--file', '-', str(dump)]
    writer = subprocess.Popen(psql, env=env, stdin=subprocess.PIPE,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    reader = subprocess.Popen(read, env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        try:
            writer.stdin.write(begin)
            _copy_sql(reader.stdout, writer.stdin)
            writer.stdin.flush()
        except BrokenPipeError:
            pass  # psql stopped at an error; its exit code says so below
        reader.stdout.close()
        if reader.wait() != 0 and writer.poll() is None:
            # Half a dump. psql commits when its input ends, so it must not see
            # the end: killed, the server rolls everything back.
            writer.kill()
        try:
            writer.stdin.close()
        except BrokenPipeError:
            pass
        if writer.wait() != 0:
            raise BackupError('The database in this backup could not be read back.')
    finally:
        for process in (reader, writer):
            if process.poll() is None:
                process.kill()
                process.wait()


def announce(result: dict | None, say) -> None:
    if result:
        say(f'[{"OK" if result["ok"] else "WARN"}] Restore of {result["name"]}: {result["message"]}')
