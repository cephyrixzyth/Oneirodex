"""Who can be asked along: the active accounts, without anyone either side has blocked."""
from __future__ import annotations

from sqlalchemy import func, or_, select

from oneirodex.models import User, UserFriendship
from oneirodex.runtime_native.db_session import native_db as db

MAX_PEOPLE = 50


def people(user) -> list[User]:
    """Everyone this member can invite, by name. The member is not in it."""
    blocked = {user_id for pair in db.session.execute(
        select(UserFriendship.user_id, UserFriendship.friend_user_id).where(
            UserFriendship.status == 'blocked',
            or_(UserFriendship.user_id == user.id, UserFriendship.friend_user_id == user.id))) for user_id in pair}
    rows = db.session.execute(
        select(User).where(User.state.is_not(False), User.id != user.id).order_by(func.lower(User.name))).scalars()
    return [row for row in rows if row.id not in blocked]


def pick(user, ids) -> list[User]:
    """The chosen people, as accounts. Names one that cannot be asked."""
    if ids is None:
        ids = []
    if not isinstance(ids, list) or len(ids) > MAX_PEOPLE or not all(type(value) is int for value in ids):
        raise ValueError(f'Choose up to {MAX_PEOPLE} people')
    allowed = {row.id: row for row in people(user)}
    wanted = [value for value in dict.fromkeys(ids) if value != user.id]
    if any(value not in allowed for value in wanted):
        raise ValueError('One of these people cannot be invited')
    return [allowed[value] for value in wanted]


def names(ids) -> dict[int, str]:
    ids = [value for value in set(ids) if value]
    return dict(db.session.execute(select(User.id, User.name).where(User.id.in_(ids))).all()) if ids else {}
