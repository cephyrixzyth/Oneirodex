"""Playthroughs with rules of their own: no deaths, one weapon, a team that is lost for good."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import or_, select

from oneirodex.models import ChallengeRun
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import household
from oneirodex.utils.private_games import not_private

STATES = ('running', 'won', 'lost')
MEMBER_STATES = ('in', 'kept', 'lost')
MAX_RUNS = 50
MAX_RULES = 20
MAX_MEMBERS = 100


def _line(value, limit: int) -> str:
    return ' '.join(str(value or '').split())[:limit]


def _apply(run: ChallengeRun, fields: dict) -> None:
    if 'title' in fields:
        run.title = _line(fields['title'], 120)
        if not run.title:
            raise ValueError('Give the run a name')
    if 'rules' in fields:
        rules = fields['rules']
        if not isinstance(rules, list) or len(rules) > MAX_RULES:
            raise ValueError(f'A run has at most {MAX_RULES} rules')
        run.rules = [line for line in (_line(rule, 200) for rule in rules) if line]
    if 'members' in fields:
        members = fields['members']
        if not isinstance(members, list) or len(members) > MAX_MEMBERS:
            raise ValueError(f'A run keeps track of at most {MAX_MEMBERS} characters')
        kept = []
        for row in members:
            if not isinstance(row, dict) or row.get('state', 'in') not in MEMBER_STATES or not _line(row.get('name'), 60):
                raise ValueError('Everybody in the run needs a name')
            kept.append({'name': _line(row['name'], 60), 'place': _line(row.get('place'), 80),
                         'state': row.get('state', 'in')})
        run.members = kept
    if 'deaths' in fields:
        if type(fields['deaths']) is not int or not 0 <= fields['deaths'] <= 100_000:
            raise ValueError('Deaths are a whole number')
        run.deaths = fields['deaths']
    if 'shared' in fields:
        run.shared = fields['shared'] is True
    if 'state' in fields:
        if fields['state'] not in STATES:
            raise ValueError('A run is under way, won or lost')
        run.state = fields['state']
        run.ended_at = None if run.state == 'running' else run.ended_at or datetime.now(timezone.utc)


def _mine(user, run_id: int) -> ChallengeRun:
    run = db.session.get(ChallengeRun, run_id)
    if run is None or run.user_id != user.id:
        raise LookupError('Run not found')
    return run


def start(user, game, fields: dict) -> dict:
    count = len(db.session.execute(select(ChallengeRun.id).filter_by(user_id=user.id, game_uuid=game.uuid)).all())
    if count >= MAX_RUNS:
        raise ValueError(f'A game holds up to {MAX_RUNS} runs. Remove one first')
    run = ChallengeRun(user_id=user.id, game_uuid=game.uuid, rules=[], members=[], deaths=0, state='running',
                       shared=False)
    _apply(run, {**fields, 'title': fields.get('title')})
    db.session.add(run)
    db.session.commit()
    return listing(user, game.uuid)


def change(user, run_id: int, fields: dict) -> dict:
    run = _mine(user, run_id)
    _apply(run, fields)
    db.session.commit()
    return listing(user, run.game_uuid)


def remove(user, run_id: int) -> dict:
    run = _mine(user, run_id)
    uuid = run.game_uuid
    db.session.delete(run)
    db.session.commit()
    return listing(user, uuid)


def listing(user, game_uuid: str) -> dict:
    rows = list(db.session.execute(
        select(ChallengeRun).where(
            ChallengeRun.game_uuid == game_uuid,
            or_(ChallengeRun.user_id == user.id,
                ChallengeRun.shared.is_(True) & not_private(ChallengeRun.user_id, ChallengeRun.game_uuid)))
        .order_by(ChallengeRun.id.desc())).scalars())
    names = household.names(row.user_id for row in rows)
    return {'runs': [{
        'id': row.id, 'name': names.get(row.user_id, ''), 'mine': row.user_id == user.id, 'title': row.title,
        'rules': row.rules, 'members': row.members, 'deaths': row.deaths, 'state': row.state, 'shared': row.shared,
        'started_at': row.started_at.isoformat(), 'ended_at': row.ended_at.isoformat() if row.ended_at else None,
    } for row in rows]}
