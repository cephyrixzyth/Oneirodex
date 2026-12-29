"""RetroArch playlists (``.lpl``) for a card or a folder that holds these games.

A playlist names each game's file. Where the files are on the other device is
the member's answer; under it the layout is the one handheld sync writes: one
folder a system, then the file.
"""
from __future__ import annotations

import io
import json
import os
import re
import zipfile

from oneirodex.utils.handheld_sync import SYSTEM_FOLDERS

#: RetroArch files boxart and its database under these names.
NAMES = {
    'NES': 'Nintendo - Nintendo Entertainment System', 'SNES': 'Nintendo - Super Nintendo Entertainment System',
    'N64': 'Nintendo - Nintendo 64', 'GB': 'Nintendo - Game Boy', 'GBC': 'Nintendo - Game Boy Color',
    'GBA': 'Nintendo - Game Boy Advance', 'NDS': 'Nintendo - Nintendo DS', 'VB': 'Nintendo - Virtual Boy',
    'POKE_MINI': 'Nintendo - Pokemon Mini', 'GAME_WATCH': 'Handheld Electronic Game', 'NGC': 'Nintendo - GameCube',
    'WII': 'Nintendo - Wii', 'N3DS': 'Nintendo - Nintendo 3DS',
    'SEGA_MD': 'Sega - Mega Drive - Genesis', 'SEGA_MS': 'Sega - Master System - Mark III',
    'SEGA_GG': 'Sega - Game Gear', 'SEGA_32X': 'Sega - 32X', 'SEGA_CD': 'Sega - Mega-CD - Sega CD',
    'SEGA_SG1000': 'Sega - SG-1000', 'SEGA_PICO': 'Sega - PICO', 'SEGA_SATURN': 'Sega - Saturn',
    'SEGA_DC': 'Sega - Dreamcast', 'PSX': 'Sony - PlayStation', 'PS2': 'Sony - PlayStation 2',
    'PSP': 'Sony - PlayStation Portable', 'PCE': 'NEC - PC Engine - TurboGrafx 16',
    'PCE_CD': 'NEC - PC Engine CD - TurboGrafx-CD', 'SUPERGRAFX': 'NEC - PC Engine SuperGrafx', 'PCFX': 'NEC - PC-FX',
    'NGP': 'SNK - Neo Geo Pocket', 'NGPC': 'SNK - Neo Geo Pocket Color', 'NEOGEO': 'FBNeo - Arcade Games',
    'NEOGEO_CD': 'SNK - Neo Geo CD', 'ARCADE': 'MAME', 'WS': 'Bandai - WonderSwan', 'ATARI_2600': 'Atari - 2600',
    'ATARI_5200': 'Atari - 5200', 'ATARI_7800': 'Atari - 7800', 'LYNX': 'Atari - Lynx', 'JAGUAR': 'Atari - Jaguar',
    'ATARI_ST': 'Atari - ST', 'ATARI_8BIT': 'Atari - 8-bit', 'COLECO': 'Coleco - ColecoVision',
    'INTV': 'Mattel - Intellivision', 'VECTREX': 'GCE - Vectrex', 'O2EM': 'Magnavox - Odyssey2',
    'CHAF': 'Fairchild - Channel F', 'THREEDO': 'The 3DO Company - 3DO', 'MSX': 'Microsoft - MSX',
    'ZX_SPECTRUM': 'Sinclair - ZX Spectrum', 'VICE_X64SC': 'Commodore - 64', 'VICE_X128': 'Commodore - 128',
    'VICE_XVIC': 'Commodore - VIC-20', 'VICE_XPLUS4': 'Commodore - Plus-4', 'VICE_XPET': 'Commodore - PET',
    'AMIGA': 'Commodore - Amiga', 'AMIGA_CD32': 'Commodore - CD32', 'CPC': 'Amstrad - CPC', 'GX4000': 'Amstrad - GX4000',
    'SUPERVISION': 'Watara - Supervision', 'PCDOS': 'DOS', 'X68000': 'Sharp - X68000', 'PC_98': 'NEC - PC-98',
}
_MORE_FOLDERS = {
    'NGC': 'gc', 'WII': 'wii', 'N3DS': '3ds', 'SEGA_SATURN': 'saturn', 'SEGA_DC': 'dreamcast', 'PS2': 'ps2',
    'PCFX': 'pcfx', 'NEOGEO_CD': 'neogeocd', 'JAGUAR': 'jaguar', 'ATARI_ST': 'atarist', 'ATARI_8BIT': 'atari800',
    'O2EM': 'o2em', 'CHAF': 'channelf', 'THREEDO': '3do', 'VICE_X64SC': 'c64', 'VICE_X128': 'c128',
    'VICE_XVIC': 'c20', 'VICE_XPLUS4': 'cplus4', 'VICE_XPET': 'pet', 'AMIGA': 'amiga500', 'AMIGA_CD32': 'amigacd32',
    'CPC': 'amstradcpc', 'GX4000': 'gx4000', 'PCDOS': 'dos', 'X68000': 'x68000', 'PC_98': 'pc98',
}
#: What RetroArch opens when a game is a folder of tracks. The first kind found wins.
_LEADERS = ('.m3u', '.cue', '.gdi', '.ccd', '.chd', '.iso')
MAX_FOLDER = 300


def clean_folder(value) -> str:
    folder = str(value or '').strip().rstrip('/\\')
    if len(folder) > MAX_FOLDER or re.search(r'[\x00-\x1f"<>|?*]', folder):
        raise ValueError('That is not a folder name')
    return folder or '/storage/roms'


def _file_of(path: str) -> str | None:
    """The file to open, as it sits under the system's folder."""
    path = path.rstrip('/\\')
    name = os.path.basename(path)
    if not os.path.isdir(path):
        return name or None
    try:
        inside = sorted(os.listdir(path))
    except OSError:
        return None
    for kind in _LEADERS:
        lead = next((entry for entry in inside if entry.lower().endswith(kind)), None)
        if lead:
            return f'{name}/{lead}'
    files = [entry for entry in inside if os.path.isfile(os.path.join(path, entry)) and not entry.startswith('.')]
    return f'{name}/{files[0]}' if len(files) == 1 else None


def build(games, folder) -> dict[str, str]:
    """``{playlist name: its text}``. Games of systems RetroArch has no name for are left out."""
    folder = clean_folder(folder)
    # A drive letter or a backslash means the device writes its paths the Windows way.
    slash = '\\' if '\\' in folder or re.match(r'[A-Za-z]:', folder) else '/'
    lists: dict[str, list[dict]] = {}
    for game in games:
        system = game.library.platform.name if game.library is not None and game.library.platform else ''
        name, inside = NAMES.get(system), SYSTEM_FOLDERS.get(system) or _MORE_FOLDERS.get(system)
        file = _file_of(game.full_disk_path or '') if name and inside else None
        if file is None:
            continue
        lists.setdefault(name, []).append({
            'path': slash.join([folder, inside, *file.split('/')]), 'label': game.name, 'core_path': 'DETECT',
            'core_name': 'DETECT', 'crc32': 'DETECT', 'db_name': f'{name}.lpl',
        })
    return {name: json.dumps({
        'version': '1.5', 'default_core_path': '', 'default_core_name': '', 'label_display_mode': 0,
        'right_thumbnail_mode': 0, 'left_thumbnail_mode': 0, 'thumbnail_match_mode': 0, 'sort_mode': 0,
        'items': items,
    }, ensure_ascii=False, indent=2) + '\n' for name, items in sorted(lists.items())}


def as_zip(playlists: dict[str, str]) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, text in playlists.items():
            archive.writestr(f'{name}.lpl', text)
    return out.getvalue()
