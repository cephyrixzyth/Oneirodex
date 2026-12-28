"""Rules for game requests: who gets a yes at once, and how many a week each member may send.

Stored in ``GlobalSettings.settings['request_rules']``. With nothing saved every
request waits for a librarian and there is no limit, as before.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select

from oneirodex.models import GameRequest, User
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.global_settings import global_settings_row, global_settings_row_or_create
from oneirodex.utils.role_catalog import role_at_least

KEY = 'request_rules'
MAX_WEEKLY = 1000


def is_system(name) -> bool:
    return isinstance(name, str) and name in LibraryPlatform.__members__


def systems() -> list[dict]:
    return sorted(({'id': item.name, 'name': item.value} for item in LibraryPlatform if item.name != 'OTHER'),
                  key=lambda item: item['name'].lower())


def load() -> dict:
    row = global_settings_row()
    stored = ((row.settings if row is not None else None) or {}).get(KEY)
    stored = stored if isinstance(stored, dict) else {}
    return {
        'approve_members': [value for value in stored.get('approve_members') or [] if type(value) is int],
        'approve_systems': [value for value in stored.get('approve_systems') or [] if is_system(value)],
        'weekly_limit': stored.get('weekly_limit'),
    }


def save(fields: dict) -> dict:
    members, names, limit = (fields.get(key) for key in ('approve_members', 'approve_systems', 'weekly_limit'))
    if not isinstance(members, list) or not all(type(value) is int for value in members):
        raise ValueError('approve_members must be a list of member ids')
    if not isinstance(names, list) or not all(is_system(value) for value in names):
        raise ValueError('approve_systems must be a list of systems')
    if limit is not None and (isinstance(limit, bool) or not isinstance(limit, int) or not 1 <= limit <= MAX_WEEKLY):
        raise ValueError(f'The weekly limit must be a whole number from 1 to {MAX_WEEKLY}, or empty')
    here = set(db.session.execute(select(User.id).where(User.id.in_(members))).scalars()) if members else set()
    row = global_settings_row_or_create()
    row.settings = {**(row.settings or {}), KEY: {
        'approve_members': sorted(here), 'approve_systems': sorted(set(names)), 'weekly_limit': limit}}
    db.session.commit()
    return load()


def approves(user, system: str | None) -> bool:
    rules = load()
    return user.id in rules['approve_members'] or (system is not None and system in rules['approve_systems'])


def allowance(user) -> dict | None:
    """What is left of the weekly limit, or None without one. Librarians have none."""
    limit = load()['weekly_limit']
    if not limit or role_at_least(getattr(user, 'role', None), 'librarian'):
        return None
    since = (datetime.now(timezone.utc) - timedelta(days=7)).replace(tzinfo=None)
    # Games that are already in the library do not count: nobody has to find them.
    sent = db.session.execute(select(func.count(GameRequest.id), func.min(GameRequest.created_at)).where(
        GameRequest.user_id == user.id, GameRequest.created_at > since,
        GameRequest.linked_game_uuid.is_(None))).one()
    frees = sent[1] + timedelta(days=7) if sent[1] else None
    return {'limit': limit, 'left': max(0, limit - sent[0]),
            'next_at': frees.replace(tzinfo=timezone.utc).isoformat() if frees else None}


def limit_reached(user) -> str | None:
    state = allowance(user)
    if state is None or state['left'] > 0:
        return None
    word = 'request' if state['limit'] == 1 else 'requests'
    return f"You can send {state['limit']} {word} a week, and this week's are used up."
