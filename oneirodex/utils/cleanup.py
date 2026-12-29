"""Games nobody plays may leave the library, after everyone had time to object.

A rule lists games; members see them under "Leaving soon" and can keep any of
them. When the time is up the admins are told. Nothing here deletes a game:
an admin does that, game by game, with the ordinary delete.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, delete, exists, func, or_, select

from oneirodex.models import (
    CleanupRule, DownloadRequest, Game, KeepVote, LeavingGame, User, UserGameProgress, user_favorites,
    user_game_status,
)
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.filter_tree import compile_filter_tree, parse_household_tree

GB = 1024 ** 3
CHECK_EVERY = timedelta(hours=20)
#: How long one person's "keep" counts.
KEEP_FOR = timedelta(days=180)
#: Games one rule lists at a time, largest first.
AT_ONCE = 25


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _whole(value, name, low, high) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
        raise ValueError(f'{name} must be a whole number from {low} to {high}')
    return value


def rule_name(body: dict) -> str:
    name = str(body.get('name') or '').strip()
    if not name or len(name) > 80:
        raise ValueError('Give the rule a name of up to 80 letters')
    return name


def _candidates(rule: CleanupRule, now: datetime, *columns):
    # These tables keep UTC without saying so.
    since = (now - timedelta(days=round(rule.unplayed_months * 30.44))).replace(tzinfo=None)
    query = select(*(columns or (Game,))).where(
        Game.item_kind == 'game',
        Game.date_created < since,
        ~exists().where(UserGameProgress.game_uuid == Game.uuid, UserGameProgress.last_played_at >= since),
        ~exists().where(DownloadRequest.game_uuid == Game.uuid, DownloadRequest.request_time >= since),
        ~exists().where(user_favorites.c.game_uuid == Game.uuid),
        ~exists().where(user_game_status.c.game_uuid == Game.uuid, or_(
            user_game_status.c.status == 'unfinished', user_game_status.c.updated_at >= since)),
        ~exists().where(KeepVote.game_uuid == Game.uuid, KeepVote.created_at >= now - KEEP_FOR),
    )
    if rule.min_size_gb:
        query = query.where(Game.size >= rule.min_size_gb * GB)
    if rule.tree:
        query = query.where(compile_filter_tree(rule.tree, now=now))
    return query


def check_rule(rule: CleanupRule, now: datetime | None = None) -> int:
    """List what the rule finds, and take off what no longer fits. Returns how many are new."""
    now = now or _utc_now()
    listed = {row.game_uuid: row for row in db.session.execute(
        select(LeavingGame).where(LeavingGame.rule_id == rule.id)).scalars()}
    if listed:
        fitting = set(db.session.execute(
            _candidates(rule, now, Game.uuid).where(Game.uuid.in_(listed))).scalars())
        for uuid in set(listed) - fitting:
            db.session.delete(listed.pop(uuid))
    new = db.session.execute(
        _candidates(rule, now, Game.uuid)
        .where(~exists().where(LeavingGame.game_uuid == Game.uuid))
        .order_by(Game.size.desc(), Game.id).limit(max(0, AT_ONCE - len(listed)))).scalars().all()
    for uuid in new:
        db.session.add(LeavingGame(game_uuid=uuid, rule_id=rule.id, added_at=now,
                                   leaves_at=now + timedelta(days=rule.grace_days)))
    rule.checked_at = now
    db.session.commit()
    return len(new)


def _tell_members(uuids) -> None:
    from oneirodex.utils.library_acl import user_can_access_game
    from oneirodex.utils.notifications import notify_user

    games = db.session.execute(select(Game).where(Game.uuid.in_(uuids))).scalars().all()
    for member in db.session.execute(select(User).where(User.state.is_not(False))).scalars().all():
        count = sum(user_can_access_game(member, game) for game in games)
        if count:
            notify_user(member.id, kind='library', link='/library-care',
                        title='A game may leave the library' if count == 1 else f'{count} games may leave the library',
                        body='Nobody has played them for a long time. Keep the ones you want.')


def run_due(now: datetime | None = None) -> None:
    """The background check: once a day per rule, then one notice to everyone and one to the admins."""
    from oneirodex.utils.notifications import notify_admins

    now = now or _utc_now()
    rules = db.session.execute(select(CleanupRule).where(CleanupRule.enabled, or_(
        CleanupRule.checked_at.is_(None), CleanupRule.checked_at < now - CHECK_EVERY))).scalars().all()
    if sum(check_rule(rule, now) for rule in rules):
        _tell_members(db.session.execute(
            select(LeavingGame.game_uuid).where(LeavingGame.added_at == now)).scalars().all())
    due = db.session.execute(
        select(LeavingGame).where(LeavingGame.leaves_at <= now, LeavingGame.told.is_(False))).scalars().all()
    if due:
        for row in due:
            row.told = True
        db.session.commit()
        notify_admins(kind='library', link='/library-care',
                      title='A game can be deleted now' if len(due) == 1 else f'{len(due)} games can be deleted now',
                      body='Nobody asked to keep them. Nothing is deleted until you do it.')


# -- the page -----------------------------------------------------------------

def leaving(user) -> dict:
    from oneirodex.utils.library_acl import apply_game_access_filters

    now = _utc_now()
    played = select(func.max(UserGameProgress.last_played_at)).where(
        UserGameProgress.game_uuid == Game.uuid).scalar_subquery()
    rows = db.session.execute(apply_game_access_filters(
        select(Game, LeavingGame, played).join(LeavingGame, LeavingGame.game_uuid == Game.uuid)
        .order_by(LeavingGame.leaves_at, Game.name), user)).all()
    kept = db.session.execute(apply_game_access_filters(
        select(Game.uuid, Game.name, KeepVote.created_at).join(KeepVote, and_(
            KeepVote.game_uuid == Game.uuid, KeepVote.user_id == user.id))
        .where(KeepVote.created_at >= now - KEEP_FOR).order_by(Game.name), user)).all()
    return {
        'games': [{
            'uuid': game.uuid, 'name': game.name, 'size': game.size or 0,
            'leaves_at': row.leaves_at.isoformat(), 'ready': row.leaves_at <= now,
            'last_played_at': last.replace(tzinfo=timezone.utc).isoformat() if last else None,
        } for game, row, last in rows],
        'kept': [{'uuid': uuid, 'name': name, 'until': (at + KEEP_FOR).isoformat()} for uuid, name, at in kept],
    }


def keep(user, game) -> None:
    db.session.merge(KeepVote(game_uuid=game.uuid, user_id=user.id, created_at=_utc_now()))
    db.session.execute(delete(LeavingGame).where(LeavingGame.game_uuid == game.uuid))
    db.session.commit()


def unkeep(user, game) -> None:
    db.session.execute(delete(KeepVote).where(KeepVote.game_uuid == game.uuid, KeepVote.user_id == user.id))
    db.session.commit()


def _view(rule: CleanupRule) -> dict:
    return {'id': rule.id, 'name': rule.name, 'tree': rule.tree, 'unplayed_months': rule.unplayed_months,
            'min_size_gb': rule.min_size_gb, 'grace_days': rule.grace_days, 'enabled': rule.enabled,
            'checked_at': rule.checked_at.isoformat() if rule.checked_at else None}


def rules() -> list[dict]:
    return [_view(rule) for rule in db.session.execute(select(CleanupRule).order_by(CleanupRule.id)).scalars()]


def _fill(rule: CleanupRule, body: dict) -> CleanupRule:
    rule.name = rule_name(body)
    rule.tree = parse_household_tree(body['tree']) if body.get('tree') else None
    rule.unplayed_months = _whole(body.get('unplayed_months'), 'Months without play', 1, 120)
    size = body.get('min_size_gb')
    rule.min_size_gb = None if size is None else _whole(size, 'The smallest size', 1, 10000)
    rule.grace_days = _whole(body.get('grace_days'), 'Days to object', 7, 180)
    rule.enabled = body.get('enabled') is not False
    return rule


def preview(body: dict) -> dict:
    """What a rule would list, before it is saved."""
    rule = _fill(CleanupRule(), body)
    count, size = db.session.execute(
        _candidates(rule, _utc_now(), func.count(Game.id), func.coalesce(func.sum(Game.size), 0))).one()
    return {'count': count, 'size': int(size)}


def _rule(rule_id) -> CleanupRule:
    rule = db.session.get(CleanupRule, int(rule_id))
    if rule is None:
        raise LookupError('That rule is gone')
    return rule


def save_rule(body: dict, rule_id=None) -> dict:
    rule = _fill(_rule(rule_id) if rule_id else CleanupRule(), body)
    if rule_id:
        # What it listed under its old terms may no longer fit, and gets the new time to object.
        db.session.execute(delete(LeavingGame).where(LeavingGame.rule_id == rule.id))
    rule.checked_at = None
    db.session.add(rule)
    db.session.commit()
    return _view(rule)


def delete_rule(rule_id) -> None:
    db.session.delete(_rule(rule_id))
    db.session.commit()
