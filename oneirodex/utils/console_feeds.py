"""Download lists a console reads itself: Switch, PS3, PS Vita and PSP.

The address holds a device password (see ``retroarch_sync``), since these apps
sign in nowhere. It opens what its member can see and nothing else, and is
revoked on the tokens page.

Switch apps read a JSON index of ``{"url", "size"}``. The PlayStation apps read
one line per package: comma separated on PS3 and PSP, tab separated on Vita.
Only packages can be listed there, because the apps install nothing else.
"""
from __future__ import annotations

import os
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from urllib.parse import quote

from sqlalchemy import select
from sqlalchemy.orm import joinedload

from oneirodex.models import Game, Library
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.db_session import native_db as db

MAX_FILES = 20_000
MAX_DEPTH = 4


@dataclass(frozen=True)
class Feed:
    label: str
    platform: LibraryPlatform
    suffixes: frozenset[str]
    file_name: str
    media_type: str


FEEDS = {
    'switch': Feed('Nintendo Switch', LibraryPlatform.SWITCH, frozenset({'.nsp', '.nsz', '.xci', '.xcz'}),
                   'switch.json', 'application/json'),
    'ps3': Feed('PlayStation 3', LibraryPlatform.PS3, frozenset({'.pkg'}), 'ps3.csv', 'text/csv'),
    'psvita': Feed('PlayStation Vita', LibraryPlatform.PSVITA, frozenset({'.pkg'}), 'psvita.tsv',
                   'text/tab-separated-values'),
    'psp': Feed('PSP', LibraryPlatform.PSP, frozenset({'.pkg'}), 'psp.csv', 'text/csv'),
    'psp_on_vita': Feed('PSP games on a PS Vita', LibraryPlatform.PSP, frozenset({'.pkg'}), 'psp.tsv',
                        'text/tab-separated-values'),
}
BY_FILE = {feed.file_name: key for key, feed in FEEDS.items()}


@dataclass(frozen=True)
class Item:
    game: Game
    path: str       # on disk
    relative: str   # below the game's folder, with forward slashes
    size: int
    modified: float


def _files(game: Game, suffixes: frozenset[str]) -> list[Item]:
    root = game.full_disk_path or ''
    if os.path.isfile(root):
        found = [root] if os.path.splitext(root)[1].lower() in suffixes else []
        base = os.path.dirname(root)
    else:
        found, base = [], root
        depth = root.rstrip(os.sep).count(os.sep)
        for here, folders, names in os.walk(root, followlinks=False):
            folders.sort()
            if here.count(os.sep) - depth >= MAX_DEPTH:
                folders.clear()
            found += [os.path.join(here, name) for name in sorted(names)
                      if os.path.splitext(name)[1].lower() in suffixes]
    items = []
    for path in found:
        try:
            stat = os.stat(path, follow_symlinks=False)
        except OSError:
            continue
        items.append(Item(game, path, os.path.relpath(path, base).replace(os.sep, '/'), stat.st_size, stat.st_mtime))
    return items


def _allowed(app, path: str) -> bool:
    from oneirodex.utils.security import get_allowed_base_directories, is_safe_path

    return is_safe_path(os.path.realpath(path), get_allowed_base_directories(app))[0]


def items(app, user, key: str) -> list[Item]:
    from oneirodex.utils.library_acl import apply_game_access_filters

    feed = FEEDS[key]
    games = db.session.execute(apply_game_access_filters(
        select(Game).join(Library, Library.uuid == Game.library_uuid)
        .options(joinedload(Game.publisher)).where(Library.platform == feed.platform), user
    ).order_by(Game.name, Game.id)).scalars().unique()
    found: list[Item] = []
    for game in games:
        if game.full_disk_path and _allowed(app, game.full_disk_path):
            found += _files(game, feed.suffixes)
        if len(found) >= MAX_FILES:
            break
    return found[:MAX_FILES]


def find_file(app, user, game_uuid: str, relative: str) -> tuple[str, str] | None:
    """(folder it must stay in, path) of a listed file. A path that no list would hold is not found."""
    from oneirodex.utils.library_acl import user_can_access_game

    game = db.session.execute(select(Game).filter_by(uuid=game_uuid)).scalars().first()
    if game is None or not user_can_access_game(user, game) or not game.full_disk_path:
        return None
    feed = next((feed for feed in FEEDS.values() if feed.platform == game.library.platform), None)
    if feed is None or not _allowed(app, game.full_disk_path):
        return None
    root = game.full_disk_path
    for item in _files(game, feed.suffixes):
        if item.relative == relative:
            return (os.path.dirname(root) if os.path.isfile(root) else root), item.path
    return None


# -- the lists ---------------------------------------------------------------

def _url(base: str, item: Item) -> str:
    return f'{base}/files/{item.game.uuid}/{quote(item.relative)}'


def content_id(path: str) -> str:
    """A PlayStation package's own id, which its header keeps at byte 0x30."""
    try:
        with open(path, 'rb') as handle:
            head = handle.read(0x54)
    except OSError:
        return ''
    if head[:4] != b'\x7fPKG':
        return ''
    text = head[0x30:0x54].split(b'\0')[0].decode('ascii', 'replace')
    return text if re.fullmatch(r'[A-Z]{2}\d{4}-[A-Z0-9]{9}_\d{2}-[A-Z0-9_]{16}', text) else ''


def _part(relative: str) -> str:
    """'update', 'dlc' or '' from the folder or file name."""
    text = relative.lower()
    if re.search(r'(^|[\W_])(updates?|patch(es)?)([\W_]|$)', text):
        return 'update'
    return 'dlc' if re.search(r'(^|[\W_])(dlcs?|add-?ons?)([\W_]|$)', text) else ''


def _title(item: Item, several: bool) -> str:
    name = item.game.name
    if several:
        name = f'{name} - {os.path.splitext(os.path.basename(item.relative))[0]}'
    return ' '.join(name.replace(',', ' ').split())


_REGIONS = {'U': 'US', 'E': 'EU', 'J': 'JP', 'H': 'ASIA', 'K': 'ASIA'}


def render(key: str, found: list[Item], base: str) -> dict | str:
    """The list for one console. ``base`` is the address up to and with the password."""
    if key == 'switch':
        return {'files': [{'url': _url(base, item), 'size': item.size} for item in found],
                'success': f'Oneirodex: {len(found)} files'}
    per_game: dict[str, int] = {}
    for item in found:
        per_game[item.game.uuid] = per_game.get(item.game.uuid, 0) + 1
    lines = []
    if key == 'psvita':
        lines.append('Title ID\tRegion\tName\tPKG direct link\tzRIF\tContent ID\tLast Modification Date'
                     '\tOriginal Name\tFile Size\tSHA256\tRequired FW')
    elif key == 'psp_on_vita':
        lines.append('Title ID\tRegion\tType\tName\tPKG direct link\tContent ID\tLast Modification Date'
                     '\tRAP\tDownload .RAP file\tFile Size\tSHA256')
    for item in found:
        pkg_id = content_id(item.path)
        name, url = _title(item, per_game[item.game.uuid] > 1), _url(base, item)
        region, title_id = _REGIONS.get(pkg_id[:1], ''), pkg_id[7:16]
        changed = datetime.fromtimestamp(item.modified, tz=timezone.utc).strftime('%Y-%m-%d %H:%M:%S')
        if key in ('ps3', 'psp'):
            kind = {'update': 6, 'dlc': 2}.get(_part(item.relative), 1)
            row = [pkg_id, kind, name, FEEDS[key].label, '', url, item.size, '']
        elif key == 'psvita':
            row = [title_id, region, name, url, '', pkg_id, changed, '', item.size, '', '']
        else:
            row = [title_id, region, 'PSP', name, url, pkg_id, changed, '', '', item.size, '']
        lines.append((',' if key in ('ps3', 'psp') else '\t').join(str(value) for value in row))
    return '\n'.join(lines) + '\n'
