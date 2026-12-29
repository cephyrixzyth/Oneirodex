"""Why does this cabinet not work? Looks at what the server can see: the player, the file and its helpers."""
from __future__ import annotations

import os
import zipfile
from pathlib import Path

from oneirodex.utils.arcade_sets import (
    ARCADE_PLATFORMS, SET_EXTENSIONS, allowed_companions, arcade_browser_ready, game_set_path,
)

#: Reading a whole set to prove it is intact is quick up to here.
MAX_TEST_BYTES = 96 * 1024 * 1024


def _line(state: str, title: str, help_text: str = '') -> dict:
    return {'state': state, 'title': title, 'help': help_text}


def _set_lines(path: str) -> list[dict]:
    lines = []
    try:
        with zipfile.ZipFile(path) as archive:
            files = [item for item in archive.infolist() if not item.is_dir()]
            size = sum(item.file_size for item in files)
            broken = archive.testzip() if size <= MAX_TEST_BYTES else None
    except (OSError, zipfile.BadZipFile, NotImplementedError, RuntimeError):
        return [_line('bad', 'The set cannot be opened', 'The zip is damaged or locked. Copy it to the library again.')]
    if not files:
        lines.append(_line('bad', 'The set is empty', 'Copy a complete set to the library.'))
    elif broken:
        lines.append(_line('bad', f'{broken} in the set is damaged', 'Copy the set to the library again.'))
    else:
        lines.append(_line('good', f'The set opens and holds {len(files)} files'))
    if files and all('/' in item.filename for item in files):
        lines.append(_line('warn', 'The files are in a folder inside the zip',
                           'Engines look for them at the top of the zip. Pack the set again without the folder.'))
    if any(item.filename.lower().endswith('.chd') for item in files) or Path(path).with_suffix('').is_dir():
        lines.append(_line('warn', 'This game may need a hard disk image',
                           'Games with a .chd file do not run in the browser. Use the companion for them.'))
    return lines


def _no_set(game) -> dict:
    path = game.full_disk_path or ''
    if not path or not os.path.exists(path):
        return _line('bad', 'The game file is missing on the server', 'Ask a librarian to put it back or scan again.')
    names = [os.path.basename(path)]
    if os.path.isdir(path):
        names = sorted(os.listdir(path))[:200]
    if any(name.lower().endswith('.7z') for name in names):
        return _line('bad', 'The set is a .7z file', 'The browser engines only open .zip. Pack it again as .zip.')
    if any(Path(name).suffix.lower() in SET_EXTENSIONS for name in names):
        return _line('bad', 'The set does not have its own short name',
                     'Engines know a game by its file name, such as pacman.zip. Give the file that name again.')
    return _line('bad', 'There is no .zip set in this game', 'Arcade games are .zip sets.')


def check(user, game, allowed_bases) -> list[dict]:
    from oneirodex.utils.play_readiness import browser_readiness
    from oneirodex.utils.play_url import browse_play_fields, library_platform_key

    ready = arcade_browser_ready()
    lines = [_line('good', 'The player is installed') if ready else _line(
        'bad', 'The player is missing or switched off', 'An admin turns EmulatorJS on under Emulators.')]
    platform = library_platform_key(game)
    if platform not in ARCADE_PLATFORMS:
        answer = browser_readiness(browse_play_fields(game))
        if not game.full_disk_path or not os.path.exists(game.full_disk_path):
            lines.append(_no_set(game))
        elif answer['available']:
            lines.append(_line('good', 'The game file and the engine are ready'))
        else:
            lines.append(_line('bad', 'The game does not start in the browser', answer['next_action']))
        return lines
    path = game_set_path(game.full_disk_path)
    if path is None:
        return [*lines, _no_set(game)]
    lines.append(_line('good', f'The set is {os.path.basename(path)}'))
    lines += _set_lines(path)
    helpers = sorted(allowed_companions(user, path, allowed_bases))
    if helpers:
        lines.append(_line('good', 'Handed to the engine as well: ' + ', '.join(helpers)))
    else:
        lines.append(_line('warn', 'No parent or system set was found',
                           'Only needed by some games. A clone needs its parent, a Neo Geo game needs neogeo.zip. '
                           'Keep them in the same folder.'))
    if platform == 'NEOGEO' and 'neogeo.zip' not in {name.lower() for name in helpers}:
        lines.append(_line('bad', 'neogeo.zip is missing', 'Every Neo Geo game needs it. Put it next to the games.'))
    return lines
