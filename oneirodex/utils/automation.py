"""When this happens to a game that fits, do that: rules an admin writes once.

Every few minutes each rule is asked for games it has not dealt with yet, so
nothing is lost while the server is off and a game is handled once per rule.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, exists, func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from oneirodex.models import (
    AutomationRule, AutomationRun, Game, GameCollection, GameCollectionItem, GameUpdate, User, user_game_status,
)
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.cleanup import rule_name
from oneirodex.utils.filter_tree import compile_filter_tree, parse_household_tree

TRIGGERS = {
    'added': 'A game is added',
    'update': 'An update for a game is found',
    'finished': 'Somebody finishes a game',
}
ACTIONS = {
    'collect': 'Put it in a collection',
    'uncollect': 'Take it out of a collection',
    'tell_everyone': 'Tell everyone who can see it',
    'tell_admins': 'Tell the admins',
}
_NEEDS_COLLECTION = ('collect', 'uncollect')
_NEWS = {'added': 'New in the library', 'update': 'Update found', 'finished': 'Finished'}
#: A new game gets this long to receive its details, which the filter looks at.
SETTLE = timedelta(minutes=5)
#: A game that only starts to fit much later is left alone.
WINDOW = timedelta(days=30)
PER_PASS = 100
NAMED = 3


def _naive(value: datetime) -> datetime:
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def _happened(trigger: str, since: datetime, now: datetime):
    start = _naive(max(since, now - WINDOW))
    if trigger == 'added':
        return Game.date_created.between(start, _naive(now - SETTLE))
    if trigger == 'update':
        return exists().where(GameUpdate.game_uuid == Game.uuid, GameUpdate.created_at >= start)
    return exists().where(user_game_status.c.game_uuid == Game.uuid, user_game_status.c.updated_at >= start,
                          user_game_status.c.status.in_(('beaten', 'completed')))


def _tell(rule: AutomationRule, games) -> None:
    from oneirodex.utils.library_acl import user_can_access_game
    from oneirodex.utils.notifications import notify_user

    query = select(User).where(User.state.is_not(False))
    if rule.action == 'tell_admins':
        query = query.where(User.role == 'admin')
    for member in db.session.execute(query).scalars().all():
        seen = [game for game in games if user_can_access_game(member, game)]
        if not seen:
            continue
        names = ', '.join(game.name for game in seen[:NAMED])
        more = f' and {len(seen) - NAMED} more' if len(seen) > NAMED else ''
        notify_user(member.id, kind='library', title=f'{_NEWS[rule.trigger]}: {names}{more}'[:200], body=rule.name,
                    link=f'/game_details/{seen[0].uuid}' if len(seen) == 1 else '/library')


def _act(rule: AutomationRule, games) -> None:
    if rule.action not in _NEEDS_COLLECTION:
        return _tell(rule, games)
    collection = db.session.get(GameCollection, rule.options.get('collection_id') or 0)
    if collection is None:
        raise LookupError('Its collection is gone')
    uuids = [game.uuid for game in games]
    if rule.action == 'uncollect':
        db.session.execute(delete(GameCollectionItem).where(
            GameCollectionItem.collection_id == collection.id, GameCollectionItem.game_uuid.in_(uuids)))
        return None
    last = db.session.execute(select(func.coalesce(func.max(GameCollectionItem.position), -1)).where(
        GameCollectionItem.collection_id == collection.id)).scalar_one()
    db.session.execute(pg_insert(GameCollectionItem).values([
        {'collection_id': collection.id, 'game_uuid': uuid, 'position': last + place}
        for place, uuid in enumerate(uuids, 1)]).on_conflict_do_nothing())
    return None


def run_rule(rule: AutomationRule, now: datetime | None = None) -> int:
    now = now or datetime.now(timezone.utc)
    query = select(Game).where(
        _happened(rule.trigger, rule.since, now),
        ~exists().where(AutomationRun.rule_id == rule.id, AutomationRun.game_uuid == Game.uuid))
    if rule.tree:
        query = query.where(compile_filter_tree(rule.tree, now=now))
    games = db.session.execute(query.order_by(Game.id).limit(PER_PASS)).scalars().all()
    if games:
        # Written down first: a notice sent twice is worse than one missed.
        db.session.add_all(AutomationRun(rule_id=rule.id, game_uuid=game.uuid, ran_at=now) for game in games)
        _act(rule, games)
    rule.problem = None
    db.session.commit()
    return len(games)


def run_due(now: datetime | None = None) -> None:
    ids = db.session.execute(select(AutomationRule.id).where(AutomationRule.enabled)).scalars().all()
    for rule_id in ids:
        try:
            run_rule(db.session.get(AutomationRule, rule_id), now)
        except (LookupError, ValueError) as exc:
            db.session.rollback()
            db.session.get(AutomationRule, rule_id).problem = str(exc)[:200]
            db.session.commit()


def _view(rule: AutomationRule, done: int = 0) -> dict:
    return {'id': rule.id, 'name': rule.name, 'trigger': rule.trigger, 'tree': rule.tree, 'action': rule.action,
            'collection_id': rule.options.get('collection_id'), 'enabled': rule.enabled,
            'problem': rule.problem, 'done': done}


def overview() -> dict:
    done = dict(map(tuple, db.session.execute(
        select(AutomationRun.rule_id, func.count()).group_by(AutomationRun.rule_id))))
    collections = db.session.execute(
        select(GameCollection.id, GameCollection.name).where(GameCollection.is_public)
        .order_by(func.lower(GameCollection.name))).all()
    return {
        'rules': [_view(rule, done.get(rule.id, 0)) for rule in db.session.execute(
            select(AutomationRule).order_by(AutomationRule.id)).scalars()],
        'triggers': [{'id': key, 'label': label} for key, label in TRIGGERS.items()],
        'actions': [{'id': key, 'label': label, 'collection': key in _NEEDS_COLLECTION}
                    for key, label in ACTIONS.items()],
        'collections': [{'id': row.id, 'name': row.name} for row in collections],
    }


def _rule(rule_id) -> AutomationRule:
    rule = db.session.get(AutomationRule, int(rule_id))
    if rule is None:
        raise LookupError('That rule is gone')
    return rule


def save_rule(body: dict, rule_id=None) -> dict:
    rule = _rule(rule_id) if rule_id else AutomationRule()
    trigger, action = body.get('trigger'), body.get('action')
    if trigger not in TRIGGERS or action not in ACTIONS:
        raise ValueError('Choose what starts the rule and what it does')
    options = {}
    if action in _NEEDS_COLLECTION:
        collection = db.session.get(GameCollection, body.get('collection_id') or 0)
        if collection is None or not collection.is_public:
            raise ValueError('Choose a collection everyone can see')
        options = {'collection_id': collection.id}
    enabled = body.get('enabled') is not False
    if rule_id and (rule.trigger != trigger or (enabled and not rule.enabled)):
        # What happened under the old terms, or while it was off, is over.
        rule.since = datetime.now(timezone.utc)
    rule.name, rule.trigger, rule.action, rule.options = rule_name(body), trigger, action, options
    rule.tree = parse_household_tree(body['tree']) if body.get('tree') else None
    rule.enabled, rule.problem = enabled, None
    db.session.add(rule)
    db.session.commit()
    return _view(rule)


def delete_rule(rule_id) -> None:
    db.session.delete(_rule(rule_id))
    db.session.commit()
