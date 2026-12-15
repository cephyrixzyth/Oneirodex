"""Gamepad-to-keyboard profiles (INSP-25).

A profile maps controller inputs to keyboard keys for one member and one PC
game. Names are fixed lists so the companion can turn them into an
AntiMicroX profile without guessing; anything else is refused.
"""

from __future__ import annotations

import string

from sqlalchemy import select

from oneirodex.models import ControllerProfile
from oneirodex.runtime_native.db_session import native_db as db

CONTROLS = (
    'a', 'b', 'x', 'y', 'back', 'start', 'lb', 'rb', 'lt', 'rt', 'ls', 'rs',
    'dpad_up', 'dpad_down', 'dpad_left', 'dpad_right',
    'ls_up', 'ls_down', 'ls_left', 'ls_right',
    'rs_up', 'rs_down', 'rs_left', 'rs_right',
)

KEYS = frozenset(
    list(string.ascii_uppercase)
    + list(string.digits)
    + [f'F{n}' for n in range(1, 13)]
    + ['Up', 'Down', 'Left', 'Right', 'Enter', 'Escape', 'Space', 'Tab', 'Backspace',
       'Shift', 'Ctrl', 'Alt', 'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown']
)


class ProfileError(ValueError):
    pass


def clean_mapping(raw) -> dict[str, str]:
    if not isinstance(raw, dict):
        raise ProfileError('mapping must be an object')
    out: dict[str, str] = {}
    for control, key in raw.items():
        if control not in CONTROLS:
            raise ProfileError(f'Unknown control: {str(control)[:20]}')
        if key in (None, ''):
            continue
        if key not in KEYS:
            raise ProfileError(f'Unknown key: {str(key)[:20]}')
        out[control] = key
    return out


def get_profile(user_id: int, game_uuid: str) -> ControllerProfile | None:
    return db.session.execute(
        select(ControllerProfile).where(
            ControllerProfile.user_id == user_id, ControllerProfile.game_uuid == game_uuid,
        )
    ).scalars().first()


def save_profile(user_id: int, game_uuid: str, raw) -> ControllerProfile | None:
    mapping = clean_mapping(raw)
    row = get_profile(user_id, game_uuid)
    if not mapping:
        if row is not None:
            db.session.delete(row)
            db.session.commit()
        return None
    if row is None:
        row = ControllerProfile(user_id=user_id, game_uuid=game_uuid, mapping=mapping)
        db.session.add(row)
    else:
        row.mapping = mapping
    db.session.commit()
    return row
