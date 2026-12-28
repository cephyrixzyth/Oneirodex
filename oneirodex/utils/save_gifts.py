"""Give a copy of a save state to a friend.

The copy lands in the friend's own slots as a named save, so nothing of theirs
is replaced and it opens from the same list as the saves they made. Only
accepted friends who can see the game can be given one, and it counts toward
the receiver's save quota like any other save. Battery saves are left out: a
game reads exactly one, so handing one over would replace the friend's.
"""
from __future__ import annotations

import io
import re

from werkzeug.datastructures import FileStorage

from oneirodex.models import User
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import emulator_saves as saves


class GiftError(ValueError):
    def __init__(self, message: str, code: str = 'bad_request'):
        super().__init__(message)
        self.code = code


def _gift_slot(sender_name: str, taken: set[str]) -> str:
    who = re.sub(r'[^A-Za-z0-9]+', '-', sender_name or '').strip('-')[:32] or 'a-friend'
    base = f'{saves.QUICK_SAVE_PREFIX}from-{who}'
    slot, number = base, 2
    while slot in taken:
        slot, number = f'{base}-{number}', number + 1
    return slot


def give_save(sender, game, slot_name: str, recipient_id) -> str:
    """Copy one of ``sender``'s states to a friend. Returns the friend's slot name."""
    from oneirodex.utils.library_acl import user_can_access_game
    from oneirodex.utils.notifications import notify_user
    from oneirodex.utils.presence import accepted_friend_ids

    if not saves.save_sync_enabled():
        raise GiftError('Save sync is off on this server', 'forbidden')
    if isinstance(recipient_id, bool) or not isinstance(recipient_id, int):
        raise GiftError('Choose a friend to give this save to')
    friend = db.session.get(User, recipient_id) if recipient_id in accepted_friend_ids(sender.id) else None
    if friend is None or not friend.state:
        raise GiftError('You can only give a save to a friend', 'not_found')
    if not user_can_access_game(friend, game):
        raise GiftError(f'{friend.name} cannot see this game')
    row = next((item for item in saves.list_saves(sender.id, game.uuid) if item.slot_name == slot_name), None)
    if row is None:
        raise GiftError('Save not found', 'not_found')
    if not saves.is_state_slot(row):
        raise GiftError('Battery saves cannot be given, because they would replace your friend\'s own')
    if saves.state_engine(row.slot_name) != 'webretro':
        raise GiftError('A place kept by this player cannot be given')
    try:
        payload = saves.read_save_bytes(row)
    except FileNotFoundError:
        raise GiftError('Save not found', 'not_found') from None
    filename = row.filename
    slot = _gift_slot(sender.name, {item.slot_name for item in saves.list_saves(friend.id, game.uuid)})
    try:
        saves.store_save(
            user_id=friend.id, game_uuid=game.uuid, slot_name=slot,
            file_storage=FileStorage(stream=io.BytesIO(payload), filename=filename),
            expected_revision=0,
        )
    except saves.SaveRevisionConflict:
        raise GiftError('Try again: another save arrived at the same moment', 'conflict') from None
    except ValueError:
        # The slot limit or the quota. Say it is the friend's, not the sender's.
        db.session.rollback()
        raise GiftError(f'{friend.name} has no room for another save of this game') from None
    notify_user(
        friend.id, kind='save_gift', title=f'{sender.name} gave you a save',
        body=f'{game.name}: open it from Saved states on the game page.',
        link=f'/game_details/{game.uuid}#saved-states', actor_user_id=sender.id,
    )
    return slot
