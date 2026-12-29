"""Arcade ROM sets for browser play and the arcade room.

An arcade game is a *set*: a zip the emulator opens itself, so it is delivered
whole and under its own name (the engine finds the driver by file name). Many
sets are incomplete on their own. A clone needs its parent set, and boards such
as the Neo Geo need a system set. Those files sit beside the game or in the
firmware folder, so they are looked up there by name and handed to the player
as extra files. Oneirodex ships none of them.
"""
from __future__ import annotations

import os
import re
from pathlib import Path

#: Platforms whose games are arcade sets.
ARCADE_PLATFORMS = ('ARCADE', 'NEOGEO')

#: The engines in the browser bundle are built without .7z support.
SET_EXTENSIONS = ('.zip',)

#: Engines in the EmulatorJS bundle that open arcade sets, best first.
ARCADE_CORES = ('fbneo', 'mame2003_plus', 'mame2003')

#: System and sound-board sets that games ask for by name.
SYSTEM_SETS = (
    'neogeo', 'pgm', 'decocass', 'isgsm', 'skns', 'qsound', 'qsound_hle', 'nmk004',
    'ym2608', 'cchip', 'midssio', 'bubsys', 'namcoc69', 'namcoc70', 'namcoc74',
    'namcoc75', 'konamigx', 'stvbios', 'playch10', 'megaplay', 'megatech', 'cpzn1',
    'cpzn2', 'taitofx1', 'acpsx', 'atpsx', 'tps', 'hng64', 'coh1000c', 'coh1002m',
)

#: Disc systems the bundle also plays without a system file. Only the arcade offers them so far.
DISC_CORES = {'PSX': 'psx'}

_SET_NAME = re.compile(r'^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$')


def is_arcade_platform(key: str | None) -> bool:
    return str(key or '').upper() in ARCADE_PLATFORMS


def arcade_browser_ready() -> bool:
    """True when EmulatorJS is installed and switched on, which brings the arcade engines."""
    try:
        from oneirodex.utils.browser_player import available_engines

        return 'emulatorjs' in available_engines()
    except Exception:  # noqa: BLE001 -- a settings hiccup keeps the honest default
        return False


def cabinet_core(key: str | None) -> str | None:
    """The engine for a console game in the arcade, or None when there is none."""
    from oneirodex.utils.emulatorjs import emulatorjs_core_for_platform

    return emulatorjs_core_for_platform(key) or DISC_CORES.get(str(key or '').upper())


def _is_set(path: str) -> bool:
    name = os.path.basename(path)
    stem, ext = os.path.splitext(name)
    return ext.lower() in SET_EXTENSIONS and bool(_SET_NAME.fullmatch(stem))


def game_set_path(full_disk_path: str | None) -> str | None:
    """The set file of a game stored as a zip, or as a folder with a zip in it."""
    from oneirodex.utils.security import is_plain_file_within

    if not full_disk_path:
        return None
    try:
        path = os.path.realpath(full_disk_path)
        if os.path.isfile(path):
            return path if _is_set(path) else None
        names = sorted(os.listdir(path))
    except (OSError, ValueError):
        return None
    sets = [os.path.join(path, name) for name in names if _is_set(name)]
    sets = [item for item in sets if is_plain_file_within(path, item, base_is_resolved=True)]
    games = [item for item in sets if Path(item).stem.lower() not in SYSTEM_SETS] or sets
    if not games:
        return None
    folder = os.path.basename(path).lower()
    named = [item for item in games if Path(item).stem.lower() == folder]
    # A folder with a clone and its parent: the clone is the longer name.
    return (named or sorted(games, key=lambda item: -len(Path(item).stem)))[0]


def _companion_names(stem: str) -> list[str]:
    """Sets this one may lean on: shorter names it starts with, then system sets."""
    stem = stem.lower()
    parents = [stem[:size] for size in range(len(stem) - 1, 2, -1)]
    return [name for name in dict.fromkeys([*parents, *SYSTEM_SETS]) if name != stem]


def companion_sets(set_path: str) -> dict[str, str]:
    """``{file name: absolute path}`` of the parent and system sets that are here."""
    from oneirodex.utils.emulator_bios import bios_root
    from oneirodex.utils.security import is_plain_file_within

    stem = Path(set_path).stem
    folder = os.path.dirname(set_path)
    above = os.path.dirname(folder)
    try:
        firmware = os.path.realpath(bios_root())
    except (OSError, ValueError):
        firmware = ''
    found: dict[str, str] = {}
    for name in _companion_names(stem):
        for base in (folder, above, os.path.join(above, name), firmware):
            if not base:
                continue
            hit = next((
                path for path in (os.path.join(base, name + ext) for ext in SET_EXTENSIONS)
                if os.path.isfile(path) and is_plain_file_within(base, path)
            ), None)
            if hit:
                found[os.path.basename(hit)] = hit
                break
    return found


def allowed_companions(user, set_path: str, allowed_bases) -> dict[str, str]:
    """The companions this member may read: inside the library, and not a game hidden from them."""
    from sqlalchemy import select

    from oneirodex.models import Game
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.emulator_bios import bios_root
    from oneirodex.utils.library_acl import user_can_access_game
    from oneirodex.utils.security import is_safe_path

    found = companion_sets(set_path)
    if not found:
        return {}
    bases = [*allowed_bases, bios_root()]
    found = {name: path for name, path in found.items() if is_safe_path(path, bases)[0]}
    places = {path for path in found.values()} | {os.path.dirname(path) for path in found.values()}
    own = {set_path, os.path.dirname(set_path)}
    rows = db.session.execute(
        select(Game).where(Game.full_disk_path.in_(sorted(places - own)))
    ).scalars().all()
    hidden = {row.full_disk_path for row in rows if not user_can_access_game(user, row)}
    return {
        name: path for name, path in found.items()
        if path not in hidden and os.path.dirname(path) not in hidden
    }
