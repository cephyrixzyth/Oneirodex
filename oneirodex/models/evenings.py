"""Tournaments, scores and runs, play-alongs, Up next, private games, guest mode and subscription lists."""
from sqlalchemy import Date

from oneirodex.models.household import _game, _member, _now
from oneirodex.models.orm import db

__all__ = ['Tournament', 'GameScore', 'ChallengeRun', 'PlayAlong', 'PlayAlongMember', 'PlayAlongComment',
           'PrivateGame', 'UpNextGame', 'GuestLock', 'SubscriptionGame',
           'PlayRoom', 'PlayRoomGuest']


class Tournament(db.Model):
    """Only who plays and what was reported is stored; the bracket is worked out from it."""

    __tablename__ = 'tournaments'

    id = db.Column(db.Integer, primary_key=True)
    host_id = _member('SET NULL', nullable=True, index=True)
    title = db.Column(db.String(120), nullable=False)
    kind = db.Column(db.String(16), nullable=False)  # knockout | double | league
    #: A knockout's match for third place, or a league where everybody meets twice.
    extra = db.Column(db.Boolean, nullable=False, default=False)
    game_uuid = db.Column(db.String(36), db.ForeignKey('games.uuid', ondelete='SET NULL'), nullable=True)
    #: ``[{'name': ..., 'user_id': int | None}]`` in seeding order.
    entrants = db.Column(db.JSON, nullable=False, default=list)
    #: ``{match id: {'sides': [a, b], 'score': [x, y], 'winner': index | None}}``
    results = db.Column(db.JSON, nullable=False, default=dict)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
    finished_at = db.Column(db.DateTime(timezone=True), nullable=True)


class GameScore(db.Model):
    """One result on a game's score board: points, or a time in milliseconds."""

    __tablename__ = 'game_scores'

    id = db.Column(db.Integer, primary_key=True)
    user_id = _member(nullable=False, index=True)
    game_uuid = _game(nullable=False, index=True)
    kind = db.Column(db.String(8), nullable=False)  # score | time | low
    #: Which board: "Any%", "Hard", a level. Empty is the main one.
    board = db.Column(db.String(60), nullable=False, default='')
    value = db.Column(db.BigInteger, nullable=False)
    #: ``[{'name': ..., 'ms': time since the start}]`` for a timed run.
    splits = db.Column(db.JSON, nullable=True)
    note = db.Column(db.String(200), nullable=True)
    achieved_on = db.Column(Date, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class ChallengeRun(db.Model):
    """A playthrough with rules of its own, and what happened to everybody in it."""

    __tablename__ = 'challenge_runs'

    id = db.Column(db.Integer, primary_key=True)
    user_id = _member(nullable=False, index=True)
    game_uuid = _game(nullable=False, index=True)
    title = db.Column(db.String(120), nullable=False)
    rules = db.Column(db.JSON, nullable=False, default=list)
    #: ``[{'name': ..., 'place': ..., 'state': 'in' | 'kept' | 'lost'}]``
    members = db.Column(db.JSON, nullable=False, default=list)
    deaths = db.Column(db.Integer, nullable=False, default=0)
    state = db.Column(db.String(8), nullable=False, default='running')  # running | won | lost
    shared = db.Column(db.Boolean, nullable=False, default=False)
    started_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
    ended_at = db.Column(db.DateTime(timezone=True), nullable=True)


class PlayAlong(db.Model):
    """Several people playing one game, talking about it without spoiling it."""

    __tablename__ = 'play_alongs'

    id = db.Column(db.Integer, primary_key=True)
    host_id = _member('SET NULL', nullable=True, index=True)
    game_uuid = _game(nullable=False, index=True)
    title = db.Column(db.String(120), nullable=False)
    #: The names of the parts, in order. How far somebody is counts finished parts.
    parts = db.Column(db.JSON, nullable=False, default=list)
    ends_on = db.Column(Date, nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class PlayAlongMember(db.Model):
    __tablename__ = 'play_along_members'

    along_id = db.Column(db.Integer, db.ForeignKey('play_alongs.id', ondelete='CASCADE'), primary_key=True)
    user_id = _member(primary_key=True)
    reached = db.Column(db.Integer, nullable=False, default=0)


class PlayAlongComment(db.Model):
    __tablename__ = 'play_along_comments'

    id = db.Column(db.Integer, primary_key=True)
    along_id = db.Column(db.Integer, db.ForeignKey('play_alongs.id', ondelete='CASCADE'), nullable=False, index=True)
    user_id = _member(nullable=False, index=True)
    #: Shown to people who have finished this many parts.
    part = db.Column(db.Integer, nullable=False, default=0)
    text = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class PrivateGame(db.Model):
    """A game this member plays without telling anybody."""

    __tablename__ = 'private_games'

    user_id = _member(primary_key=True)
    game_uuid = _game(primary_key=True)


class UpNextGame(db.Model):
    __tablename__ = 'up_next_games'

    user_id = _member(primary_key=True)
    game_uuid = _game(primary_key=True)
    position = db.Column(db.Integer, nullable=False)


class GuestLock(db.Model):
    """A browser handed to a guest. Its session cookie names the row; the PIN never leaves the server."""

    __tablename__ = 'guest_locks'

    id = db.Column(db.String(32), primary_key=True)
    user_id = _member(nullable=False, index=True)
    pin_hash = db.Column(db.String(255), nullable=False)
    tries = db.Column(db.Integer, nullable=False, default=0)
    wait_until = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class SubscriptionGame(db.Model):
    """One title in a subscription's public list, as it was last read."""

    __tablename__ = 'subscription_games'

    service = db.Column(db.String(24), primary_key=True)
    product_id = db.Column(db.String(32), primary_key=True)
    title = db.Column(db.String(255), nullable=False)
    title_key = db.Column(db.String(255), nullable=False, index=True)
    read_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class PlayRoom(db.Model):
    """A browser game its player opened to friends with a link. It ends when that player's tab stops asking."""

    __tablename__ = 'play_rooms'

    id = db.Column(db.Integer, primary_key=True)
    token_hash = db.Column(db.String(64), nullable=False, unique=True)
    user_id = _member(nullable=False, index=True)
    game_uuid = _game(nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
    seen_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class PlayRoomGuest(db.Model):
    """One friend finding the way to the host's browser. After that the two browsers talk to each other."""

    __tablename__ = 'play_room_guests'

    id = db.Column(db.Integer, primary_key=True)
    room_id = db.Column(db.Integer, db.ForeignKey('play_rooms.id', ondelete='CASCADE'), nullable=False, index=True)
    key_hash = db.Column(db.String(64), nullable=False)
    name = db.Column(db.String(40), nullable=False)
    offer = db.Column(db.Text, nullable=False)
    answer = db.Column(db.Text, nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
