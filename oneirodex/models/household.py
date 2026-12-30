"""Playing together at home: play-time limits, game nights, picking a game and phone alerts."""
from datetime import datetime, timezone

from sqlalchemy import Date

from oneirodex.models.orm import db

__all__ = ['PlayLimit', 'PlayTimeRequest', 'GameNight', 'GameNightGuest', 'GameNightGame', 'GameNightVote',
           'TogetherRound', 'TogetherSwipe', 'GamePlayerCount', 'PushSubscription',
           'VoiceSeat', 'VoiceSignal']


def _now():
    return datetime.now(timezone.utc)


def _member(ondelete='CASCADE', **kwargs):
    return db.Column(db.Integer, db.ForeignKey('users.id', ondelete=ondelete), **kwargs)


def _game(**kwargs):
    return db.Column(db.String(36), db.ForeignKey('games.uuid', ondelete='CASCADE'), **kwargs)


class PlayLimit(db.Model):
    """How long a child may play each day, and when it is bedtime. Times are in ``timezone``."""

    __tablename__ = 'play_limits'

    user_id = _member(primary_key=True)
    weekday_minutes = db.Column(db.Integer, nullable=True)  # None: no daily limit
    weekend_minutes = db.Column(db.Integer, nullable=True)
    bedtime_start = db.Column(db.String(5), nullable=True)  # "21:00"
    bedtime_end = db.Column(db.String(5), nullable=True)
    timezone = db.Column(db.String(64), nullable=False, default='UTC')
    #: Monday of the last week a summary went out for.
    summary_week = db.Column(Date, nullable=True)


class PlayTimeRequest(db.Model):
    """A child asking for more time, and what was decided. A parent's gift has no request before it."""

    __tablename__ = 'play_time_requests'

    id = db.Column(db.Integer, primary_key=True)
    user_id = _member(nullable=False, index=True)
    minutes = db.Column(db.Integer, nullable=False)
    note = db.Column(db.String(200), nullable=True)
    status = db.Column(db.String(16), nullable=False, default='pending')  # pending | granted | refused
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
    decided_at = db.Column(db.DateTime(timezone=True), nullable=True)
    decided_by = _member('SET NULL', nullable=True)


class GameNight(db.Model):
    __tablename__ = 'game_nights'

    id = db.Column(db.Integer, primary_key=True)
    host_id = _member('SET NULL', nullable=True, index=True)
    title = db.Column(db.String(120), nullable=False)
    starts_at = db.Column(db.DateTime(timezone=True), nullable=False, index=True)
    timezone = db.Column(db.String(64), nullable=False, default='UTC')
    location = db.Column(db.String(120), nullable=True)
    notes = db.Column(db.String(1000), nullable=True)
    cancelled = db.Column(db.Boolean, nullable=False, default=False)
    chosen_game_uuid = db.Column(db.String(36), db.ForeignKey('games.uuid', ondelete='SET NULL'), nullable=True)
    remind_minutes = db.Column(db.Integer, nullable=False, default=60)  # 0: no reminder
    reminded_at = db.Column(db.DateTime(timezone=True), nullable=True)
    #: Goes up with every change, so calendar apps take the new time.
    revision = db.Column(db.Integer, nullable=False, default=0)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class GameNightGuest(db.Model):
    __tablename__ = 'game_night_guests'

    night_id = db.Column(db.Integer, db.ForeignKey('game_nights.id', ondelete='CASCADE'), primary_key=True)
    user_id = _member(primary_key=True, index=True)
    answer = db.Column(db.String(8), nullable=True)  # yes | maybe | no; None: not answered yet


class GameNightGame(db.Model):
    __tablename__ = 'game_night_games'

    night_id = db.Column(db.Integer, db.ForeignKey('game_nights.id', ondelete='CASCADE'), primary_key=True)
    game_uuid = _game(primary_key=True)
    proposed_by = _member('SET NULL', nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class GameNightVote(db.Model):
    __tablename__ = 'game_night_votes'

    night_id = db.Column(db.Integer, db.ForeignKey('game_nights.id', ondelete='CASCADE'), primary_key=True)
    game_uuid = _game(primary_key=True)
    user_id = _member(primary_key=True)


class TogetherRound(db.Model):
    """One go at "what can we play together?": who is playing and the games they swipe through."""

    __tablename__ = 'together_rounds'

    id = db.Column(db.Integer, primary_key=True)
    started_by = _member(nullable=False, index=True)
    member_ids = db.Column(db.JSON, nullable=False)
    #: [{'uuid': ..., 'why': ...}] in the order they are shown.
    games = db.Column(db.JSON, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class TogetherSwipe(db.Model):
    __tablename__ = 'together_swipes'

    round_id = db.Column(db.Integer, db.ForeignKey('together_rounds.id', ondelete='CASCADE'), primary_key=True)
    user_id = _member(primary_key=True)
    game_uuid = _game(primary_key=True)
    liked = db.Column(db.Boolean, nullable=False)


class GamePlayerCount(db.Model):
    """How many can play, as IGDB lists it for a game. Null counts mean IGDB does not say."""

    __tablename__ = 'game_player_counts'

    igdb_id = db.Column(db.Integer, primary_key=True, autoincrement=False)
    offline_max = db.Column(db.Integer, nullable=True)
    online_max = db.Column(db.Integer, nullable=True)
    checked_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class PushSubscription(db.Model):
    """A browser that asked for alerts. The keys encrypt messages so only that browser can read them."""

    __tablename__ = 'push_subscriptions'

    id = db.Column(db.Integer, primary_key=True)
    user_id = _member(nullable=False, index=True)
    endpoint_hash = db.Column(db.String(64), nullable=False, unique=True)
    endpoint = db.Column(db.String(1000), nullable=False)
    p256dh = db.Column(db.String(120), nullable=False)
    auth = db.Column(db.String(40), nullable=False)
    device = db.Column(db.String(80), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
    last_ok_at = db.Column(db.DateTime(timezone=True), nullable=True)


class VoiceSeat(db.Model):
    """One member's device in a voice room, right now."""

    __tablename__ = 'voice_seats'

    id = db.Column(db.Integer, primary_key=True)
    #: ``household:lobby``, ``household:party:<game>`` or ``voice:<channel>``.
    room = db.Column(db.String(96), nullable=False, index=True)
    user_id = _member(nullable=False, index=True)
    #: Came to listen only: no voice and no screen.
    listening = db.Column(db.Boolean, nullable=False, default=False)
    muted = db.Column(db.Boolean, nullable=False, default=True)
    sharing = db.Column(db.Boolean, nullable=False, default=False)
    seen_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


def _voice_seat():
    return db.Column(db.Integer, db.ForeignKey('voice_seats.id', ondelete='CASCADE'), nullable=False, index=True)


class VoiceSignal(db.Model):
    """A note two browsers need to find each other. Read once, then gone."""

    __tablename__ = 'voice_signals'

    id = db.Column(db.Integer, primary_key=True)
    from_seat = _voice_seat()
    to_seat = _voice_seat()
    body = db.Column(db.JSON, nullable=False)
