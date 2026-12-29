"""Games made for a web page, and Flash games, played in the browser from the library.

A page game is a folder or a .zip with an ``index.html``; a Flash game is a
``.swf`` file, played by Ruffle. The game's own scripts run in a sandbox that
is not this site: they have no session, no cookies, and no way to reach the
app or the internet. Because of that they cannot send a cookie for their own
files either, so the files are served under an address that carries a signed
ticket for one game and one member.

Off unless ``ENABLE_WEB_GAMES`` is true, because it runs code from the library.
"""
from __future__ import annotations

import mimetypes
import os
import re
import zipfile
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path, PurePosixPath

from oneirodex.models import Game

#: Systems whose files can be a page or Flash game. A PC DOS folder with an
#: index.html is a manual, not a game.
PLATFORMS = frozenset({'PCWIN', 'MAC', 'OTHER'})
SHELL = '/static/webgame.html'
TICKET_HOURS = 12
#: Files of the player itself, below the ticket.
PLAYER = '.player'
RUFFLE = Path(__file__).resolve().parent.parent / 'static' / 'vendor' / 'ruffle' / 'dist'
STORAGE = Path(__file__).resolve().parent.parent / 'static' / 'js' / 'od_web_storage.js'
MAX_ENTRIES = 50_000
MAX_FILE = 1024 ** 3
_PAGES = ('.html', '.htm')
_FLASH = '.swf'
_PACKED = {'.gz': 'gzip', '.br': 'br'}
_PACKED_OF = ('.js', '.wasm', '.data', '.json', '.symbols')
_TYPES = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json',
          '.swf': 'application/x-shockwave-flash', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.webp': 'image/webp',
          '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.data': 'application/octet-stream'}

#: What the game's pages may do. Everything they load comes from this server.
POLICY = '; '.join((
    'sandbox allow-scripts allow-pointer-lock allow-forms allow-modals',
    "default-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'",
    "object-src 'none'", "form-action 'none'", "base-uri 'self'", 'frame-ancestors *',
))


class WebGameError(ValueError):
    pass


def enabled() -> bool:
    return str(os.getenv('ENABLE_WEB_GAMES', '')).strip().lower() in ('1', 'true', 'yes', 'on')


def flash_ready() -> bool:
    return (RUFFLE / 'ruffle.js').is_file()


@dataclass(frozen=True)
class WebGame:
    kind: str     # 'page' or 'flash'
    source: str   # a folder, or a .zip
    entry: str    # the first file, below the source
    loose: bool = False  # one file in a folder it shares with other games


# -- finding out what a game is ----------------------------------------------

def _pick(names) -> tuple[str, str] | None:
    """('page' or 'flash', first file) from the relative names of a game's files."""
    top, folders = [], {}
    for name in names:
        parts = name.split('/')
        if parts[0].lower() == '__macosx':
            continue
        if len(parts) == 1:
            top.append(name)
        elif len(parts) <= 3:
            folders.setdefault(parts[0], []).append('/'.join(parts[1:]))
    if any(name.lower().endswith('.exe') for name in top):
        # A Windows game's own manual is an index.html as well. A game made with
        # a page engine keeps the page version in "www".
        inner = next((folder for folder in folders if folder.lower() == 'www'), None)
        return _first_page(folders[inner], f'{inner}/') if inner else None
    found = _first_page(top) or _single_flash(top)
    if found:
        return found
    inner = next((folder for folder in folders if folder.lower() == 'www'), None)
    if inner is None and len(folders) == 1:
        inner = next(iter(folders))
    if inner is None:
        return None
    here = [name for name in folders[inner] if '/' not in name]
    if any(name.lower().endswith('.exe') for name in here):
        return None
    return _first_page(here, f'{inner}/') or _single_flash(here, f'{inner}/')


def _first_page(names, below: str = '') -> tuple[str, str] | None:
    pages = [name for name in names if '/' not in name and name.lower().endswith(_PAGES)]
    index = next((name for name in pages if name.lower() in ('index.html', 'index.htm')), None)
    return ('page', below + index) if index else None


def _single_flash(names, below: str = '') -> tuple[str, str] | None:
    files = [name for name in names if name.lower().endswith(_FLASH)]
    return ('flash', below + files[0]) if len(files) == 1 else None


def _folder_names(folder: str) -> list[str]:
    names = []
    base = Path(folder)
    for here, folders, files in os.walk(folder, followlinks=False):
        relative = Path(here).relative_to(base)
        if len(relative.parts) >= 1:
            folders.clear()
        names += [(relative / name).as_posix() for name in files]
        if len(names) > MAX_ENTRIES:
            break
    return names


@lru_cache(maxsize=16)
def _zip_names(path: str, _changed: int) -> dict[str, str]:
    """Lower-case name to the name in the archive."""
    try:
        with zipfile.ZipFile(path) as archive:
            infos = [info for info in archive.infolist() if not info.is_dir()]
    except (OSError, zipfile.BadZipFile):
        return {}
    if len(infos) > MAX_ENTRIES:
        return {}
    return {info.filename.replace('\\', '/').lower(): info.filename for info in infos}


def zip_names(path: str) -> dict[str, str]:
    try:
        return _zip_names(path, os.stat(path).st_mtime_ns)
    except OSError:
        return {}


def _platform(game) -> str:
    platform = getattr(getattr(game, 'library', None), 'platform', None)
    return str(getattr(platform, 'name', platform) or '')


def look(game, *, inside: bool = True) -> WebGame | None:
    """What this game is, or None. ``inside`` false goes by the file's name alone."""
    path = str(getattr(game, 'full_disk_path', None) or '')
    if not path or not enabled() or _platform(game) not in PLATFORMS:
        return None
    ending = os.path.splitext(path)[1].lower()
    found, source, loose = None, path, False
    if ending == _FLASH or ending in _PAGES:
        found = ('flash' if ending == _FLASH else 'page', os.path.basename(path))
        source, loose = os.path.dirname(path), True
    elif not inside:
        return None
    elif ending == '.zip' and os.path.isfile(path):
        found = _pick([name.replace('\\', '/') for name in zip_names(path).values()])
    elif os.path.isdir(path):
        found = _pick(_folder_names(path))
    if found is None or (found[0] == 'flash' and not flash_ready()):
        return None
    return WebGame(found[0], source, found[1], loose)


def play_fields(game, *, inside: bool = False) -> dict | None:
    found = look(game, inside=inside)
    if found is None:
        return None
    return {'play_url': f'{SHELL}?guid={game.uuid}', 'can_play_in_browser': True, 'emulator_cores': [],
            'library_platform': _platform(game), 'play_mode': 'browser', 'web_game': found.kind}


# -- tickets ------------------------------------------------------------------

def _signer(secret):
    from itsdangerous import URLSafeTimedSerializer

    return URLSafeTimedSerializer(secret, salt='web-game-files')


def ticket(user, game: Game, secret) -> str:
    # The letter in front is for Ruffle, which keeps no save for a movie whose
    # address has a part that starts with a dot. A packed signature does.
    return 't' + _signer(secret).dumps([game.uuid, user.id])


def read_ticket(value: str, secret) -> tuple[str, int]:
    from itsdangerous import BadSignature

    try:
        game_uuid, user_id = _signer(secret).loads(value.removeprefix('t'), max_age=TICKET_HOURS * 3600)
    except (BadSignature, ValueError, TypeError):
        raise LookupError('This game was opened too long ago. Open it again.') from None
    return game_uuid, user_id


# -- files --------------------------------------------------------------------

def clean(path: str) -> str:
    parts = [part for part in PurePosixPath(path.replace('\\', '/')).parts if part not in ('', '.', '/')]
    if '..' in parts or any('\0' in part or ':' in part for part in parts):
        raise LookupError('File not found')
    return '/'.join(parts)


def _any_case(folder: Path, relative: str) -> Path | None:
    """The file under its name, or under the same name in other letter case, as on Windows."""
    here = folder
    for part in relative.split('/'):
        following = here / part
        if not following.exists():
            try:
                following = next(item for item in here.iterdir() if item.name.lower() == part.lower())
            except (OSError, StopIteration):
                return None
        here = following
    return here


def disk_file(game: WebGame, relative: str) -> Path:
    root = Path(os.path.realpath(game.source))
    found = _any_case(root, relative)
    path = Path(os.path.realpath(found)) if found else None
    if path is None or root not in path.parents or not path.is_file():
        raise LookupError('File not found')
    if game.loose:
        stem, first = os.path.splitext(game.entry)[0].lower(), relative.split('/')[0].lower()
        if first not in (game.entry.lower(), stem, f'{stem}_files'):
            raise LookupError('File not found')
    return path


def media_of(name: str) -> tuple[str, str | None]:
    """(media type, content encoding) by the name."""
    stem, ending = os.path.splitext(name.lower())
    encoding = None
    if ending in _PACKED and stem.endswith(_PACKED_OF):
        encoding, ending = _PACKED[ending], os.path.splitext(stem)[1]
    return _TYPES.get(ending) or mimetypes.guess_type(f'x{ending}')[0] or 'application/octet-stream', encoding


def with_storage(page: bytes, script: str) -> bytes:
    """The page with the script that gives it a place to save, ahead of its own scripts."""
    tag = f'<script src="{script}"></script>'.encode()
    found = re.search(rb'<head(\s[^>]*)?>', page, re.I) or re.search(rb'<html(\s[^>]*)?>', page, re.I) \
        or re.search(rb'<!doctype[^>]*>', page, re.I)
    at = found.end() if found else 0
    return page[:at] + tag + page[at:]
