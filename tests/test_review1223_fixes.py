"""Regression tests for the 2026-12-23 review fixes that need no database."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace


def test_xbox_last_played_is_compared_in_utc_whatever_the_server_zone(monkeypatch):
    import time

    from oneirodex.utils.store_ownership_xbox import _utc_epoch

    epoch = 1_766_400_000
    stored = datetime.fromtimestamp(epoch, tz=timezone.utc).replace(tzinfo=None)
    monkeypatch.setenv('TZ', 'America/New_York')
    time.tzset()
    try:
        assert _utc_epoch(stored) == epoch
        assert _utc_epoch(stored.replace(tzinfo=timezone.utc)) == epoch
        assert _utc_epoch(None) is None
    finally:
        monkeypatch.delenv('TZ')
        time.tzset()


def test_igdb_upgrade_budget_is_not_spent_on_games_it_would_skip(monkeypatch):
    from oneirodex.utils import match_audit

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    recent = [SimpleNamespace(name=f'recent {n}', match_checked_at=now - timedelta(days=1),
                              match_locked=False) for n in range(3)]
    locked = SimpleNamespace(name='locked', match_checked_at=None, match_locked=True)
    due = SimpleNamespace(name='due', match_checked_at=None, match_locked=False)
    tried = []
    monkeypatch.setattr(match_audit, 'igdb_is_configured', lambda: True)
    monkeypatch.setattr(match_audit, 'needs_igdb_upgrade', lambda game: True)
    monkeypatch.setattr(
        match_audit, 'upgrade_game_to_igdb',
        lambda game, library, **kwargs: tried.append(game.name),
    )

    match_audit.upgrade_catalog_games_to_igdb(
        [*recent, locked, due], SimpleNamespace(name='PC'), limit=1,
    )

    assert tried == ['due']
