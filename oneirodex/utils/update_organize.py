"""Read-only planning for automatic update organization.

Phase 1 of ``docs/dev/update-organization.md``: find standalone update packages
in the Unmatched list, decide which game each belongs to, and run the safety
checks a move would need. Nothing here writes to disk or to the database; the
result is a plan for a person to read.

Inputs are plain values so the rules can be tested on temporary folders. All
paths in the result are relative to the library scan root.
"""

from __future__ import annotations

import difflib
import os
import re
from dataclasses import dataclass
from pathlib import Path

from oneirodex.utils.disk_rename import new_game_root, sanitize_fs_name
from oneirodex.utils.game_name_parse import (
    is_bare_update_package, looks_like_patch_package, parse_game_label, update_package_title,
)
from oneirodex.utils.security import is_safe_path_strict
from oneirodex.utils.title_grouping import normalize_title

UNAMBIGUOUS = 'unambiguous'
NEW_GAME = 'new_game'
AMBIGUOUS = 'ambiguous'

# A fuzzy score this close to a game's name makes an item Ambiguous rather than
# No game: "Alan Wake 2" against "Alan Wake" must never get a new folder.
FUZZY_CLOSE = 0.85
_ARTICLES = {'the', 'a', 'an'}
# Update names that target a console build, which a PC library does not hold.
_CONSOLE_TOKENS = {'ps3', 'ps4', 'ps5', 'nsw', 'switch', 'xbox', 'xbla', 'x360', 'wiiu', 'vita'}


@dataclass(frozen=True)
class FolderRow:
    id: str
    folder_path: str


@dataclass(frozen=True)
class GameRow:
    uuid: str
    name: str
    full_disk_path: str | None


def title_key(value: str | None) -> str:
    """The matcher's name comparison: case, punctuation, Unicode, ``&``, leading article."""
    text = (value or '').replace('&', ' and ')
    tokens = normalize_title(text).split()
    if len(tokens) > 1 and tokens[0] in _ARTICLES:
        tokens = tokens[1:]
    return ' '.join(tokens)


def is_update_package(name: str) -> bool:
    return looks_like_patch_package(name) or is_bare_update_package(name)


def update_title(name: str) -> str:
    return (update_package_title(name) or parse_game_label(name).get('cleaned_name') or '').strip()


def _is_prefix(short: list[str], long: list[str]) -> bool:
    return 0 < len(short) < len(long) and long[: len(short)] == short


def classify(title: str, games: list[GameRow], *, pc_library: bool, raw_name: str = '') -> dict:
    """Which game an update belongs to: unambiguous, new game or ambiguous (with reason)."""
    key = title_key(title)
    if not key:
        return {'class': AMBIGUOUS, 'reason': 'No game title could be read from the folder name'}
    if pc_library and _CONSOLE_TOKENS & set(normalize_title(raw_name).split()):
        return {'class': AMBIGUOUS, 'reason': 'The update names a console platform this library does not hold'}
    exact = [game for game in games if title_key(game.name) == key]
    if len(exact) > 1:
        return {'class': AMBIGUOUS, 'reason': f'{len(exact)} games in this library have this name'}
    if exact:
        return {'class': UNAMBIGUOUS, 'game': exact[0]}
    tokens = key.split()
    for game in games:
        other = title_key(game.name).split()
        if _is_prefix(other, tokens) or _is_prefix(tokens, other):
            return {
                'class': AMBIGUOUS, 'game': game,
                'reason': f'Close to {game.name}, but a sequel number, edition or region differs',
            }
        if difflib.SequenceMatcher(None, key, ' '.join(other)).ratio() >= FUZZY_CLOSE:
            return {'class': AMBIGUOUS, 'game': game, 'reason': f'Similar to {game.name}, but not an exact match'}
    return {'class': NEW_GAME}


def _relative(path: Path, root: Path) -> str:
    try:
        return path.relative_to(root).as_posix()
    except ValueError:
        return path.name


def _symlink_below(path: Path, root: Path) -> bool:
    """True when any component of ``path`` below ``root`` is a symlink."""
    try:
        parts = path.relative_to(root).parts
    except ValueError:
        return True
    current = root
    for part in parts:
        current = current / part
        if current.is_symlink():
            return True
    return False


def _inside(path: Path, root: Path) -> bool:
    try:
        path.resolve(strict=False).relative_to(root.resolve(strict=False))
        return True
    except (OSError, ValueError):
        return False


def mount_read_only(path: Path) -> bool:
    """The mount's read-only flag where the OS reports one, otherwise a write check."""
    statvfs = getattr(os, 'statvfs', None)
    if statvfs is not None:
        try:
            if statvfs(path).f_flag & getattr(os, 'ST_RDONLY', 1):
                return True
        except OSError:
            return True
    return not os.access(path, os.W_OK | os.X_OK)


def _writable(path: Path) -> bool:
    return os.access(path, os.W_OK | os.X_OK)


def _listing(path: Path) -> set[str]:
    try:
        return {entry.name.casefold() for entry in path.iterdir()}
    except OSError:
        return set()


def _same_device(a: Path, b: Path) -> bool:
    try:
        return a.stat().st_dev == b.stat().st_dev
    except OSError:
        return False


def _nearest_existing(path: Path, root: Path) -> Path:
    current = path
    while current != root and not current.exists():
        current = current.parent
    return current


def build_library_plan(
    *,
    library_root: str | Path,
    scan_depth: int | None,
    update_folder_name: str,
    folders: list[FolderRow],
    games: list[GameRow],
    allowed_bases: list[str],
    pc_library: bool = True,
) -> dict:
    """Plan one library. Reads the disk; never changes it."""
    root = Path(library_root)
    if not root.is_dir():
        return {'available': False, 'read_only': False, 'items': [],
                'note': 'The library scan root is not available'}
    read_only = mount_read_only(root)
    update_dir = sanitize_fs_name(update_folder_name or 'updates')
    items = []
    for folder in folders:
        source = Path((folder.folder_path or '').strip())
        if not source.name or not is_update_package(source.name):
            continue
        title = update_title(source.name)
        result = classify(title, games, pc_library=pc_library, raw_name=source.name)
        game = result.get('game')
        item = {
            'id': folder.id,
            'folder_name': source.name,
            'source_relative': _relative(source, root),
            'title': title,
            'class': result['class'],
            'reason': result.get('reason'),
            'game_uuid': game.uuid if game else None,
            'game_name': game.name if game else None,
            'destination_relative': None,
            'creates_game_folder': False,
            'blocked': None,
        }
        if result['class'] != AMBIGUOUS:
            _preflight(item, source, root, game, title, update_dir, scan_depth, allowed_bases)
        items.append(item)
    _block_shared_destinations(items)
    if read_only:
        for item in items:
            if item['class'] != AMBIGUOUS and not item['blocked']:
                item['blocked'] = 'The library is mounted read-only'
    return {'available': True, 'read_only': read_only, 'items': items, 'note': None}


def _preflight(item, source, root, game, title, update_dir, scan_depth, allowed_bases):
    def block(reason):
        item['blocked'] = reason

    if not source.is_dir() or source.is_symlink():
        return block('The update folder is missing or is a link')
    safe, _ = is_safe_path_strict(str(source), allowed_bases)
    if not safe or not _inside(source, root) or _symlink_below(source, root):
        return block('The update folder is outside this library scan root')
    if game is not None:
        if not game.full_disk_path:
            return block('The game has no folder on disk')
        game_root = Path(game.full_disk_path)
        safe, _ = is_safe_path_strict(str(game_root), allowed_bases)
        if not safe or not game_root.is_dir() or not _inside(game_root, root) or _symlink_below(game_root, root):
            return block("The game's folder is unavailable or outside this library scan root")
        if _inside(source, game_root) or _inside(game_root, source):
            return block("The update folder and the game's folder overlap")
    else:
        folder_name = sanitize_fs_name(title)
        if not title or folder_name in {'.', '..', 'Untitled'}:
            return block('No usable folder name for a new game')
        game_root = new_game_root(root, folder_name, scan_depth=scan_depth)
        if folder_name.casefold() in _listing(game_root.parent):
            return block(f'A folder named {folder_name} already exists')
        item['creates_game_folder'] = True
        item['new_game_relative'] = _relative(game_root, root)
    updates_root = game_root / update_dir
    destination = updates_root / source.name
    item['destination_relative'] = _relative(destination, root)
    if not is_safe_path_strict(str(destination), allowed_bases)[0] or _symlink_below(updates_root, root):
        return block('The destination is outside the configured library paths')
    if source.name.casefold() in _listing(updates_root):
        return block('An update with this folder name is already there')
    if not _writable(source.parent):
        return block('The update folder cannot be moved: no write access')
    target_parent = _nearest_existing(updates_root, root)
    if not _writable(target_parent):
        return block('No write access where the update would go')
    if not _same_device(source.parent, target_parent):
        return block('The update and the game are on different disks')
    return None


def _block_shared_destinations(items):
    seen: dict[str, list[dict]] = {}
    for item in items:
        dest = item.get('destination_relative')
        if dest and not item['blocked']:
            seen.setdefault(dest.casefold(), []).append(item)
    for group in seen.values():
        if len(group) > 1:
            for item in group:
                item['blocked'] = 'Another update in this plan has the same destination'


def plan_counts(items: list[dict]) -> dict:
    counts = {UNAMBIGUOUS: 0, NEW_GAME: 0, AMBIGUOUS: 0, 'blocked': 0, 'ready': 0}
    for item in items:
        counts[item['class']] += 1
        if item['class'] == AMBIGUOUS:
            continue
        if item['blocked']:
            counts['blocked'] += 1
        else:
            counts['ready'] += 1
    return counts
