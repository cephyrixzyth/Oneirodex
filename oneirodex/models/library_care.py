"""Looking after the library: details history, games that may leave, and rules that act on their own."""
from oneirodex.models.household import _game, _member, _now
from oneirodex.models.orm import db

__all__ = ['GameFieldChange', 'CleanupRule', 'LeavingGame', 'KeepVote', 'AutomationRule', 'AutomationRun']


class GameFieldChange(db.Model):
    """One change to a game's details: what it said before, what it says now, and who or what did it."""

    __tablename__ = 'game_field_changes'

    id = db.Column(db.Integer, primary_key=True)
    game_uuid = _game(nullable=False, index=True)
    field = db.Column(db.String(32), nullable=False)
    old = db.Column(db.JSON, nullable=True)
    new = db.Column(db.JSON, nullable=True)
    source = db.Column(db.String(40), nullable=False)
    user_id = _member('SET NULL', nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now, index=True)


class CleanupRule(db.Model):
    """Which games may leave the library. A rule only suggests; an admin deletes."""

    __tablename__ = 'cleanup_rules'

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(80), nullable=False)
    #: A filter as the catalog's filter builder makes it, or None for every game.
    tree = db.Column(db.JSON, nullable=True)
    unplayed_months = db.Column(db.Integer, nullable=False)
    min_size_gb = db.Column(db.Integer, nullable=True)
    grace_days = db.Column(db.Integer, nullable=False)
    enabled = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
    checked_at = db.Column(db.DateTime(timezone=True), nullable=True)


class LeavingGame(db.Model):
    __tablename__ = 'leaving_games'

    game_uuid = _game(primary_key=True)
    rule_id = db.Column(db.Integer, db.ForeignKey('cleanup_rules.id', ondelete='CASCADE'), nullable=False, index=True)
    added_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
    leaves_at = db.Column(db.DateTime(timezone=True), nullable=False)
    #: The admins have heard that its time is up.
    told = db.Column(db.Boolean, nullable=False, default=False)


class KeepVote(db.Model):
    """Somebody wants this game to stay. It counts for a while, then the game may be suggested again."""

    __tablename__ = 'keep_votes'

    game_uuid = _game(primary_key=True)
    user_id = _member(primary_key=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class AutomationRule(db.Model):
    """When this happens to a game that matches, do that."""

    __tablename__ = 'automation_rules'

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(80), nullable=False)
    trigger = db.Column(db.String(24), nullable=False)
    tree = db.Column(db.JSON, nullable=True)
    action = db.Column(db.String(24), nullable=False)
    options = db.Column(db.JSON, nullable=False, default=dict)
    enabled = db.Column(db.Boolean, nullable=False, default=True)
    #: Only what happens after this counts, so a new rule does not run through the whole library.
    since = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
    problem = db.Column(db.String(200), nullable=True)


class AutomationRun(db.Model):
    __tablename__ = 'automation_runs'

    rule_id = db.Column(db.Integer, db.ForeignKey('automation_rules.id', ondelete='CASCADE'), primary_key=True)
    game_uuid = _game(primary_key=True)
    ran_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
