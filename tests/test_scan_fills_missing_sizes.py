"""A scan gives games saved without a size one, and leaves the rest alone."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from oneirodex.utils.library_health import PATH_STATUS_OK
from oneirodex.utils.services import scan_orchestration


@pytest.fixture
def root(tmp_path, monkeypatch, db_session):
    monkeypatch.setattr(
        'oneirodex.utils.security.get_allowed_base_directories', lambda _app: [str(tmp_path)])
    folder = tmp_path / 'games'
    folder.mkdir()
    return folder.resolve()


def _game(folder, *, size=0, age_days=30, status=PATH_STATUS_OK):
    folder.mkdir(exist_ok=True)
    (folder / 'setup.exe').write_bytes(b'x' * 2048)
    return SimpleNamespace(
        full_disk_path=str(folder), size=size, path_status=status,
        date_created=datetime.now(timezone.utc) - timedelta(days=age_days))


def test_measures_only_settled_games_without_a_size(root, tmp_path):
    missing = _game(root / 'missing')
    known = _game(root / 'known', size=7)
    new = _game(root / 'new', age_days=0)
    gone = _game(root / 'gone', status='missing')
    elsewhere = _game(tmp_path / 'elsewhere')

    scan_orchestration._fill_missing_sizes([missing, known, new, gone, elsewhere], root, None)

    assert missing.size >= 2048
    assert [known.size, new.size, gone.size, elsewhere.size] == [7, 0, 0, 0]


def test_stops_at_the_limit_for_one_scan(root, monkeypatch):
    monkeypatch.setattr(scan_orchestration, 'MISSING_SIZES_PER_SCAN', 1)
    games = [_game(root / 'a'), _game(root / 'b')]
    scan_orchestration._fill_missing_sizes(games, root, None)
    assert games[0].size and not games[1].size
