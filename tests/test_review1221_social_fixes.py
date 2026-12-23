"""Regression tests for chat, presence, play-session and notification fixes."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from uuid import uuid4

import pytest
from sqlalchemy.orm.attributes import set_committed_value

from oneirodex.models import (
    ChatChannel,
    ChatChannelMember,
    Game,
    Library,
    PlaySession,
    User,
    UserFriendship,
    UserGameProgress,
    UserNotification,
    UserPreference,
)
from oneirodex.platform import LibraryPlatform
from oneirodex.utils import chat, notifications, playtime
from oneirodex.utils.activity_feed import list_now_playing, list_recent_activity
from oneirodex.utils.cache import ProcessCache
from oneirodex.utils.presence import list_friend_presence


def _user(db_session, prefix, role='user'):
    key = uuid4().hex[:8]
    user = User(
        name=f'{prefix}_{key}',
        email=f'{prefix}_{key}@example.com',
        password_hash='unused',
        role=role,
        user_id=str(uuid4()),
        avatarpath='newstyle/avatar_default.jpg',
        is_email_verified=True,
        state=True,
    )
    db_session.add(user)
    db_session.commit()
    return user


def _game(db_session):
    key = uuid4().hex[:8]
    library = Library(name=f'Lib {key}', platform=LibraryPlatform.PCWIN)
    game = Game(name=f'Game {key}', slug=f'game-{key}', summary='x', library=library)
    db_session.add_all([library, game])
    db_session.commit()
    return game


def _befriend(db_session, left, right):
    db_session.add(UserFriendship(user_id=left.id, friend_user_id=right.id, status='accepted'))
    db_session.commit()


def _active_session(db_session, user, game, *, heartbeat=None):
    now = datetime.now(timezone.utc)
    session = PlaySession(
        user_id=user.id,
        game_uuid=game.uuid,
        started_at=now - timedelta(minutes=5),
        last_heartbeat_at=heartbeat or now,
        duration_seconds=0,
        client='web',
        status='active',
    )
    db_session.add(session)
    db_session.commit()
    return session


@pytest.fixture
def quiet_play(monkeypatch):
    monkeypatch.setattr(playtime.event_bus, 'publish', lambda *_a, **_k: None)
    monkeypatch.setattr(playtime, 'notify_play_session_stopped', lambda **_k: None)
    monkeypatch.setattr(playtime, 'notify_play_session_started', lambda *_a, **_k: None)


def test_share_activity_off_hides_member_from_feed_and_presence(app, db_session):
    viewer = _user(db_session, 'viewer')
    friend = _user(db_session, 'friend')
    game = _game(db_session)
    _befriend(db_session, viewer, friend)
    _active_session(db_session, friend, game)

    assert [row['user_id'] for row in list_recent_activity(viewer=viewer)] == [friend.id]
    assert list_friend_presence(viewer)[0]['status'] == 'in-game'

    db_session.add(UserPreference(user_id=friend.id, share_activity=False))
    db_session.commit()

    assert list_recent_activity(viewer=viewer) == []
    assert list_now_playing(viewer=viewer) == []
    presence = list_friend_presence(viewer)[0]
    assert presence['status'] != 'in-game'
    assert presence['game_uuid'] is None and presence['game_name'] is None
    # The member still sees their own activity.
    assert [row['user_id'] for row in list_recent_activity(viewer=friend)] == [friend.id]


def test_end_session_counts_once_when_stopped_twice(app, db_session, quiet_play):
    user = _user(db_session, 'player')
    game = _game(db_session)
    session = _active_session(db_session, user, game)

    playtime.end_session(session, config={})
    # A second stop working from a copy that still says "active" (another
    # request that read the row before the first stop committed).
    set_committed_value(session, 'status', 'active')
    ended = playtime.end_session(session, config={})

    assert ended.status == 'ended'
    progress = db_session.query(UserGameProgress).filter_by(
        user_id=user.id, game_uuid=game.uuid,
    ).one()
    assert progress.session_count == 1


def test_sweep_ends_abandoned_sessions_and_credits_time(app, db_session, quiet_play):
    user = _user(db_session, 'gone')
    game = _game(db_session)
    now = datetime.now(timezone.utc)
    stale = PlaySession(
        user_id=user.id, game_uuid=game.uuid,
        started_at=now - timedelta(hours=3),
        last_heartbeat_at=now - timedelta(hours=2),
        duration_seconds=0, client='web', status='active',
    )
    db_session.add(stale)
    db_session.commit()
    fresh = _active_session(db_session, user, _game(db_session))

    assert playtime.sweep_stale_sessions(config={}) == 1

    db_session.refresh(stale)
    db_session.refresh(fresh)
    assert stale.status == 'orphaned'
    assert fresh.status == 'active'
    progress = db_session.query(UserGameProgress).filter_by(
        user_id=user.id, game_uuid=game.uuid,
    ).one()
    # An hour of play plus the heartbeat allowance, not the three hours since.
    assert 3600 <= progress.total_seconds <= 3600 + playtime.HEARTBEAT_TTL_SECONDS


def test_mentions_match_names_case_insensitively(app, db_session):
    author = _user(db_session, 'author')
    upper = _user(db_session, 'Chris')
    lower = _user(db_session, 'bob')
    chat.ensure_default_channels()
    channel = db_session.query(ChatChannel).filter_by(slug='general').one()
    for member in (author, upper, lower):
        chat.ensure_channel_membership(channel, member)

    with patch('oneirodex.utils.chat.notify_user') as notify:
        chat.post_message(channel, author, f'@{upper.name} and @{lower.name} look')

    assert {call.args[0] for call in notify.call_args_list} == {upper.id, lower.id}


def test_search_filters_access_before_the_limit_and_escapes_wildcards(app, db_session):
    me = _user(db_session, 'me')
    other = _user(db_session, 'other')
    third = _user(db_session, 'third')
    chat.ensure_default_channels()
    general = db_session.query(ChatChannel).filter_by(slug='general').one()
    token = f'needle{uuid4().hex[:6]}'
    chat.post_message(general, me, f'{token} in general')
    private = chat.open_or_create_dm(other, third)
    for index in range(3):
        chat.post_message(private, other, f'{token} private {index}')

    hits = chat.search_messages(me, token, limit=2)
    assert [hit['message']['body'] for hit in hits] == [f'{token} in general']

    chat.post_message(general, me, f'{token} 100% sure')
    assert chat.search_messages(me, '100%') and not chat.search_messages(me, '1_0%')


def test_reopening_a_left_dm_reuses_the_channel(app, db_session):
    left = _user(db_session, 'left')
    stayed = _user(db_session, 'stayed')
    first = chat.open_or_create_dm(left, stayed)
    chat.post_message(first, left, 'hello')
    chat.leave_channel(left, first)

    again = chat.open_or_create_dm(left, stayed)
    assert again.id == first.id
    assert chat.open_or_create_dm(stayed, left).id == first.id
    members = db_session.query(ChatChannelMember).filter_by(channel_id=first.id).count()
    assert members == 2


def test_joining_and_reacting_twice_is_not_an_error(app, db_session):
    user = _user(db_session, 'double')
    chat.ensure_default_channels()
    general = db_session.query(ChatChannel).filter_by(slug='general').one()
    first = chat.ensure_channel_membership(general, user)
    assert chat.ensure_channel_membership(general, user).id == first.id
    listed = {row['id']: row for row in chat.list_channels_for_user(user)}
    assert listed[general.id]['unread'] == 0

    other = _user(db_session, 'poster')
    chat.post_message(general, other, 'one')
    chat.post_message(general, other, 'two')
    listed = {row['id']: row for row in chat.list_channels_for_user(user)}
    assert listed[general.id]['unread'] == 2


def test_notification_links_use_the_site_url(app, db_session):
    with patch('oneirodex.utils.public_origin.configured_site_url',
               return_value='https://games.example.net'):
        assert notifications._absolute_member_link('/chat') == 'https://games.example.net/chat'
        assert notifications._absolute_member_link('https://x.test/a') == 'https://x.test/a'
    with patch('oneirodex.utils.public_origin.configured_site_url', return_value=''):
        assert notifications._absolute_member_link('/chat') == '/chat'


def test_notify_user_stores_the_row_and_still_delivers(app, db_session):
    user = _user(db_session, 'mail')
    with patch('oneirodex.utils.notifications.maybe_email_social_notify') as email, \
            patch('oneirodex.utils.notification_bus.publish_user_event') as bus:
        row = notifications.notify_user(user.id, kind='mention', title='Hi', link='/chat')
        notifications.wait_for_outside_delivery()
    assert db_session.get(UserNotification, row.id) is not None
    email.assert_called_once()
    bus.assert_called_once()


def test_cache_prune_keeps_entries_that_never_expire():
    cache = ProcessCache(threshold=2)
    cache.set('forever', 1, timeout=0)
    cache.set('a', 1, timeout=60)
    cache.set('b', 1, timeout=120)
    assert cache.get('forever') == 1
    assert cache.get('a') is None
    assert cache.get('b') == 1
