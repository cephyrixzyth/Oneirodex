"""When backups run, what they hold, where they go, and how the last one went.

An admin sets this on Admin > Server. It is stored in
``GlobalSettings.settings['backups']``; until something is saved there, the
``ONEIRODEX_AUTO_BACKUP``, ``ONEIRODEX_BACKUP_KEEP`` and ``ONEIRODEX_BACKUP_DIR``
variables are the defaults. Times are the server's own time zone (``TZ``).
"""
from __future__ import annotations

import logging
import os
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import select

from oneirodex.models import GlobalSettings
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import db_backup
from oneirodex.utils.db_backup import BackupError
from oneirodex.utils.global_settings import global_settings_row, global_settings_row_or_create

logger = logging.getLogger(__name__)

SETTINGS_KEY = 'backups'
STATE_KEY = 'backup_state'
DEFAULT_KEEP = 7
DEFAULT_HOUR = 3
MAX_KEEP = 365
MAX_FOLDER = 500
#: How often the scheduler looks at the clock.
CHECK_SECONDS = 300
#: A failed automatic backup is tried again after this long.
RETRY_AFTER = timedelta(hours=1)
#: A run still marked as going after this long died with its server.
RUN_LIMIT = timedelta(hours=3)


def default_folder() -> Path:
    raw = (os.getenv('ONEIRODEX_BACKUP_DIR') or '').strip()
    if raw:
        return Path(raw)
    config = (os.getenv('ONEIRODEX_CONFIG_DIR') or '/config').strip() or '/config'
    return Path(config) / 'backups'


def _defaults() -> dict:
    try:
        keep = max(1, min(MAX_KEEP, int(os.getenv('ONEIRODEX_BACKUP_KEEP') or DEFAULT_KEEP)))
    except ValueError:
        keep = DEFAULT_KEEP
    auto = (os.getenv('ONEIRODEX_AUTO_BACKUP') or '').strip().lower() not in ('0', 'false', 'no', 'off')
    return {
        'auto': auto,
        'every': 'day',      # 'day' or 'week'
        'weekday': 0,        # Monday; used when every == 'week'
        'hour': DEFAULT_HOUR,
        'keep': keep,
        'include_files': False,
        'folder': '',        # '' = default_folder()
    }


def _stored(key: str) -> dict:
    row = global_settings_row()
    value = ((row.settings if row is not None else None) or {}).get(key)
    return dict(value) if isinstance(value, dict) else {}


def load() -> dict:
    defaults = _defaults()
    stored = _stored(SETTINGS_KEY)
    return {key: stored.get(key, value) for key, value in defaults.items()}


def folder_of(settings: dict) -> Path:
    return Path(settings['folder']) if settings['folder'] else default_folder()


def _whole_number(value, low: int, high: int, label: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
        raise ValueError(f'{label} must be a whole number from {low} to {high}.')
    return value


def _clean_folder(value) -> str:
    text = str(value or '').strip()
    if not text or Path(text) == default_folder():
        return ''
    if len(text) > MAX_FOLDER or not Path(text).is_absolute():
        raise ValueError('The backup folder must be a full path, such as /backups.')
    from oneirodex.utils.library_paths import PACKAGE_ROOT, library_dir

    folder = Path(text).resolve()
    # Both are served to browsers, so a backup there could be downloaded by anyone.
    for served in (Path(PACKAGE_ROOT), Path(library_dir())):
        if folder.is_relative_to(served.resolve()):
            raise ValueError('That folder is inside the app or its library. Pick one outside them.')
    if not folder.is_dir():
        raise ValueError(
            f'{folder} does not exist on the server. In Docker or Unraid, map the folder into the '
            'container first and enter the container path.')
    try:
        with tempfile.TemporaryFile(dir=folder):
            pass
    except OSError as exc:
        raise ValueError(f'Oneirodex is not allowed to write to {folder}.') from exc
    return str(folder)


def clean(changes: dict) -> dict:
    """Validated copies of the settings in ``changes``. Raises ValueError with a sentence."""
    unknown = set(changes) - set(_defaults())
    if unknown or not changes:
        raise ValueError('Unknown backup setting.')
    out: dict = {}
    for key, value in changes.items():
        if key in ('auto', 'include_files'):
            if not isinstance(value, bool):
                raise ValueError(f'{key} must be true or false.')
            out[key] = value
        elif key == 'every':
            if value not in ('day', 'week'):
                raise ValueError('Backups run every day or every week.')
            out[key] = value
        elif key == 'weekday':
            out[key] = _whole_number(value, 0, 6, 'The day')
        elif key == 'hour':
            out[key] = _whole_number(value, 0, 23, 'The hour')
        elif key == 'keep':
            out[key] = _whole_number(value, 1, MAX_KEEP, 'How many to keep')
        else:
            out[key] = _clean_folder(value)
    return out


def _locked_row() -> GlobalSettings:
    global_settings_row_or_create()
    return db.session.execute(
        select(GlobalSettings).order_by(GlobalSettings.id).limit(1)
        .with_for_update().execution_options(populate_existing=True)
    ).scalars().one()


def _store(row: GlobalSettings, key: str, value: dict) -> None:
    row.settings = {**(row.settings or {}), key: value}
    db.session.commit()


def save(changes: dict) -> dict:
    changes = clean(changes)
    row = _locked_row()
    stored = (row.settings or {}).get(SETTINGS_KEY)
    _store(row, SETTINGS_KEY, {**(stored if isinstance(stored, dict) else {}), **changes})
    return load()


# -- schedule ---------------------------------------------------------------

def _slot(settings: dict, now: datetime) -> datetime:
    """The latest scheduled moment at or before ``now``."""
    # Wall-clock arithmetic, converted at the end, so a clock change does not
    # move the backup by an hour.
    local = now.astimezone().replace(tzinfo=None)
    slot = local.replace(hour=settings['hour'], minute=0, second=0, microsecond=0)
    if settings['every'] == 'week':
        slot -= timedelta(days=(slot.weekday() - settings['weekday']) % 7)
        step = timedelta(days=7)
    else:
        step = timedelta(days=1)
    if slot > local:
        slot -= step
    return slot.astimezone()


def next_run(settings: dict, now: datetime | None = None) -> datetime | None:
    if not settings['auto']:
        return None
    now = now or datetime.now(timezone.utc)
    step = timedelta(days=7 if settings['every'] == 'week' else 1)
    slot = _slot(settings, now).replace(tzinfo=None) + step
    return slot.astimezone()


def _parse(value) -> datetime | None:
    try:
        return datetime.fromisoformat(str(value))
    except ValueError:
        return None


def is_due(settings: dict, state: dict, now: datetime) -> bool:
    if not settings['auto']:
        return False
    tried = _parse(state.get('started_at'))
    if tried is not None:
        wait = {'running': RUN_LIMIT, 'failed': RETRY_AFTER}.get(state.get('status'))
        if wait is not None and timedelta(0) <= now - tried < wait:
            return False
    newest = db_backup.list_backups(folder_of(settings))[:1]
    return not newest or db_backup.taken_at(newest[0]['name']) < _slot(settings, now)


def run_backup(*, automatic: bool, now: datetime | None = None, runner=None) -> dict | None:
    """Make a backup with the saved settings and remember how it went.

    An automatic run does nothing (returns None) unless one is due. The check
    and the claim happen under a row lock, so two server processes do not both
    make tonight's backup.
    """
    now = now or datetime.now(timezone.utc)
    row = _locked_row()
    settings = load()
    before = _stored(STATE_KEY)
    if automatic and not is_due(settings, before, now):
        db.session.rollback()
        return None
    # Committed before the dump, which can take minutes: no lock is held for it.
    _store(row, STATE_KEY, {**before, 'status': 'running', 'started_at': now.isoformat()})
    folder = folder_of(settings)
    try:
        made = db_backup.create_backup(folder, include_files=settings['include_files'], now=now,
                                       runner=runner)
    except Exception as exc:
        message = str(exc) if isinstance(exc, BackupError) else 'The backup stopped unexpectedly.'
        _store(_locked_row(), STATE_KEY, {
            'status': 'failed', 'started_at': now.isoformat(), 'message': message,
            'alerted': bool(automatic or before.get('alerted')),
        })
        if automatic and not before.get('alerted'):
            _alert_admins(message)
        raise
    db_backup.prune(folder, settings['keep'])
    _store(_locked_row(), STATE_KEY, {'status': 'ok', 'started_at': now.isoformat(), 'name': made['name']})
    return made


def _alert_admins(message: str) -> None:
    """Once per run of failures, not once per retry."""
    from oneirodex.utils.notifications import notify_admins

    try:
        notify_admins(kind='backup_failed', title='The automatic backup failed',
                      body=f'{message} It is tried again every hour.',
                      link='/admin/new_server_settings')
        db.session.commit()
    except Exception as exc:  # noqa: BLE001 - the failure is on the Backups card too
        db.session.rollback()
        logger.warning('Could not alert admins about a failed backup: %s', type(exc).__name__)


def summary() -> dict:
    from oneirodex.utils import backup_restore

    now = datetime.now(timezone.utc)
    settings = load()
    folder = folder_of(settings)
    state = _stored(STATE_KEY)
    upcoming = next_run(settings, now)
    failed = state.get('status') == 'failed'
    return {
        'settings': settings,
        'folder': str(folder),
        'default_folder': str(default_folder()),
        'time_zone': now.astimezone().tzname(),
        'next_run_at': upcoming.isoformat() if upcoming else None,
        'last_error': state.get('message') if failed else None,
        'last_error_at': state.get('started_at') if failed else None,
        'backups': db_backup.list_backups(folder),
        'restore': backup_restore.status(),
    }


def start_backup_scheduler(app):
    """Look every few minutes whether a backup is due. The switch is read each
    time, so turning backups on or off needs no restart."""
    from oneirodex.utils.periodic_worker import PeriodicWorker

    worker = PeriodicWorker('oneirodex-auto-backup')

    def run_once():
        try:
            with app.app_context():
                run_backup(automatic=True)
        except BackupError as exc:
            logger.warning('[BACKUP] Automatic backup failed: %s', exc)
        except Exception as exc:  # noqa: BLE001 - a scheduler must not die
            logger.warning('[BACKUP] Automatic backup check failed: %s', type(exc).__name__)

    return worker.start(run_once, interval=CHECK_SECONDS, delay=CHECK_SECONDS)
