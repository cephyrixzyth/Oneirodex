"""In-app database backups: create, list, prune, download, and the nightly rule."""
import os
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

from oneirodex.utils import db_backup
from tests.test_routes_setup import admin_user  # noqa: F401  (fixture)


@pytest.fixture
def backup_folder(tmp_path, monkeypatch):
    folder = tmp_path / 'backups'
    monkeypatch.setenv('ONEIRODEX_BACKUP_DIR', str(folder))
    monkeypatch.setenv('ONEIRODEX_BACKUP_KEEP', '2')
    monkeypatch.setattr(db_backup, '_pg_dump', lambda: '/usr/bin/pg_dump')
    return folder


def _fake_dump(command, env, **kwargs):
    assert 'PGPASSWORD' not in ' '.join(command)
    target = Path(command[command.index('--file') + 1])
    target.write_bytes(b'PGDMP fake')
    return SimpleNamespace(returncode=0)


def test_create_list_and_prune(backup_folder):
    base = datetime(2026, 12, 16, 3, 0, tzinfo=timezone.utc)
    names = [db_backup.create_backup(now=base + timedelta(days=i), runner=_fake_dump)['name'] for i in range(3)]

    listed = [row['name'] for row in db_backup.list_backups()]
    assert listed == [names[2], names[1]]  # keep=2, newest first
    assert all(db_backup.NAME_RE.match(name) for name in listed)
    assert oct(os.stat(backup_folder / listed[0]).st_mode & 0o777) == '0o600'


def test_failed_dump_leaves_nothing(backup_folder):
    with pytest.raises(db_backup.BackupError):
        db_backup.create_backup(runner=lambda *a, **k: SimpleNamespace(returncode=1))
    assert db_backup.list_backups() == []
    assert not any(backup_folder.iterdir())


def test_resolve_refuses_other_paths(backup_folder):
    for bad in ('../etc/passwd', 'oneirodex.dump', '.oneirodex-20261216-030000.dump.partial'):
        with pytest.raises(LookupError):
            db_backup.resolve(bad)


def test_nightly_waits_a_day(backup_folder):
    now = datetime.now(timezone.utc)
    db_backup.create_backup(now=now, runner=_fake_dump)
    assert db_backup.maybe_auto_backup(now=now + timedelta(hours=3)) is None


@pytest.mark.skipif(not (shutil.which('pg_dump') or os.path.exists('/usr/lib/postgresql/16/bin/pg_dump')),
                    reason='pg_dump not installed')
def test_real_pg_dump_of_the_test_database(tmp_path, monkeypatch):
    monkeypatch.setenv('ONEIRODEX_BACKUP_DIR', str(tmp_path))
    found = shutil.which('pg_dump') or '/usr/lib/postgresql/16/bin/pg_dump'
    monkeypatch.setattr(db_backup, '_pg_dump', lambda: found)
    result = db_backup.create_backup()
    assert result['size_bytes'] > 0
    assert (tmp_path / result['name']).read_bytes()[:5] == b'PGDMP'


def test_admin_routes_list_create_and_download(client, app, db_session, admin_user, backup_folder, monkeypatch):
    monkeypatch.setattr(db_backup, 'create_backup', lambda: db_backup.__dict__['_describe'](
        _write(backup_folder, 'oneirodex-20261216-030000-v1.7.6.dump')))
    with client.session_transaction() as sess:
        sess['_user_id'] = str(admin_user.id)
        sess['_fresh'] = True
    made = client.post('/api/admin/backups', json={})
    assert made.status_code == 201, made.get_json()
    listed = client.get('/api/admin/backups').get_json()
    assert listed['backups'][0]['name'] == 'oneirodex-20261216-030000-v1.7.6.dump'
    download = client.get('/api/admin/backups/oneirodex-20261216-030000-v1.7.6.dump')
    assert download.status_code == 200 and download.data == b'PGDMP x'
    assert client.get('/api/admin/backups/..%2Fsecret.dump').status_code in (404, 400)


def _write(folder, name):
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / name
    path.write_bytes(b'PGDMP x')
    return path
