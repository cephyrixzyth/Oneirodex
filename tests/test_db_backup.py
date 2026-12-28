"""Backups: make, list, prune, schedule, settings, and restore at the next start."""
import os
import shutil
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from oneirodex.utils import backup_restore, backup_settings, db_backup
from tests.test_routes_setup import admin_user  # noqa: F401  (fixture)

UTC = timezone.utc
HAS_PG = bool(shutil.which('pg_dump') and shutil.which('psql') and shutil.which('pg_restore'))
needs_pg = pytest.mark.skipif(not HAS_PG, reason='PostgreSQL client programs not installed')


@pytest.fixture
def backup_folder(tmp_path, monkeypatch):
    folder = tmp_path / 'backups'
    monkeypatch.setenv('ONEIRODEX_BACKUP_DIR', str(folder))
    monkeypatch.setattr(db_backup, 'pg_tool', lambda name: f'/usr/bin/{name}')
    return folder


@pytest.fixture
def personal_files(tmp_path, monkeypatch):
    folders = {'saves': tmp_path / 'lib' / 'saves', 'avatars': tmp_path / 'lib' / 'avatars'}
    monkeypatch.setattr(db_backup, 'file_folders', lambda: folders)
    (folders['saves'] / '7').mkdir(parents=True)
    (folders['saves'] / '7' / 'zelda.srm').write_bytes(b'old save')
    return folders


@pytest.fixture
def server_in_berlin(monkeypatch):
    monkeypatch.setenv('TZ', 'Europe/Berlin')
    time.tzset()
    yield
    monkeypatch.undo()
    time.tzset()


def _fake_dump(command, env, **kwargs):
    assert 'PGPASSWORD' not in ' '.join(command)
    Path(command[command.index('--file') + 1]).write_bytes(b'PGDMP fake')
    return SimpleNamespace(returncode=0)


def _failing_dump(command, env, **kwargs):
    return SimpleNamespace(returncode=1)


def _write(folder, name):
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / name
    path.write_bytes(b'PGDMP x')
    return path


# -- files --------------------------------------------------------------------

def test_create_list_and_prune(backup_folder):
    base = datetime(2026, 12, 16, 3, 0, tzinfo=UTC)
    names = [db_backup.create_backup(backup_folder, now=base + timedelta(days=i), runner=_fake_dump)['name']
             for i in range(3)]
    assert db_backup.prune(backup_folder, 2) == [names[0]]
    listed = db_backup.list_backups(backup_folder)
    assert [row['name'] for row in listed] == [names[2], names[1]]
    assert listed[0]['created_at'] == '2026-12-18T03:00:00+00:00'
    assert oct(os.stat(backup_folder / names[2]).st_mode & 0o777) == '0o600'


def test_failed_dump_leaves_nothing(backup_folder):
    for include_files in (False, True):
        with pytest.raises(db_backup.BackupError):
            db_backup.create_backup(backup_folder, include_files=include_files, runner=_failing_dump)
    assert not any(backup_folder.iterdir())


def test_an_existing_folder_keeps_its_permissions(backup_folder):
    backup_folder.mkdir()
    backup_folder.chmod(0o755)
    db_backup.create_backup(backup_folder, runner=_fake_dump)
    assert oct(backup_folder.stat().st_mode & 0o777) == '0o755'


def test_resolve_refuses_other_paths(backup_folder):
    for bad in ('../etc/passwd', 'oneirodex.dump', '.oneirodex-20261216-030000.dump.partial'):
        with pytest.raises(LookupError):
            db_backup.resolve(backup_folder, bad)


def test_every_personal_folder_is_included(app, tmp_path, monkeypatch):
    monkeypatch.setenv('ONEIRODEX_LIBRARY_DIR', str(tmp_path))
    folders = db_backup.file_folders()
    assert {'saves', 'pc_saves', 'retroarch', 'guides'} <= set(folders)
    assert folders['guides'] == tmp_path / 'guides'


def test_version_is_read_from_the_name():
    for name in ('oneirodex-20261216-030000-v1.7.6.dump', 'oneirodex-20261216-030000-v1.7.6.tar.gz'):
        assert db_backup.NAME_RE.match(name)['version'] == '1.7.6'


# -- schedule -----------------------------------------------------------------

def _settings(**changes):
    return {**backup_settings._defaults(), **changes}


def test_schedule_uses_the_servers_clock(server_in_berlin):
    now = datetime(2026, 12, 26, 1, 30, tzinfo=UTC)  # Saturday 02:30 in Berlin
    daily = _settings(hour=3)
    assert backup_settings.next_run(daily, now) == datetime(2026, 12, 26, 2, 0, tzinfo=UTC)
    weekly = _settings(every='week', weekday=5, hour=2)
    assert backup_settings._slot(weekly, now) == datetime(2026, 12, 26, 1, 0, tzinfo=UTC)
    assert backup_settings.next_run(weekly, now) == datetime(2027, 1, 2, 1, 0, tzinfo=UTC)
    assert backup_settings.next_run(_settings(auto=False), now) is None


def test_schedule_keeps_its_hour_over_a_clock_change(server_in_berlin):
    now = datetime(2027, 3, 27, 12, 0, tzinfo=UTC)  # the clocks go forward that night
    assert backup_settings.next_run(_settings(hour=4), now) == datetime(2027, 3, 28, 2, 0, tzinfo=UTC)


def test_due_once_per_slot_and_retried_after_a_failure(backup_folder, server_in_berlin):
    settings = _settings(folder=str(backup_folder))
    now = datetime(2026, 12, 26, 2, 5, tzinfo=UTC)
    assert backup_settings.is_due(settings, {}, now), 'no backup yet'
    _write(backup_folder, 'oneirodex-20261225-020500.dump')
    assert backup_settings.is_due(settings, {}, now)
    assert not backup_settings.is_due(settings, {}, now - timedelta(minutes=10)), 'before the hour'
    failed = {'status': 'failed', 'started_at': now.isoformat()}
    assert not backup_settings.is_due(settings, failed, now + timedelta(minutes=30))
    assert backup_settings.is_due(settings, failed, now + timedelta(minutes=61))
    _write(backup_folder, 'oneirodex-20261226-020100.dump')
    assert not backup_settings.is_due(settings, {}, now)
    assert not backup_settings.is_due({**settings, 'auto': False}, {}, now + timedelta(days=9))


def test_automatic_run_prunes_and_alerts_once(app, db_session, backup_folder, monkeypatch):
    alerts = []
    monkeypatch.setattr(backup_settings, '_alert_admins', alerts.append)
    now = datetime(2026, 12, 20, 12, 0, tzinfo=UTC)
    for hours in (0, 2):
        with pytest.raises(db_backup.BackupError):
            backup_settings.run_backup(automatic=True, now=now + timedelta(hours=hours), runner=_failing_dump)
    assert len(alerts) == 1
    assert backup_settings.summary()['last_error'].startswith('pg_dump could not finish')

    backup_settings.save({'keep': 1})
    for days in (1, 2):
        assert backup_settings.run_backup(automatic=True, now=now + timedelta(days=days), runner=_fake_dump)
    assert backup_settings.run_backup(automatic=True, now=now + timedelta(days=2, minutes=5),
                                      runner=_fake_dump) is None
    summary = backup_settings.summary()
    assert summary['last_error'] is None
    assert [row['name'][10:18] for row in summary['backups']] == ['20261222']


# -- settings -----------------------------------------------------------------

def test_variables_are_defaults_until_saved(app, db_session, monkeypatch):
    monkeypatch.setenv('ONEIRODEX_AUTO_BACKUP', 'false')
    monkeypatch.setenv('ONEIRODEX_BACKUP_KEEP', '3')
    assert (backup_settings.load()['auto'], backup_settings.load()['keep']) == (False, 3)
    backup_settings.save({'auto': True})
    assert (backup_settings.load()['auto'], backup_settings.load()['keep']) == (True, 3)


@pytest.mark.parametrize('changes', [
    {}, {'nope': 1}, {'hour': 24}, {'hour': '3'}, {'keep': 0}, {'keep': True}, {'every': 'month'},
    {'auto': 'yes'}, {'folder': 'backups'}, {'folder': '/does/not/exist'},
])
def test_bad_settings_are_refused(app, changes):
    with pytest.raises(ValueError):
        backup_settings.clean(changes)


def test_a_folder_the_web_server_serves_is_refused(app, tmp_path, monkeypatch):
    monkeypatch.setenv('ONEIRODEX_LIBRARY_DIR', str(tmp_path))
    (tmp_path / 'images').mkdir()
    for folder in (tmp_path / 'images', Path(db_backup.__file__).parents[1] / 'static'):
        with pytest.raises(ValueError, match='inside the app'):
            backup_settings.clean({'folder': str(folder)})


# -- routes -------------------------------------------------------------------

def test_admin_routes(client, app, db_session, admin_user, backup_folder, tmp_path, monkeypatch):  # noqa: F811
    monkeypatch.setattr(db_backup.subprocess, 'run', _fake_dump)
    with client.session_transaction() as sess:
        sess['_user_id'] = str(admin_user.id)
        sess['_fresh'] = True
    made = client.post('/api/admin/backups', json={})
    assert made.status_code == 201, made.get_json()
    name = made.get_json()['backup']['name']
    assert client.get('/api/admin/backups').get_json()['backups'][0]['name'] == name
    download = client.get(f'/api/admin/backups/{name}')
    assert download.status_code == 200 and download.data == b'PGDMP fake'
    assert client.get('/api/admin/backups/..%2Fsecret.dump').status_code in (404, 400)

    asked = client.post('/api/admin/backup-restore', json={'name': name}).get_json()
    assert asked['restore']['pending'] == name
    assert client.delete('/api/admin/backup-restore').get_json()['restore']['pending'] is None
    assert client.post('/api/admin/backup-restore', json={'name': '../x'}).status_code == 404

    other = tmp_path / 'other'
    other.mkdir()
    saved = client.put('/api/admin/backups', json={'folder': str(other), 'every': 'week'})
    assert saved.status_code == 200 and saved.get_json()['folder'] == str(other)
    assert client.put('/api/admin/backups', json={'hour': 99}).status_code == 400
    assert client.delete(f'/api/admin/backups/{name}').status_code == 404, 'that one is in the old folder'


def test_signed_out_callers_are_refused(client, app, db_session, backup_folder):
    _write(backup_folder, 'oneirodex-20261216-030000.dump')
    assert client.get('/api/admin/backups/oneirodex-20261216-030000.dump').status_code in (302, 401, 403)
    assert client.post('/api/admin/backup-restore', json={}).status_code in (302, 400, 401, 403)


# -- restore ------------------------------------------------------------------

def test_a_backup_from_a_newer_version_is_refused(backup_folder):
    path = _write(backup_folder, 'oneirodex-20261216-030000-v999.0.0.dump')
    with pytest.raises(db_backup.BackupError, match='Update to that version'):
        backup_restore.request(path)
    assert backup_restore.status()['pending'] is None


def test_an_interrupted_restore_is_not_repeated(backup_folder):
    path = _write(backup_folder, 'oneirodex-20261216-030000.dump')
    backup_restore.request(path)
    (backup_folder / backup_restore.PENDING).rename(backup_folder / backup_restore.RUNNING)
    result = backup_restore.apply_pending()
    assert result['ok'] is False and 'stopped during the restore' in result['message']
    assert backup_restore.apply_pending() is None


def test_a_full_disk_does_not_stop_the_server_from_starting(backup_folder, monkeypatch):
    path = _write(backup_folder, 'oneirodex-20260102-030405-v1.8.0.dump')
    backup_restore.request(path)

    def full(*_args):
        raise db_backup.BackupError('Cannot write to the backup folder.')

    monkeypatch.setattr(backup_restore, '_restore', full)
    monkeypatch.setattr(backup_restore, '_write', full)
    assert backup_restore.apply_pending() is None
    assert backup_restore.status()['pending'] is None


@pytest.fixture
def scratch_database(monkeypatch, tmp_path):
    """A database of its own: a restore drops everything in it."""
    base = make_url(os.environ['TEST_DATABASE_URL'])
    name = f'oneirodex_restore_{os.getpid()}'
    server = create_engine(base, isolation_level='AUTOCOMMIT')
    with server.connect() as conn:
        conn.execute(text(f'DROP DATABASE IF EXISTS {name}'))
        conn.execute(text(f'CREATE DATABASE {name}'))
    url = base.set(database=name)
    monkeypatch.setenv('DATABASE_URL', url.render_as_string(hide_password=False))
    monkeypatch.setenv('ONEIRODEX_BACKUP_DIR', str(tmp_path / 'real'))
    engine = create_engine(url)
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE notes (id serial PRIMARY KEY, body text)"))
        conn.execute(text("INSERT INTO notes (body) VALUES ('kept'), (E'tab\\tand\\nline')"))
    engine.dispose()
    yield engine
    engine.dispose()
    with server.connect() as conn:
        conn.execute(text(f'DROP DATABASE IF EXISTS {name} WITH (FORCE)'))
    server.dispose()


def _notes(engine):
    with engine.connect() as conn:
        return [row[0] for row in conn.execute(text('SELECT body FROM notes ORDER BY id'))]


def _change(engine):
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM notes"))
        conn.execute(text("CREATE TABLE IF NOT EXISTS newer (id int)"))
    engine.dispose()


@needs_pg
def test_restore_puts_database_and_files_back(scratch_database, personal_files, tmp_path):
    folder = tmp_path / 'real'
    # Twice: a restored database has to be restorable again.
    for day in (1, 2):
        made = db_backup.create_backup(folder, include_files=True, now=datetime(2026, 12, day, tzinfo=UTC))
        assert made['has_files']
        _change(scratch_database)
        save = personal_files['saves'] / '7' / 'zelda.srm'
        save.write_bytes(b'newer save')
        (personal_files['saves'] / '7' / 'later.srm').write_bytes(b'made since')

        backup_restore.request(folder / made['name'])
        result = backup_restore.apply_pending()
        assert result['ok'], result
        assert _notes(scratch_database) == ['kept', 'tab\tand\nline']
        with scratch_database.connect() as conn:
            assert conn.execute(text("SELECT to_regclass('public.newer')")).scalar() is None
        scratch_database.dispose()
        assert save.read_bytes() == b'old save'
        assert (personal_files['saves'] / '7' / 'later.srm').read_bytes() == b'made since'
        assert backup_restore.status()['pending'] is None
    leftovers = [p.name for p in folder.iterdir() if p.name.startswith('.')]
    assert leftovers == []


@needs_pg
def test_a_damaged_backup_changes_nothing(scratch_database, tmp_path):
    folder = tmp_path / 'real'
    with scratch_database.begin() as conn:
        conn.execute(text("INSERT INTO notes (body) SELECT md5(g::text) FROM generate_series(1, 20000) g"))
    scratch_database.dispose()
    whole = folder / db_backup.create_backup(folder, now=datetime(2026, 12, 1, tzinfo=UTC))['name']
    data = whole.read_bytes()
    for size in (len(data) // 2, 20):
        whole.write_bytes(data[:size])
        backup_restore.request(whole)
        result = backup_restore.apply_pending()
        assert result['ok'] is False, result
        assert len(_notes(scratch_database)) == 20002
        scratch_database.dispose()
