"""Copies the household is willing to swap.

Others see the game, the edition, how good it is and its photos. What it cost,
what it is worth, where it stands and the owner's notes stay with the owner.
"""
from __future__ import annotations

from sqlalchemy import select

from oneirodex.models import CopyPhoto, Game, UserGameCopy, UserNotification
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import household

SHOWN = ('id', 'game_name', 'system', 'kind', 'edition', 'region', 'condition', 'completeness', 'grade_game', 'grade_box',
         'grade_manual', 'graded_by', 'grade', 'swap_note')


def may_see(user, copy: UserGameCopy) -> bool:
    if not copy.swap or getattr(user, 'role', None) == 'child':
        return False
    if copy.user_id not in {person.id for person in household.people(user)}:
        return False
    return copy.game_uuid is None or copy.game_uuid in _visible(user, [copy.game_uuid])


def _visible(user, uuids) -> set[str]:
    from oneirodex.utils.library_acl import apply_game_access_filters

    uuids = [uuid for uuid in uuids if uuid]
    return set(db.session.execute(apply_game_access_filters(
        select(Game.uuid).where(Game.uuid.in_(uuids)), user)).scalars()) if uuids else set()


def offered(user) -> list[dict]:
    """What others have on the list, and this member's own."""
    from oneirodex.utils.game_copies import named_copies

    people = {person.id: person.name for person in household.people(user)}
    rows = named_copies(UserGameCopy.swap.is_(True), UserGameCopy.user_id.in_([user.id, *people]))
    visible = _visible(user, [copy.game_uuid for copy, _row in rows])
    rows = [(copy, row) for copy, row in rows
            if copy.user_id == user.id or copy.game_uuid is None or copy.game_uuid in visible]
    photos: dict[int, list[int]] = {}
    for copy_id, photo_id in db.session.execute(select(CopyPhoto.copy_id, CopyPhoto.id).where(
            CopyPhoto.copy_id.in_([copy.id for copy, _row in rows])).order_by(CopyPhoto.id)):
        photos.setdefault(copy_id, []).append(photo_id)
    return [{**{key: row[key] for key in SHOWN}, 'game_uuid': copy.game_uuid, 'mine': copy.user_id == user.id,
             'owner': None if copy.user_id == user.id else people[copy.user_id], 'photos': photos.get(copy.id, [])}
            for copy, row in rows]


def ask(user, copy_id: int, message) -> None:
    """Tell the owner that somebody would like the copy."""
    from oneirodex.utils.notifications import notify_user

    copy = db.session.get(UserGameCopy, copy_id)
    if copy is None or copy.user_id == user.id or not may_see(user, copy):
        raise LookupError('That copy is not on the swap list')
    name = db.session.execute(select(Game.name).filter_by(uuid=copy.game_uuid)).scalar() if copy.game_uuid else None
    title = f'{user.name} would like your {name or copy.title}'[:200]
    if db.session.execute(select(UserNotification.id).filter_by(
            user_id=copy.user_id, kind='swap_request', title=title, read_at=None).limit(1)).scalar():
        raise ValueError('You asked for this one already')
    notify_user(copy.user_id, kind='swap_request', title=title,
                body=str(message or '').strip()[:300] or None, link='/shelf?view=swaps', actor_user_id=user.id)
