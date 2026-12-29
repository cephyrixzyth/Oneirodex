"""The library as the apps written for RomM read it.

There are ready-made apps for modified consoles, retro handhelds and phones that
browse a RomM server, download from it and keep battery saves in step. They ask
a small set of ``/api`` addresses. This module answers those questions from this
library, so the same apps work here: systems, games, collections, covers, the
files themselves and the battery save of a game.

It is off unless ``ENABLE_HANDHELD_APPS`` is true. An app signs in with a device
password made under Account, never with the account's own password.

Games and saves keep their own numbers. A system has no number here, so it gets
one from its name, and a file gets its game's number and its place in the game.
"""
from __future__ import annotations

import hashlib
import os
import re
import zlib
from dataclasses import dataclass
from datetime import timezone

from sqlalchemy import func, or_, select

from oneirodex.models import EmulatorSave, Game, GameCollection, GameCollectionItem, Library
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.db_session import native_db as db

#: The version of the interface the answers follow. Apps look at it to decide what to ask for.
INTERFACE_VERSION = '4.5.0'
TOKEN_PREFIX = 'rmm_'
SCOPES = ('me.read', 'platforms.read', 'roms.read', 'collections.read', 'assets.read', 'assets.write', 'devices.read')
MAX_PAGE = 5000
MAX_FILES = 500
FAVORITES_ID = 1_000_000_000

#: The names the apps know a system by. The first is the usual one.
_SLUGS = {
    'NES': 'nes', 'SNES': 'snes', 'N64': 'n64', 'NGC': 'ngc', 'WII': 'wii', 'WII_U': 'wiiu', 'SWITCH': 'switch',
    'GB': 'gb', 'GBC': 'gbc', 'GBA': 'gba', 'NDS': 'nds', 'N3DS': '3ds', 'VB': 'virtualboy',
    'POKE_MINI': 'pokemon-mini', 'GAME_WATCH': 'g-and-w', 'SEGA_MD': 'genesis', 'SEGA_MS': 'sms',
    'SEGA_CD': 'segacd', 'SEGA_32X': 'sega32', 'SEGA_GG': 'gamegear', 'SEGA_SATURN': 'saturn', 'SEGA_DC': 'dc',
    'SEGA_SG1000': 'sg1000', 'SEGA_PICO': 'sega-pico', 'PSX': 'psx', 'PS2': 'ps2', 'PS3': 'ps3', 'PS4': 'ps4--1',
    'PS5': 'ps5', 'PSP': 'psp', 'PSVITA': 'psvita', 'XBOX': 'xbox', 'X360': 'xbox360', 'ATARI_2600': 'atari2600',
    'ATARI_5200': 'atari5200', 'ATARI_7800': 'atari7800', 'ATARI_ST': 'atari-st', 'ATARI_8BIT': 'atari8bit',
    'LYNX': 'lynx', 'JAGUAR': 'jaguar', 'JAGUAR_CD': 'atari-jaguar-cd', 'PCE': 'tg16', 'PCE_CD': 'turbografx-cd',
    'SUPERGRAFX': 'supergrafx', 'PCFX': 'pc-fx', 'NGP': 'neo-geo-pocket', 'NGPC': 'neo-geo-pocket-color',
    'NEOGEO': 'neogeoaes', 'NEOGEO_CD': 'neo-geo-cd', 'WS': 'wonderswan', 'COLECO': 'colecovision',
    'THREEDO': '3do', 'VECTREX': 'vectrex', 'INTV': 'intellivision', 'O2EM': 'odyssey-2',
    'CHAF': 'fairchild-channel-f', 'VICE_X64SC': 'c64', 'VICE_X128': 'c128', 'VICE_XVIC': 'vic-20',
    'AMIGA': 'amiga', 'AMIGA_CD32': 'amiga-cd32', 'MSX': 'msx', 'ZX_SPECTRUM': 'zxs', 'CPC': 'acpc',
    'APPLE_II': 'appleii', 'X68000': 'sharp-x68000', 'PC_98': 'pc-9800-series', 'BBC_MICRO': 'bbcmicro',
    'CD_I': 'philips-cd-i', 'ARCADE': 'arcade', 'PCDOS': 'dos', 'PCWIN': 'win', 'MAC': 'mac',
}


def enabled() -> bool:
    return str(os.getenv('ENABLE_HANDHELD_APPS', '')).strip().lower() in ('1', 'true', 'yes', 'on')


# -- signing in ---------------------------------------------------------------

def token_for(password: str) -> str:
    """The device password in the shape of a token the apps accept."""
    return TOKEN_PREFIX + password.encode('ascii').hex().ljust(64, '0')


def password_from(token: str) -> str | None:
    """The device password inside ``token``, or None when it is not one of these."""
    if not re.fullmatch(TOKEN_PREFIX + r'[0-9a-f]{64}', token):
        return None
    try:
        return bytes.fromhex(token[len(TOKEN_PREFIX):]).rstrip(b'\0').decode('ascii')
    except UnicodeDecodeError:
        return None


# -- systems ------------------------------------------------------------------

def platform_id(platform: LibraryPlatform) -> int:
    return zlib.crc32(platform.name.encode()) % 900_000 + 1


def slug_of(platform: LibraryPlatform) -> str:
    return _SLUGS.get(platform.name) or platform.name.lower().replace('_', '-')


def _platform(number) -> LibraryPlatform | None:
    return next((item for item in LibraryPlatform if str(platform_id(item)) == str(number)), None)


def stamp(value) -> str:
    if value is None:
        return '1970-01-01T00:00:00+00:00'
    return (value if value.tzinfo else value.replace(tzinfo=timezone.utc)).isoformat()


def _platform_row(platform: LibraryPlatform, count: int, size: int, changed) -> dict:
    slug = slug_of(platform)
    unknown = {key: None for key in (
        'igdb_id', 'sgdb_id', 'moby_id', 'launchbox_id', 'ss_id', 'ra_id', 'hasheous_id', 'tgdb_id', 'flashpoint_id',
        'igdb_slug', 'moby_slug', 'hltb_slug', 'custom_name', 'category', 'generation', 'family_name', 'family_slug',
        'url')}
    return {
        **unknown, 'id': platform_id(platform), 'slug': slug, 'fs_slug': slug, 'name': platform.value,
        'display_name': platform.value, 'rom_count': count, 'fs_size_bytes': size, 'url_logo': '', 'firmware': [],
        'aspect_ratio': '2 / 3', 'is_identified': True, 'is_unidentified': False, 'missing_from_fs': False,
        'created_at': stamp(changed), 'updated_at': stamp(changed),
    }


def _games(user):
    """Every game this member may see that has something on disk."""
    from oneirodex.utils.library_acl import apply_game_access_filters

    return apply_game_access_filters(
        select(Game).join(Library, Library.uuid == Game.library_uuid)
        .where(Game.full_disk_path.isnot(None), Game.full_disk_path != ''), user)


def platforms(user) -> list[dict]:
    seen = _games(user).with_only_columns(
        Library.platform, func.count(Game.id), func.coalesce(func.sum(Game.size), 0), func.max(Game.last_updated),
    ).group_by(Library.platform).order_by(None)
    rows = [_platform_row(name, count, int(size), changed)
            for name, count, size, changed in db.session.execute(seen)]
    return sorted(rows, key=lambda row: row['name'].casefold())


def platform(user, number) -> dict | None:
    return next((row for row in platforms(user) if str(row['id']) == str(number)), None)


# -- games --------------------------------------------------------------------

@dataclass(frozen=True)
class GameFile:
    path: str
    relative: str
    size: int


def base_of(game: Game) -> str:
    """The folder every file of the game must stay in."""
    root = game.full_disk_path or ''
    return os.path.dirname(root) if os.path.isfile(root) else root


def allowed(app, game: Game) -> bool:
    from oneirodex.utils.security import get_allowed_base_directories, is_safe_path

    bases = get_allowed_base_directories(app)
    return bool(bases and game.full_disk_path and is_safe_path(os.path.realpath(game.full_disk_path), bases)[0])


def files_of(game: Game) -> list[GameFile]:
    from oneirodex.runtime_native.download_mutations import base_download_exclusions
    from oneirodex.utils.zipstream import _iter_folder_files

    root = game.full_disk_path or ''
    if os.path.isfile(root):
        paths = [root]
    else:
        paths = []
        for path in _iter_folder_files(root, base_download_exclusions()):
            paths.append(path)
            if len(paths) >= MAX_FILES:
                break
    base, found = base_of(game), []
    for path in sorted(paths):
        try:
            found.append(GameFile(path, os.path.relpath(path, base).replace(os.sep, '/'), os.stat(path).st_size))
        except OSError:
            continue
    return found


def _split(name: str) -> tuple[str, str]:
    stem, dot, extension = name.rpartition('.')
    return (stem, extension) if dot and 0 < len(extension) <= 5 else (name, '')


def rom_name(game: Game, files: list[GameFile]) -> str:
    if len(files) == 1:
        return os.path.basename(files[0].path)
    return os.path.basename((game.full_disk_path or '').rstrip('/\\')) or game.name


def _rom(game: Game, cover: str | None, favorites: set[str], base: str, *, detail: bool = False) -> dict:
    system = game.library.platform
    slug, files = slug_of(system), files_of(game)
    name = rom_name(game, files)
    stem, extension = _split(name)
    folder = f'roms/{slug}'
    size = sum(item.size for item in files) or int(game.size or 0)
    created, changed = stamp(game.date_created), stamp(game.last_updated or game.date_created)
    several, local = len(files) != 1, bool(cover and cover.startswith('/'))
    unknown = {key: None for key in (
        'sgdb_id', 'moby_id', 'ss_id', 'launchbox_id', 'hasheous_id', 'tgdb_id', 'flashpoint_id', 'gamelist_id',
        'youtube_video_id', 'platform_custom_name', 'path_manual', 'url_manual', 'revision', 'igdb_metadata',
        'moby_metadata', 'ss_metadata', 'launchbox_metadata', 'hasheous_metadata', 'merged_ra_metadata')}
    released = game.first_release_date
    if released is not None and released.tzinfo is None:
        released = released.replace(tzinfo=timezone.utc)
    row = {
        **unknown, 'id': game.id, 'igdb_id': game.igdb_id, 'ra_id': game.ra_game_id, 'hltb_id': game.hltb_id,
        'platform_id': platform_id(system), 'platform_slug': slug, 'platform_fs_slug': slug,
        'platform_display_name': system.value, 'fs_name': name,
        'fs_name_no_tags': re.sub(r'\s*[\(\[][^\)\]]*[\)\]]', '', stem).strip() or stem, 'fs_name_no_ext': stem,
        'fs_extension': extension, 'fs_path': folder, 'fs_size_bytes': size, 'full_path': f'{folder}/{name}',
        'name': game.name, 'slug': game.slug, 'summary': game.summary or '', 'alternative_names': [],
        'metadatum': {
            'rom_id': game.id, 'genres': [genre.name for genre in game.genres], 'franchises': [], 'collections': [],
            'companies': [item.name for item in (game.developer, game.publisher) if item],
            'game_modes': [mode.name for mode in game.game_modes], 'age_ratings': list(game.age_ratings or []),
            'first_release_date': int(released.timestamp() * 1000) if released else None,
            'average_rating': game.rating or None, 'player_count': '',
        },
        # A cover that is not kept here has only its own address.
        'path_cover_small': cover if local else '', 'path_cover_large': cover if local else '',
        'url_cover': base + cover if local else cover or '',
        'has_manual': False, 'is_identifying': False, 'is_identified': bool(game.igdb_id),
        'is_unidentified': not game.igdb_id, 'missing_from_fs': not files, 'regions': [], 'languages': [], 'tags': [],
        'crc_hash': game.file_crc or '', 'md5_hash': game.file_md5 or '', 'sha1_hash': game.file_sha1 or '',
        'multi': several, 'has_simple_single_file': not several, 'has_nested_single_file': False,
        'has_multiple_files': several, 'files': [
            {'id': file_id(game, place), 'rom_id': game.id, 'file_name': os.path.basename(item.path),
             'file_path': os.path.dirname(f'{folder}/{name}/{item.relative}') if several else folder,
             'full_path': f'{folder}/{name}/{item.relative}' if several else f'{folder}/{name}',
             'file_size_bytes': item.size, 'category': None, 'crc_hash': '', 'md5_hash': '', 'sha1_hash': '',
             'created_at': created, 'updated_at': changed, 'last_modified': changed}
            for place, item in enumerate(files)],
        'siblings': [], 'merged_screenshots': [], 'created_at': created, 'updated_at': changed,
        'rom_user': {'id': game.id, 'rom_id': game.id, 'is_main_sibling': True, 'backlogged': False,
                     'now_playing': False, 'hidden': False, 'rating': 0, 'difficulty': 0, 'completion': 0,
                     'status': None, 'last_played': None, 'favorite': game.uuid in favorites,
                     'created_at': created, 'updated_at': changed},
    }
    if detail:
        row.update(user_saves=[], user_states=[], user_screenshots=[], user_collections=[], user_notes=[])
    return row


def file_id(game: Game, place: int) -> int:
    return game.id * 1000 + place


_ORDER = {'name': func.lower(Game.name), 'fs_name': func.lower(Game.name), 'id': Game.id, 'created_at': Game.date_created,
          'updated_at': Game.last_updated, 'fs_size_bytes': Game.size}


def _number(value, default: int, top: int) -> int:
    try:
        return max(0, min(int(value), top))
    except (TypeError, ValueError):
        return default


def _favorites(user) -> set[str]:
    return {game.uuid for game in (user.favorites or [])}


def _collection_games(user, number: int):
    """The uuids in a collection this member may open, or None."""
    if number == FAVORITES_ID:
        return _favorites(user)
    row = db.session.get(GameCollection, number)
    if row is None or not (row.is_public or row.owner_user_id == user.id):
        return None
    return select(GameCollectionItem.game_uuid).where(GameCollectionItem.collection_id == number)


def roms(app, user, query, base: str) -> dict:
    """One page of games. ``query`` is the request's multi-value query."""
    from oneirodex.utils.cover_url import game_cover_urls

    limit, offset = _number(query.get('limit'), 50, MAX_PAGE), _number(query.get('offset'), 0, 10_000_000)
    wanted, empty = _games(user), {'items': [], 'total': 0, 'limit': limit, 'offset': offset}
    numbers = [*query.getlist('platform_ids'), *query.getlist('platform_id')]
    if numbers:
        systems = [item for item in map(_platform, numbers) if item]
        if not systems:
            return empty
        wanted = wanted.where(Library.platform.in_(systems))
    if query.get('collection_id'):
        inside = _collection_games(user, _number(query.get('collection_id'), 0, 2**31 - 1))
        if inside is None:
            return empty
        wanted = wanted.where(Game.uuid.in_(inside))
    if str(query.get('favorite') or '').lower() == 'true':
        wanted = wanted.where(Game.uuid.in_(_favorites(user)))
    term = ' '.join(str(query.get('search_term') or '').split())[:200]
    if term:
        wanted = wanted.where(or_(Game.name.icontains(term, autoescape=True),
                                  Game.full_disk_path.icontains(term, autoescape=True)))
    since = _moment(query.get('updated_after'))
    if since is not None:
        wanted = wanted.where(Game.last_updated >= since)
    total = int(db.session.execute(wanted.with_only_columns(func.count(Game.id)).order_by(None)).scalar_one())
    order = _ORDER.get(str(query.get('order_by') or ''), _ORDER['name'])
    order = order.desc() if str(query.get('order_dir') or '').lower() == 'desc' else order.asc()
    found = list(db.session.execute(wanted.order_by(order, Game.id).limit(limit).offset(offset)).scalars().unique())
    covers, favorites = game_cover_urls(found), _favorites(user)
    return {'items': [_rom(game, covers.get(game.uuid), favorites, base) for game in found if allowed(app, game)],
            'total': total, 'limit': limit, 'offset': offset, 'char_index': {}, 'rom_id_index': []}


def _moment(value):
    from datetime import datetime

    try:
        found = datetime.fromisoformat(str(value).replace('Z', '+00:00').replace(' ', '+'))
    except ValueError:
        return None
    return found.astimezone(timezone.utc).replace(tzinfo=None) if found.tzinfo else found


def game_by_number(app, user, number) -> Game | None:
    from oneirodex.utils.library_acl import user_can_access_game

    game = db.session.get(Game, int(number)) if 0 < int(number) < 2**31 else None
    if game is None or not user_can_access_game(user, game) or not allowed(app, game):
        return None
    return game


def rom(user, game: Game, base: str) -> dict:
    from oneirodex.utils.cover_url import game_cover_urls

    return _rom(game, game_cover_urls([game]).get(game.uuid), _favorites(user), base, detail=True)


# -- collections --------------------------------------------------------------

def collections(user) -> list[dict]:
    visible = {uuid: number for uuid, number in db.session.execute(
        _games(user).with_only_columns(Game.uuid, Game.id).order_by(None))}
    rows = [_collection(user, FAVORITES_ID, 'Favorites', '', _favorites(user), visible, None, favorite=True)]
    for item in db.session.execute(select(GameCollection).where(
            or_(GameCollection.is_public.is_(True), GameCollection.owner_user_id == user.id))
            .order_by(func.lower(GameCollection.name), GameCollection.id)).scalars():
        rows.append(_collection(user, item.id, item.name, item.description, [row.game_uuid for row in item.items],
                                visible, item.created_at, public=item.is_public))
    return rows


def _collection(user, number, name, description, uuids, visible, created, *, public=False, favorite=False) -> dict:
    ids = [visible[uuid] for uuid in uuids if uuid in visible]
    return {'id': number, 'name': name, 'description': description or '', 'rom_ids': ids, 'rom_count': len(ids),
            'type': 'collection', 'is_public': public, 'is_favorite': favorite, 'is_virtual': False, 'is_smart': False,
            'user_id': user.id, 'owner_username': user.name, 'user__username': user.name, 'url_cover': '',
            'path_cover_small': '', 'path_cover_large': '', 'path_covers_small': [], 'path_covers_large': [],
            'created_at': stamp(created), 'updated_at': stamp(created)}


# -- battery saves ------------------------------------------------------------

def _save(row: EmulatorSave, game: Game, *, hashed: bool) -> dict:
    from oneirodex.utils.emulator_saves import read_save_bytes

    stem = _split(os.path.basename((game.full_disk_path or '').rstrip('/\\')))[0] or game.name
    extension = _split(row.filename or '')[1] or 'srm'
    name, content_hash = f'{stem}.{extension}', None
    if hashed:
        try:
            content_hash = hashlib.md5(read_save_bytes(row), usedforsecurity=False).hexdigest()
        except (OSError, ValueError):
            content_hash = None
    folder = f'saves/{slug_of(game.library.platform)}'
    return {'id': row.id, 'rom_id': game.id, 'user_id': row.user_id, 'file_name': name, 'file_name_no_tags': stem,
            'file_name_no_ext': stem, 'file_extension': extension, 'file_path': folder, 'full_path': f'{folder}/{name}',
            'file_size_bytes': row.size_bytes, 'download_path': f'/api/saves/{row.id}/content', 'emulator': None,
            'slot': None, 'content_hash': content_hash, 'missing_from_fs': False, 'screenshot': None,
            'device_syncs': [], 'created_at': stamp(row.created_at), 'updated_at': stamp(row.updated_at)}


def saves(app, user, *, rom_id=None, system=None) -> list[dict]:
    from oneirodex.utils.emulator_saves import CLOUD_SRAM_SLOT

    wanted = (select(EmulatorSave, Game).join(Game, Game.uuid == EmulatorSave.game_uuid)
              .join(Library, Library.uuid == Game.library_uuid)
              .where(EmulatorSave.user_id == user.id, EmulatorSave.slot_name == CLOUD_SRAM_SLOT))
    if rom_id is not None:
        wanted = wanted.where(Game.id == _number(rom_id, 0, 2**31 - 1))
    if system is not None:
        wanted = wanted.where(Library.platform == (_platform(system) or LibraryPlatform.OTHER))
    return [_save(row, game, hashed=rom_id is not None)
            for row, game in db.session.execute(wanted.order_by(EmulatorSave.updated_at.desc()))
            if game_by_number(app, user, game.id)]


def save_by_number(app, user, number) -> tuple[EmulatorSave, Game] | None:
    row = db.session.get(EmulatorSave, int(number)) if 0 < int(number) < 2**31 else None
    if row is None or row.user_id != user.id:
        return None
    game = db.session.execute(select(Game).filter_by(uuid=row.game_uuid)).scalars().first()
    return (row, game) if game is not None and game_by_number(app, user, game.id) else None


def store(user, game: Game, name: str, data: bytes, device: str) -> dict:
    """Keep ``data`` as the game's battery save. The one it replaces stays in the history."""
    from io import BytesIO

    from werkzeug.datastructures import FileStorage

    from oneirodex.utils.emulator_saves import CLOUD_SRAM_SLOT, list_saves, read_save_bytes, store_save

    row = next((item for item in list_saves(user.id, game.uuid) if item.slot_name == CLOUD_SRAM_SLOT), None)
    try:
        same = row is not None and read_save_bytes(row) == data
    except (OSError, ValueError):
        same = False
    if not same:
        row = store_save(user_id=user.id, game_uuid=game.uuid, slot_name=CLOUD_SRAM_SLOT, device_name=device,
                         file_storage=FileStorage(stream=BytesIO(data), filename=name))
    return _save(row, game, hashed=True)
