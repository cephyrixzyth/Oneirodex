"""Handheld custom-firmware sync (INSP-27): muOS and KNULLI.

A handheld running muOS or KNULLI gets a small POSIX shell client
(``clients/handheld/oneirodex-sync.sh``) that only needs ``curl``. It pairs with
a code, then asks for a manifest: one tab-separated line per ROM and per
battery save, already mapped to the firmware's folder layout, so the device
never parses JSON.

    layout  <cfw>  <roms root>  <saves root>  <1 if saves sit per system>
    rom     <game uuid>  <bytes>  <system folder>/<file name>
    save    <game uuid>  <revision>  <unix time>

ROMs come from ``/api/downloadrom/<uuid>`` and battery saves from the same
``cloud-sram`` slot that browser play writes, so a game started in the browser
continues on the handheld and back again. Only systems a handheld emulates
are listed; PC and disc-era consoles are left out.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from itertools import zip_longest

from sqlalchemy import select

#: LibraryPlatform name -> ROM folder name. KNULLI uses these folder names
#: (Batocera layout); muOS assigns a core by folder name and recognises the
#: same short names.
SYSTEM_FOLDERS: dict[str, str] = {
    'NES': 'nes',
    'SNES': 'snes',
    'N64': 'n64',
    'GB': 'gb',
    'GBC': 'gbc',
    'GBA': 'gba',
    'NDS': 'nds',
    'VB': 'virtualboy',
    'POKE_MINI': 'pokemini',
    'GAME_WATCH': 'gameandwatch',
    'SEGA_MD': 'megadrive',
    'SEGA_MS': 'mastersystem',
    'SEGA_GG': 'gamegear',
    'SEGA_32X': 'sega32x',
    'SEGA_CD': 'segacd',
    'SEGA_SG1000': 'sg1000',
    'SEGA_PICO': 'pico',
    'PSX': 'psx',
    'PSP': 'psp',
    'PCE': 'pcengine',
    'PCE_CD': 'pcenginecd',
    'SUPERGRAFX': 'supergrafx',
    'NGP': 'ngp',
    'NGPC': 'ngpc',
    'WS': 'wonderswan',
    'ATARI_2600': 'atari2600',
    'ATARI_5200': 'atari5200',
    'ATARI_7800': 'atari7800',
    'LYNX': 'lynx',
    'COLECO': 'colecovision',
    'INTV': 'intellivision',
    'VECTREX': 'vectrex',
    'MSX': 'msx1',
    'ZX_SPECTRUM': 'zxspectrum',
    'NEOGEO': 'neogeo',
    'ARCADE': 'mame',
    'SUPERVISION': 'supervision',
}


@dataclass(frozen=True)
class FirmwareLayout:
    label: str
    roms_root: str
    saves_root: str
    #: True when saves sit in ``<saves_root>/<system>/``. muOS keeps them per
    #: core instead, so the client searches the tree for the file name.
    saves_by_system: bool


LAYOUTS: dict[str, FirmwareLayout] = {
    'knulli': FirmwareLayout('KNULLI', '/userdata/roms', '/userdata/saves', True),
    'muos': FirmwareLayout('muOS', '/mnt/mmc/ROMS', '/run/muos/storage/save/file', False),
}

SRAM_SLOT = 'cloud-sram'
SOURCES = ('favorites', 'collection', 'mix')
MAX_GAMES = 2000


class HandheldError(Exception):
    def __init__(self, message: str, code: str = 'bad_request'):
        super().__init__(message)
        self.code = code


def system_folder(game) -> str | None:
    from oneirodex.utils.duplicate_check import game_library_platform_key

    key = game_library_platform_key(game)
    return SYSTEM_FOLDERS.get(str(key or '').upper())


def _clean(value: str) -> str:
    """Tabs and newlines would break the line format; slashes a path."""
    return ''.join(' ' if ch in '\t\r\n/\\' else ch for ch in value).strip()


def _games_for_source(user, source: str):
    from oneirodex.models import Game, GameCollection

    kind, _, ref = (source or 'favorites').partition(':')
    if kind == 'favorites':
        return list(getattr(user, 'favorites', None) or [])[:MAX_GAMES]
    if kind == 'collection':
        from oneirodex.runtime_native.db_session import native_db as db

        collection = db.session.execute(
            select(GameCollection).filter_by(uuid=ref.strip())
        ).scalars().first()
        if collection is None or not (collection.is_public or collection.owner_user_id == user.id):
            raise HandheldError('Collection not found', 'not_found')
        games = [item.game for item in sorted(collection.items, key=lambda i: i.position)]
        return [g for g in games if isinstance(g, Game)][:MAX_GAMES]
    if kind == 'mix':
        return _mix(user)
    raise HandheldError('source must be favorites, mix or collection:<uuid>')


def _mix(user) -> list:
    """Favorites, then every system's best games in turn, so a small card is not filled by one system."""
    from sqlalchemy.orm import joinedload

    from oneirodex.models import Game, Library
    from oneirodex.platform import LibraryPlatform
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.library_acl import apply_game_access_filters

    favorites = list(getattr(user, 'favorites', None) or [])
    query = apply_game_access_filters(db.session.query(Game), user).join(Library).options(joinedload(Game.library)).where(
        Library.platform.in_([LibraryPlatform[name] for name in SYSTEM_FOLDERS]))
    systems: dict[str, list] = {}
    for game in query.order_by(Game.total_rating.desc().nulls_last(), Game.name, Game.id).limit(MAX_GAMES * 5):
        systems.setdefault(game.library.platform.name, []).append(game)
    mixed = [game for turn in zip_longest(*systems.values()) for game in turn if game is not None]
    return (favorites + mixed)[:MAX_GAMES]


def _weight(path: str) -> int:
    """How much of the card a game takes. An archive is counted as it is stored here."""
    if os.path.isfile(path):
        return os.path.getsize(path)
    return sum(os.path.getsize(os.path.join(folder, name)) for folder, _folders, names in os.walk(path)
               for name in names if not os.path.islink(os.path.join(folder, name)))


#: Files ``/api/downloadrom`` repackages (extracts an archive, bundles a
#: multi-track disc). Their name on the device is only known after download.
REPACKAGED = frozenset({'.zip', '.7z', '.rar', '.gz', '.cue', '.gdi', '.ccd'})


def build_manifest(user, *, cfw: str, source: str = 'favorites', fit_gb: float | None = None) -> list[tuple]:
    """Rows for the device.

    ``('rom', uuid, bytes, '<folder>/<file>')`` for a file served as is, or
    ``('rom', uuid, 0, '<folder>/')`` when the server repackages it and the
    client takes the name from the download. ``('save', uuid, revision,
    unix_time)`` for each game with a battery save on the server.
    ``fit_gb`` keeps the games together under that size; one too big for what
    is left is passed over for smaller ones behind it.
    """
    from oneirodex.utils.emulator_saves import list_saves
    from oneirodex.utils.library_acl import user_can_access_game

    if cfw not in LAYOUTS:
        raise HandheldError(f'cfw must be one of: {", ".join(sorted(LAYOUTS))}')
    # Makers count a gigabyte as 1000 megabytes, and so does the size on the card.
    room = None if fit_gb is None else int(fit_gb * 1000 ** 3)
    rows: list[tuple] = []
    seen: set[str] = set()
    for game in _games_for_source(user, source):
        if game.uuid in seen or not user_can_access_game(user, game):
            continue
        seen.add(game.uuid)
        folder = system_folder(game)
        path = game.full_disk_path or ''
        if not folder or not path or not os.path.exists(path):
            continue
        if room is not None:
            try:
                weight = _weight(path)
            except OSError:
                continue
            if weight > room:
                continue
            room -= weight
        name = _clean(os.path.basename(path.rstrip('/\\')))
        if os.path.isfile(path) and os.path.splitext(name)[1].lower() not in REPACKAGED and name:
            rows.append(('rom', game.uuid, os.path.getsize(path), f'{folder}/{name}'))
        else:
            rows.append(('rom', game.uuid, 0, f'{folder}/'))
        for save in list_saves(user.id, game.uuid):
            if save.slot_name == SRAM_SLOT:
                stamp = int(save.updated_at.timestamp()) if save.updated_at else 0
                rows.append(('save', game.uuid, save.revision or 1, stamp))
                break
    return rows


def render_manifest(rows: list[tuple], *, cfw: str) -> str:
    layout = LAYOUTS[cfw]
    head = [
        f'# Oneirodex handheld manifest for {layout.label}',
        f'layout\t{cfw}\t{layout.roms_root}\t{layout.saves_root}\t{int(layout.saves_by_system)}',
    ]
    body = ['\t'.join(str(part) for part in row) for row in rows]
    return '\n'.join(head + body) + '\n'
