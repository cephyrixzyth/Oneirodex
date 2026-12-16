"""Steam playtime, achievements, automatic play status and milestone notices."""

import json
import os
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest
from sqlalchemy import and_, select

from oneirodex.models import (
    Game, GlobalSettings, Library, PlaySession, User, UserNotification, UserOwnedTitle,
    user_game_status,
)
from oneirodex.platform import LibraryPlatform
from oneirodex.utils import auto_play_status


@pytest.fixture(autouse=True)
def _store_credential_test_keyring(tmp_path, monkeypatch):
    from cryptography.fernet import Fernet

    path = tmp_path / 'keyring.json'
    path.write_text(json.dumps({
        'active_key_id': 'test',
        'keys': {'test': Fernet.generate_key().decode('ascii')},
    }), encoding='utf-8')
    if os.name != 'nt':
        path.chmod(0o600)
    monkeypatch.setenv('ONEIRODEX_REUSABLE_SECRET_KEYRING_FILE', str(path))


@pytest.fixture
def user(db_session):
    uid = str(uuid4())
    row = User(name=f'act_{uid[:8]}', email=f'act_{uid[:8]}@example.com', role='user',
               user_id=uid, state=True)
    row.set_password('password123')
    db_session.add(row)
    db_session.commit()
    return row


@pytest.fixture
def steam_game(db_session):
    library = Library(name=f'ActLib_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(library)
    db_session.commit()
    app_id = 600_000_000 + (uuid4().int % 99_000_000)
    game = Game(uuid=str(uuid4()), name='Portal Test', library_uuid=library.uuid, steam_app_id=app_id)
    db_session.add(game)
    db_session.commit()
    return game


def _settings(db_session):
    settings = db_session.execute(select(GlobalSettings).order_by(GlobalSettings.id).limit(1)).scalars().first()
    if not settings:
        settings = GlobalSettings()
        db_session.add(settings)
    settings.enable_store_ownership_sync = True
    settings.steam_web_api_key = 'test-key'
    db_session.commit()


def _status(db_session, user_id, game_uuid):
    return db_session.execute(
        select(user_game_status.c.status, user_game_status.c.source).where(and_(
            user_game_status.c.user_id == user_id, user_game_status.c.game_uuid == game_uuid,
        ))
    ).first()


def _owned(app_id, minutes, last_played=None, recent=None):
    entry = {'appid': app_id, 'name': 'Portal Test', 'playtime_forever': minutes}
    if last_played is not None:
        entry['rtime_last_played'] = last_played
    if recent is not None:
        entry['playtime_2weeks'] = recent
    return entry


def _responder(owned_games, achievements=None):
    def fake(method, url, **kwargs):
        resp = MagicMock()
        if 'GetOwnedGames' in url:
            resp.status_code = 200
            resp.json.return_value = {'response': {'game_count': len(owned_games), 'games': owned_games}}
        elif achievements is None:
            resp.status_code = 400
            resp.json.return_value = {}
        else:
            resp.status_code = 200
            resp.json.return_value = {'playerstats': {'achievements': achievements}}
        return resp
    return fake


def test_first_sync_keeps_total_without_inventing_sessions(db_session, user, steam_game):
    from oneirodex.utils.store_ownership import connect_steam_account, sync_steam_owned_games

    _settings(db_session)
    connect_steam_account(user.id, '76561198000000000')
    with patch('oneirodex.utils.store_ownership._outbound',
               side_effect=_responder([_owned(steam_game.steam_app_id, 600, 1_700_000_000, 30)])):
        result = sync_steam_owned_games(user.id)

    assert result['credited_minutes'] == 0
    row = db_session.execute(select(UserOwnedTitle).filter_by(user_id=user.id)).scalars().one()
    assert row.playtime_minutes == 600
    assert row.playtime_recent_minutes == 30
    assert row.last_played_at is not None
    assert db_session.execute(select(PlaySession).filter_by(user_id=user.id)).first() is None
    assert tuple(_status(db_session, user.id, steam_game.uuid)) == ('unfinished', 'auto')


def test_later_sync_credits_the_increase_on_the_last_played_day(db_session, user, steam_game):
    from oneirodex.utils.store_ownership import connect_steam_account, sync_steam_owned_games

    _settings(db_session)
    connect_steam_account(user.id, '76561198000000000')
    app_id = steam_game.steam_app_id
    with patch('oneirodex.utils.store_ownership._outbound', side_effect=_responder([_owned(app_id, 0)])):
        sync_steam_owned_games(user.id)
    assert tuple(_status(db_session, user.id, steam_game.uuid)) == ('unplayed', 'auto')

    played = int(datetime(2026, 12, 10, 21, 0, tzinfo=timezone.utc).timestamp())
    with patch('oneirodex.utils.store_ownership._outbound',
               side_effect=_responder([_owned(app_id, 95, played)])):
        result = sync_steam_owned_games(user.id)

    assert result['credited_minutes'] == 95
    session = db_session.execute(select(PlaySession).filter_by(user_id=user.id)).scalars().one()
    assert session.client == 'steam'
    assert session.status == 'ended'
    assert session.duration_seconds == 95 * 60
    ended = session.ended_at if session.ended_at.tzinfo else session.ended_at.replace(tzinfo=timezone.utc)
    assert ended.date().isoformat() == '2026-12-10'
    assert tuple(_status(db_session, user.id, steam_game.uuid)) == ('unfinished', 'auto')


def test_member_status_is_never_overwritten(db_session, user, steam_game):
    db_session.execute(user_game_status.insert().values(
        user_id=user.id, game_uuid=steam_game.uuid, status='beaten', source=None,
    ))
    db_session.commit()
    for status in ('unplayed', 'unfinished', 'completed'):
        assert auto_play_status.apply(user.id, steam_game.uuid, status) is None
    assert tuple(_status(db_session, user.id, steam_game.uuid)) == ('beaten', None)


def test_auto_status_only_moves_forward(db_session, user, steam_game):
    assert auto_play_status.apply(user.id, steam_game.uuid, 'unfinished') == 'unfinished'
    assert auto_play_status.apply(user.id, steam_game.uuid, 'unplayed') is None
    assert auto_play_status.apply(user.id, steam_game.uuid, 'completed') == 'completed'
    assert tuple(_status(db_session, user.id, steam_game.uuid)) == ('completed', 'auto')


def test_starting_a_session_marks_playing(db_session, user, steam_game):
    from oneirodex.utils.playtime import start_session

    with patch('oneirodex.utils.playtime.user_can_access_game', return_value=True):
        start_session(user.id, steam_game.uuid, 'web')
    assert tuple(_status(db_session, user.id, steam_game.uuid)) == ('unfinished', 'auto')


def test_achievements_reaching_100_percent_complete_and_notify_once(db_session, user, steam_game):
    from oneirodex.utils.store_ownership import connect_steam_account, sync_steam_owned_games

    _settings(db_session)
    connect_steam_account(user.id, '76561198000000000')
    app_id = steam_game.steam_app_id
    half = [{'apiname': 'a', 'achieved': 1}, {'apiname': 'b', 'achieved': 0}]
    full = [{'apiname': 'a', 'achieved': 1}, {'apiname': 'b', 'achieved': 1}]
    with patch('oneirodex.utils.store_ownership._outbound',
               side_effect=_responder([_owned(app_id, 60, recent=10)], half)):
        first = sync_steam_owned_games(user.id)
    assert first['achievements_counted'] == 1
    row = db_session.execute(select(UserOwnedTitle).filter_by(user_id=user.id)).scalars().one()
    assert (row.achievements_unlocked, row.achievements_total) == (1, 2)

    with patch('oneirodex.utils.store_ownership._outbound',
               side_effect=_responder([_owned(app_id, 90, recent=40)], full)):
        second = sync_steam_owned_games(user.id)
    assert second['completed'] == 1
    assert tuple(_status(db_session, user.id, steam_game.uuid)) == ('completed', 'auto')
    notices = db_session.execute(
        select(UserNotification).filter_by(user_id=user.id, kind='milestone')
    ).scalars().all()
    assert len(notices) == 1
    assert notices[0].title == '100% in Portal Test'

    with patch('oneirodex.utils.store_ownership._outbound',
               side_effect=_responder([_owned(app_id, 95, recent=45)], full)):
        third = sync_steam_owned_games(user.id)
    assert third['completed'] == 0


def test_first_achievement_count_at_100_percent_does_not_notify(db_session, user, steam_game):
    from oneirodex.utils.store_ownership import connect_steam_account, sync_steam_owned_games

    _settings(db_session)
    connect_steam_account(user.id, '76561198000000000')
    full = [{'apiname': 'a', 'achieved': 1}]
    with patch('oneirodex.utils.store_ownership._outbound',
               side_effect=_responder([_owned(steam_game.steam_app_id, 60, recent=10)], full)):
        result = sync_steam_owned_games(user.id)
    assert result['completed'] == 0
    assert db_session.execute(
        select(UserNotification).filter_by(user_id=user.id, kind='milestone')
    ).first() is None


def test_game_without_achievements_is_skipped(db_session, user, steam_game):
    from oneirodex.utils.store_ownership import connect_steam_account, sync_steam_owned_games

    _settings(db_session)
    connect_steam_account(user.id, '76561198000000000')
    with patch('oneirodex.utils.store_ownership._outbound',
               side_effect=_responder([_owned(steam_game.steam_app_id, 60, recent=10)], None)):
        result = sync_steam_owned_games(user.id)
    assert result['achievements_counted'] == 0
    row = db_session.execute(select(UserOwnedTitle).filter_by(user_id=user.id)).scalars().one()
    assert row.achievements_total is None


def test_game_details_payload_reports_store_activity(db_session, user, steam_game):
    from oneirodex.utils.store_activity import summary_for_game

    row = UserOwnedTitle(user_id=user.id, store='steam', external_app_id=str(steam_game.steam_app_id),
                         name='Portal Test', matched_game_uuid=steam_game.uuid,
                         playtime_minutes=120, achievements_unlocked=3, achievements_total=10)
    db_session.add(row)
    db_session.commit()
    summary = summary_for_game(user.id, steam_game.uuid)
    assert summary == [{
        'store': 'steam', 'playtime_minutes': 120, 'playtime_recent_minutes': None,
        'last_played_at': None, 'achievements_unlocked': 3, 'achievements_total': 10,
    }]
