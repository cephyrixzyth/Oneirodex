"""A member's own arcade: named rooms on floors, what stands in them, and the files they brought."""
from oneirodex.models.household import _now
from oneirodex.models.orm import db

__all__ = ['ArcadeBadge', 'ArcadeFile', 'ArcadeLayout', 'ArcadeParty', 'ArcadeRoom', 'ArcadeScore', 'ArcadeSeat', 'ArcadeSignal']


def _owner():
    return db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True)


class ArcadeFile(db.Model):
    """A picture, a clip, a sound, subtitles or a 3D model for a cabinet or a room."""

    __tablename__ = 'arcade_files'

    id = db.Column(db.Integer, primary_key=True)
    user_id = _owner()
    kind = db.Column(db.String(8), nullable=False)  # picture | clip | sound | words | model
    title = db.Column(db.String(120), nullable=False)
    file_name = db.Column(db.String(64), nullable=False, unique=True)
    media_type = db.Column(db.String(40), nullable=False)
    size_bytes = db.Column(db.BigInteger, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class ArcadeRoom(db.Model):
    __tablename__ = 'arcade_rooms'

    id = db.Column(db.Integer, primary_key=True)
    user_id = _owner()
    name = db.Column(db.String(40), nullable=False)
    #: hall: cabinets on 24 spots. den: a living room, where everything lies where somebody put it.
    kind = db.Column(db.String(8), nullable=False, default='hall')
    #: 0 is the ground floor. Rooms of a floor stand in a row, by position.
    floor = db.Column(db.Integer, nullable=False, default=0)
    position = db.Column(db.Integer, nullable=False, default=0)
    look = db.Column(db.String(20), nullable=False, default='neon')
    #: Lamps that flicker now and then.
    flicker = db.Column(db.Boolean, nullable=False, default=False)
    #: Which new games get a cabinet here by themselves: '', all, arcade or console.
    fill = db.Column(db.String(8), nullable=False, default='')
    music_id = db.Column(db.Integer, db.ForeignKey('arcade_files.id', ondelete='SET NULL'), nullable=True)
    #: [{spot, games: [{uuid, core}], number, shape, ...}]; what is left out is chosen by the game.
    cabinets = db.Column(db.JSON, nullable=False, default=list)
    #: [{id, kind, at: [x, y, z], turn: [x, y, z, w], ...}] in a den, on the floor of the room.
    things = db.Column(db.JSON, nullable=False, default=list)
    #: Own pictures instead of the look's: {wall, floor, ceiling: file id}.
    paper = db.Column(db.JSON, nullable=False, default=dict)
    #: [{when, do, ...}]: what the room does by itself, see utils/arcade_rules.py.
    rules = db.Column(db.JSON, nullable=False, default=list)
    #: Games taken out of a room that fills itself, so they stay out.
    left_out = db.Column(db.JSON, nullable=False, default=list)
    #: Goes up with every change, so two devices do not undo each other's work.
    revision = db.Column(db.Integer, nullable=False, default=1)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)


class ArcadeLayout(db.Model):
    """A copy of a whole room or of one cabinet, kept to come back to or for others to copy."""

    __tablename__ = 'arcade_layouts'

    id = db.Column(db.Integer, primary_key=True)
    user_id = _owner()
    name = db.Column(db.String(40), nullable=False)
    #: What a room is made of: kind, look, cabinets, things, paper... Of a cabinet: {kind: cabinet, cabinet}.
    body = db.Column(db.JSON, nullable=False)
    #: A small picture of it, as a data address.
    picture = db.Column(db.Text, nullable=False, default='')
    #: Every member of this server may take a copy.
    shared = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class ArcadeScore(db.Model):
    """A member's best round of a game that belongs to the arcade itself."""

    __tablename__ = 'arcade_scores'

    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    game = db.Column(db.String(16), primary_key=True)
    best = db.Column(db.Integer, nullable=False)
    plays = db.Column(db.Integer, nullable=False)
    best_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class ArcadeBadge(db.Model):
    """Something a member managed to do in the arcade, once."""

    __tablename__ = 'arcade_badges'

    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    badge = db.Column(db.String(20), primary_key=True)
    earned_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class ArcadeParty(db.Model):
    """Friends together in one member's arcade, right now. Gone when the host goes."""

    __tablename__ = 'arcade_parties'

    id = db.Column(db.Integer, primary_key=True)
    host_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, unique=True)
    #: Every friend of the host may come in; otherwise only who was invited.
    open_to_friends = db.Column(db.Boolean, nullable=False, default=False)
    #: Nobody new comes in.
    locked = db.Column(db.Boolean, nullable=False, default=False)
    #: Guests may move the things in a living room, and it stays that way.
    guests_move = db.Column(db.Boolean, nullable=False, default=False)
    #: User ids: asked to come, sent away, and silenced for everybody.
    invited = db.Column(db.JSON, nullable=False, default=list)
    barred = db.Column(db.JSON, nullable=False, default=list)
    silenced = db.Column(db.JSON, nullable=False, default=list)
    #: Which arcade everybody walks in: {source: mine | all | arcade | console, words}.
    place = db.Column(db.JSON, nullable=False, default=dict)
    #: Goes up when the host wants every connection made anew.
    turn = db.Column(db.Integer, nullable=False, default=1)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class ArcadeSeat(db.Model):
    """One device in a party. A member can be there twice, with a headset and a screen."""

    __tablename__ = 'arcade_seats'

    id = db.Column(db.Integer, primary_key=True)
    party_id = db.Column(db.Integer, db.ForeignKey('arcade_parties.id', ondelete='CASCADE'), nullable=False, index=True)
    user_id = _owner()
    #: {color, hat, headset}
    look = db.Column(db.JSON, nullable=False, default=dict)
    #: The library game this device runs, so the others only get a picture they may see.
    playing = db.Column(db.String(36), nullable=True)
    seen_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class ArcadeSignal(db.Model):
    """A note two browsers need to find each other. Read once, then gone."""

    __tablename__ = 'arcade_signals'

    id = db.Column(db.Integer, primary_key=True)
    from_seat = db.Column(db.Integer, db.ForeignKey('arcade_seats.id', ondelete='CASCADE'), nullable=False, index=True)
    to_seat = db.Column(db.Integer, db.ForeignKey('arcade_seats.id', ondelete='CASCADE'), nullable=False, index=True)
    body = db.Column(db.JSON, nullable=False)
