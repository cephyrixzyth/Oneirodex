"""Named playthroughs: two people's runs, or two runs of one person, kept apart.

The active playthrough's saves are the game's normal ones, so browser play,
RetroArch and handhelds need no change. Switching copies them into slots of
their own (``pt-<id>-<slot>``) and copies the chosen playthrough's back. Named
quick saves belong to the game and stay where they are.
"""
from __future__ import annotations

import io
from datetime import datetime, timezone

from sqlalchemy import select
from werkzeug.datastructures import FileStorage

from oneirodex.models import SavePlaythrough, User
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import emulator_saves as saves

MAX_PLAYTHROUGHS = 6
FIRST_NAME = 'First playthrough'
#: What "where you are in the game" consists of.
MOVED_SLOTS = (saves.CLOUD_SRAM_SLOT, saves.AUTO_STATE_SLOT, saves.CLOUD_STATE_SLOT, *saves.ENGINE_STATE_SLOTS)


class PlaythroughError(ValueError):
    def __init__(self, message: str, code: str = 'bad_request'):
        super().__init__(message)
        self.code = code


def _rows(user_id: int, game_uuid: str) -> list[SavePlaythrough]:
    return list(db.session.execute(
        select(SavePlaythrough).filter_by(user_id=user_id, game_uuid=game_uuid)
        .order_by(SavePlaythrough.pinned.desc(), SavePlaythrough.id)
    ).scalars())


def _parked(row: SavePlaythrough, slot: str) -> str:
    return f'{saves.PARKED_PREFIX}{row.id}-{slot}'


def _clean_name(name) -> str:
    cleaned = ' '.join(str(name or '').split())
    if not 1 <= len(cleaned) <= 60:
        raise PlaythroughError('Give the playthrough a name of up to 60 characters')
    return cleaned


def _slots(user_id: int, game_uuid: str) -> dict:
    return {row.slot_name: row for row in saves.all_saves(user_id, game_uuid)}


def _copy(user_id: int, game_uuid: str, source, slot: str, current) -> None:
    data = saves.read_save_bytes(source)
    if current is not None:
        try:
            if saves.read_save_bytes(current) == data:
                return
        except FileNotFoundError:
            pass
    saves.store_save(
        user_id=user_id, game_uuid=game_uuid, slot_name=slot, device_name=source.device_name,
        file_storage=FileStorage(stream=io.BytesIO(data), filename=source.filename),
        picture=source.picture,
    )


def _park(row: SavePlaythrough) -> None:
    slots = _slots(row.user_id, row.game_uuid)
    for slot in MOVED_SLOTS:
        parked = _parked(row, slot)
        if slot in slots:
            _copy(row.user_id, row.game_uuid, slots[slot], parked, slots.get(parked))
        elif parked in slots:
            saves.delete_save(row.user_id, row.game_uuid, parked)


def _unpark(row: SavePlaythrough) -> None:
    slots = _slots(row.user_id, row.game_uuid)
    parked = {slot: slots.get(_parked(row, slot)) for slot in MOVED_SLOTS}
    coming = {slot: save for slot, save in parked.items() if save is not None}
    # Everything that can refuse is asked first. Half a switch would leave one
    # run's saves in the other, and the next switch would park the mixture.
    for save in coming.values():
        saves.read_save_bytes(save)
    saves.require_room(row.user_id, sum(int(save.size_bytes or 0) for save in coming.values()))
    staying = {slot for slot in slots if not slot.startswith(saves.PARKED_PREFIX)} - set(MOVED_SLOTS)
    if len(staying) + len(coming) > saves.MAX_SLOTS_PER_GAME:
        raise PlaythroughError('This game has too many named saves. Delete one, then switch', 'conflict')
    for slot, save in parked.items():
        if save is None and slot in slots:
            # This run has no such save. The other run's copy is parked already.
            saves.delete_save(row.user_id, row.game_uuid, slot)
    for slot, save in coming.items():
        _copy(row.user_id, row.game_uuid, save, slot, slots.get(slot))


def _guard(action):
    """Save errors in plain words, with nothing half-switched left active."""
    try:
        return action()
    except (saves.SaveQuotaExceeded, saves.SaveRevisionConflict) as exc:
        db.session.rollback()
        raise PlaythroughError(str(exc), exc.code) from None
    except FileNotFoundError:
        db.session.rollback()
        raise PlaythroughError('A save file is missing on the server', 'conflict') from None


def to_dict(row: SavePlaythrough) -> dict:
    return {
        'id': row.id, 'name': row.name, 'active': row.active, 'pinned': row.pinned,
        'updated_at': row.updated_at.isoformat() if row.updated_at else None,
    }


def list_playthroughs(user, game) -> list[dict]:
    return [to_dict(row) for row in _rows(user.id, game.uuid)]


def _require_sync() -> None:
    if not saves.save_sync_enabled():
        raise PlaythroughError('Save sync is off on this server', 'forbidden')


def _lock(user) -> None:
    db.session.execute(select(User.id).where(User.id == user.id).with_for_update()).first()


def start(user, game, name) -> list[dict]:
    """Fork: a new playthrough that begins as a copy of the current saves."""
    _require_sync()
    name = _clean_name(name)
    _lock(user)
    rows = _rows(user.id, game.uuid)
    names = {row.name.casefold() for row in rows}
    if not rows:
        first = SavePlaythrough(user_id=user.id, game_uuid=game.uuid, name=FIRST_NAME, active=True)
        db.session.add(first)
        db.session.flush()
        rows, names = [first], {FIRST_NAME.casefold()}
    if name.casefold() in names:
        raise PlaythroughError('You already have a playthrough with that name', 'conflict')
    if len(rows) >= MAX_PLAYTHROUGHS:
        raise PlaythroughError(f'A game can have {MAX_PLAYTHROUGHS} playthroughs')
    current = next(row for row in rows if row.active)
    _guard(lambda: _park(current))
    now = datetime.now(timezone.utc)
    current.active, current.updated_at = False, now
    db.session.add(SavePlaythrough(user_id=user.id, game_uuid=game.uuid, name=name, active=True))
    db.session.commit()
    return list_playthroughs(user, game)


def _get(user, game, playthrough_id) -> SavePlaythrough:
    row = next((row for row in _rows(user.id, game.uuid) if row.id == playthrough_id), None)
    if row is None:
        raise PlaythroughError('Playthrough not found', 'not_found')
    return row


def update(user, game, playthrough_id: int, changes: dict) -> list[dict]:
    """Rename, pin, or switch to one."""
    row = _get(user, game, playthrough_id)
    if 'name' in changes:
        name = _clean_name(changes['name'])
        if any(other.id != row.id and other.name.casefold() == name.casefold()
               for other in _rows(user.id, game.uuid)):
            raise PlaythroughError('You already have a playthrough with that name', 'conflict')
        row.name = name
    if 'pinned' in changes:
        row.pinned = bool(changes['pinned'])
    db.session.commit()
    if changes.get('active') and not row.active:
        _require_sync()
        _lock(user)
        current = next(other for other in _rows(user.id, game.uuid) if other.active)

        def switch():
            _park(current)
            _unpark(row)

        _guard(switch)
        now = datetime.now(timezone.utc)
        current.active, row.active = False, True
        current.updated_at = row.updated_at = now
        db.session.commit()
    return list_playthroughs(user, game)


def remove(user, game, playthrough_id: int) -> list[dict]:
    row = _get(user, game, playthrough_id)
    if row.active:
        raise PlaythroughError('Switch to another playthrough before deleting this one', 'conflict')
    if row.pinned:
        raise PlaythroughError('This playthrough is pinned. Unpin it first', 'conflict')
    for slot in MOVED_SLOTS:
        saves.delete_save(user.id, game.uuid, _parked(row, slot))
    db.session.delete(row)
    db.session.commit()
    return list_playthroughs(user, game)
