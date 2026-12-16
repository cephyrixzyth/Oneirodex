"""LaunchBox Games Database as a local, offline metadata source.

LaunchBox publishes its whole games database as one ``Metadata.zip`` (an XML
dump of games, alternate names and image file names). Oneirodex never scrapes
the LaunchBox site; the operator points ``LAUNCHBOX_METADATA_PATH`` at that
dump (the zip or the extracted ``Metadata.xml``), or opts in to a monthly
download with ``LAUNCHBOX_METADATA_DOWNLOAD=true``.

The dump is turned once into a small SQLite index beside the cache, keyed by
the dump's size and modified time, so each lookup is a local query: no API
key, no rate limit, and it works offline. It is strongest for console and
arcade titles, where the platform name narrows a title that exists on several
systems down to one row.

Like every enrichment source it fills descriptive fields only: description,
release date, developer, publisher, genres and a box-front cover. It never
renames a game or sets store ids.
"""

from __future__ import annotations

import logging
import os
import re
import sqlite3
import threading
import time
import zipfile
from contextlib import closing
from pathlib import Path
from typing import Any, Iterator
from xml.etree import ElementTree

logger = logging.getLogger(__name__)

LAUNCHBOX_METADATA_URL = 'https://gamesdb.launchbox-app.com/Metadata.zip'
LAUNCHBOX_IMAGE_URL = 'https://images.launchbox-app.com/{file}'
LAUNCHBOX_GAME_URL = 'https://gamesdb.launchbox-app.com/games/details/{id}'
INDEX_VERSION = 1
DOWNLOAD_MAX_AGE_SEC = 30 * 24 * 3600

# Oneirodex platform keys to LaunchBox platform names.
PLATFORM_NAMES: dict[str, tuple[str, ...]] = {
    'PCWIN': ('Windows',),
    'PCDOS': ('MS-DOS',),
    'MAC': ('Apple Mac OS',),
    'LINUX': ('Linux',),
    'NES': ('Nintendo Entertainment System',),
    'SNES': ('Super Nintendo Entertainment System',),
    'NGC': ('Nintendo GameCube',),
    'N64': ('Nintendo 64',),
    'GB': ('Nintendo Game Boy',),
    'GBA': ('Nintendo Game Boy Advance',),
    'GBC': ('Nintendo Game Boy Color',),
    'NDS': ('Nintendo DS',),
    'VB': ('Nintendo Virtual Boy',),
    'WII': ('Nintendo Wii',),
    'WII_U': ('Nintendo Wii U',),
    'N3DS': ('Nintendo 3DS',),
    'SWITCH': ('Nintendo Switch',),
    'POKE_MINI': ('Nintendo Pokemon Mini',),
    'GAME_WATCH': ('Nintendo Game & Watch',),
    'SEGA_MD': ('Sega Genesis', 'Sega Mega Drive'),
    'SEGA_MS': ('Sega Master System',),
    'SEGA_CD': ('Sega CD',),
    'SEGA_32X': ('Sega 32X',),
    'SEGA_GG': ('Sega Game Gear',),
    'SEGA_SATURN': ('Sega Saturn',),
    'SEGA_DC': ('Sega Dreamcast',),
    'SEGA_SG1000': ('Sega SG-1000',),
    'SEGA_PICO': ('Sega Pico',),
    'ATARI_2600': ('Atari 2600',),
    'ATARI_5200': ('Atari 5200',),
    'ATARI_7800': ('Atari 7800',),
    'LYNX': ('Atari Lynx',),
    'JAGUAR': ('Atari Jaguar',),
    'JAGUAR_CD': ('Atari Jaguar CD',),
    'ATARI_ST': ('Atari ST',),
    'ATARI_8BIT': ('Atari 800',),
    'PCE': ('NEC TurboGrafx-16',),
    'PCE_CD': ('NEC TurboGrafx-CD',),
    'SUPERGRAFX': ('PC Engine SuperGrafx',),
    'PCFX': ('NEC PC-FX',),
    'PC_98': ('NEC PC-9801',),
    'NGP': ('SNK Neo Geo Pocket',),
    'NGPC': ('SNK Neo Geo Pocket Color',),
    'NEOGEO': ('SNK Neo Geo AES',),
    'NEOGEO_CD': ('SNK Neo Geo CD',),
    'WS': ('WonderSwan',),
    'COLECO': ('ColecoVision',),
    'THREEDO': ('3DO Interactive Multiplayer',),
    'VECTREX': ('GCE Vectrex',),
    'INTV': ('Mattel Intellivision',),
    'CHAF': ('Fairchild Channel F',),
    'O2EM': ('Magnavox Odyssey 2',),
    'VICE_X64SC': ('Commodore 64',),
    'VICE_X128': ('Commodore 128',),
    'VICE_XVIC': ('Commodore VIC-20',),
    'VICE_XPLUS4': ('Commodore Plus 4',),
    'VICE_XPET': ('Commodore PET',),
    'AMIGA': ('Commodore Amiga',),
    'AMIGA_CD32': ('Commodore Amiga CD32',),
    'XBOX': ('Microsoft Xbox',),
    'X360': ('Microsoft Xbox 360',),
    'XONE': ('Microsoft Xbox One',),
    'XSX': ('Microsoft Xbox Series X/S',),
    'PSX': ('Sony Playstation',),
    'PS2': ('Sony Playstation 2',),
    'PS3': ('Sony Playstation 3',),
    'PS4': ('Sony Playstation 4',),
    'PS5': ('Sony Playstation 5',),
    'PSP': ('Sony PSP',),
    'PSVITA': ('Sony Playstation Vita',),
    'ARCADE': ('Arcade',),
    'CD_I': ('Philips CD-i',),
    'SUPERVISION': ('Watara Supervision',),
    'MSX': ('Microsoft MSX',),
    'ZX_SPECTRUM': ('Sinclair ZX Spectrum',),
    'CPC': ('Amstrad CPC',),
    'GX4000': ('Amstrad GX4000',),
    'APPLE_II': ('Apple II',),
    'X68000': ('Sharp X68000',),
    'BBC_MICRO': ('BBC Microcomputer System',),
}

# Preferred box art, best first. Regions outside this list rank last.
_COVER_TYPES = ('Box - Front', 'Box - Front - Reconstructed', 'Fanart - Box - Front')
_REGION_RANK = ('', 'North America', 'United States', 'World', 'Europe', 'United Kingdom', 'Japan')

_build_lock = threading.Lock()


def normalize_name(value: str | None) -> str:
    return ' '.join(re.sub(r'[^0-9a-z]+', ' ', (value or '').casefold()).split())


def _cache_dir() -> Path:
    override = (os.getenv('LAUNCHBOX_CACHE_DIR') or '').strip()
    if override:
        return Path(override)
    from oneirodex.utils.library_paths import library_dir

    return Path(library_dir()) / 'launchbox'


def _download_enabled() -> bool:
    return (os.getenv('LAUNCHBOX_METADATA_DOWNLOAD') or '').strip().lower() in {'1', 'true', 'yes', 'on'}


def metadata_source_path() -> Path | None:
    """The dump to index: the operator's file, else a downloaded copy."""
    configured = (os.getenv('LAUNCHBOX_METADATA_PATH') or '').strip()
    if configured:
        path = Path(configured)
        return path if path.is_file() else None
    downloaded = _cache_dir() / 'Metadata.zip'
    return downloaded if downloaded.is_file() else None


def is_configured() -> bool:
    return bool((os.getenv('LAUNCHBOX_METADATA_PATH') or '').strip()) or _download_enabled()


_DOWNLOAD_RETRY_SEC = 6 * 3600
_last_download_attempt = 0.0


def download_metadata(*, force: bool = False) -> Path | None:
    """Fetch ``Metadata.zip`` when downloads are on and the copy is old or missing."""
    global _last_download_attempt

    if not _download_enabled() or os.environ.get('PYTEST_CURRENT_TEST'):
        return None
    target = _cache_dir() / 'Metadata.zip'
    if not force and target.is_file() and time.time() - target.stat().st_mtime < DOWNLOAD_MAX_AGE_SEC:
        return target
    # Lookups call this for every scanned game; after a failed attempt wait
    # before trying the large download again.
    if not force and time.monotonic() - _last_download_attempt < _DOWNLOAD_RETRY_SEC and _last_download_attempt:
        return target if target.is_file() else None
    _last_download_attempt = time.monotonic()
    import requests

    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix('.zip.part')
    try:
        with requests.get(
            LAUNCHBOX_METADATA_URL,
            stream=True,
            timeout=60,
            headers={'User-Agent': 'Oneirodex/1.0 (self-hosted game library)'},
        ) as resp:
            resp.raise_for_status()
            with open(partial, 'wb') as handle:
                for chunk in resp.iter_content(chunk_size=1 << 20):
                    handle.write(chunk)
        os.replace(partial, target)
    except Exception as exc:  # noqa: BLE001
        logger.warning('LaunchBox metadata download failed: %s', exc)
        partial.unlink(missing_ok=True)
        return target if target.is_file() else None
    return target


def _open_xml(path: Path):
    if zipfile.is_zipfile(path):
        archive = zipfile.ZipFile(path)
        for info in archive.infolist():
            if info.filename.rsplit('/', 1)[-1].lower() == 'metadata.xml':
                return archive.open(info)
        archive.close()
        raise ValueError('Metadata.xml not found in LaunchBox archive')
    return open(path, 'rb')


def iter_records(stream) -> Iterator[tuple[str, dict[str, str]]]:
    """Yield ``(tag, fields)`` for each Game, GameAlternateName and GameImage."""
    wanted = {'Game', 'GameAlternateName', 'GameImage'}
    root = None
    for event, elem in ElementTree.iterparse(stream, events=('start', 'end')):
        if event == 'start':
            if root is None:
                root = elem
            continue
        if elem.tag in wanted:
            fields = {child.tag: (child.text or '').strip() for child in elem}
            yield elem.tag, fields
            # Drop the finished record from the root too: the dump holds
            # millions of records and the root would otherwise keep every one.
            if root is not None and elem is not root:
                root.clear()


def _index_path() -> Path:
    return _cache_dir() / 'launchbox-index.sqlite3'


def _source_stamp(path: Path) -> str:
    stat = path.stat()
    return f'{INDEX_VERSION}:{stat.st_size}:{int(stat.st_mtime)}'


def build_index(source: Path, target: Path) -> int:
    """Write the SQLite index for ``source``; returns the number of games."""
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix('.tmp')
    tmp.unlink(missing_ok=True)
    conn = sqlite3.connect(tmp)
    games = 0
    try:
        conn.executescript(
            """
            CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
            CREATE TABLE games (
                id TEXT PRIMARY KEY, name TEXT, platform TEXT, overview TEXT,
                release_date TEXT, developer TEXT, publisher TEXT, genres TEXT
            );
            CREATE TABLE names (norm TEXT, id TEXT);
            CREATE TABLE images (id TEXT, type TEXT, region TEXT, file TEXT);
            """
        )
        with _open_xml(source) as stream:
            for tag, row in iter_records(stream):
                game_id = row.get('DatabaseID') or ''
                if not game_id:
                    continue
                if tag == 'Game':
                    name = row.get('Name') or ''
                    if not name:
                        continue
                    release = (row.get('ReleaseDate') or '')[:10] or (row.get('ReleaseYear') or '')
                    conn.execute(
                        'INSERT OR REPLACE INTO games VALUES (?,?,?,?,?,?,?,?)',
                        (
                            game_id, name, row.get('Platform') or '', row.get('Overview') or '',
                            release, row.get('Developer') or '', row.get('Publisher') or '',
                            row.get('Genres') or '',
                        ),
                    )
                    conn.execute('INSERT INTO names VALUES (?,?)', (normalize_name(name), game_id))
                    games += 1
                elif tag == 'GameAlternateName':
                    alt = normalize_name(row.get('AlternateName'))
                    if alt:
                        conn.execute('INSERT INTO names VALUES (?,?)', (alt, game_id))
                elif tag == 'GameImage' and row.get('Type') in _COVER_TYPES and row.get('FileName'):
                    conn.execute(
                        'INSERT INTO images VALUES (?,?,?,?)',
                        (game_id, row['Type'], row.get('Region') or '', row['FileName']),
                    )
        conn.execute('CREATE INDEX names_norm ON names(norm)')
        conn.execute('CREATE INDEX images_id ON images(id)')
        conn.execute("INSERT INTO meta VALUES ('stamp', ?)", (_source_stamp(source),))
        conn.commit()
    finally:
        conn.close()
    os.replace(tmp, target)
    return games


#: Stamp of a dump whose index build failed. Parsing the dump takes minutes,
#: so a bad file is tried once, not once per scanned game.
_failed_stamp: str | None = None


def _ready_index() -> Path | None:
    """Path of an index matching the current dump, building it when needed."""
    global _failed_stamp

    configured = bool((os.getenv('LAUNCHBOX_METADATA_PATH') or '').strip())
    source = metadata_source_path()
    if not configured and _download_enabled():
        # Also refreshes a downloaded copy once it is a month old; a fresh
        # copy returns at once and a failed refresh keeps the old one.
        source = download_metadata() or source
    if source is None:
        return None
    target = _index_path()
    stamp = _source_stamp(source)
    with _build_lock:
        if stamp == _failed_stamp:
            return None
        if target.is_file():
            try:
                with closing(sqlite3.connect(f'file:{target}?mode=ro', uri=True)) as conn:
                    row = conn.execute("SELECT value FROM meta WHERE key='stamp'").fetchone()
                if row and row[0] == stamp:
                    return target
            except sqlite3.Error:
                pass
        try:
            count = build_index(source, target)
        except Exception as exc:  # noqa: BLE001
            logger.warning('LaunchBox index build failed for %s: %s', source, exc)
            _failed_stamp = stamp
            return None
        logger.info('LaunchBox index built: %d games from %s', count, source)
        return target


def _pick_cover(images: list[tuple[str, str, str]]) -> str | None:
    def rank(image: tuple[str, str, str]) -> tuple[int, int]:
        kind, region, _file = image
        type_rank = _COVER_TYPES.index(kind) if kind in _COVER_TYPES else len(_COVER_TYPES)
        region_rank = _REGION_RANK.index(region) if region in _REGION_RANK else len(_REGION_RANK)
        return type_rank, region_rank

    if not images:
        return None
    best = min(images, key=rank)
    return LAUNCHBOX_IMAGE_URL.format(file=best[2])


def _hit(name: str, row: tuple, images: list[tuple[str, str, str]]) -> dict[str, Any]:
    game_id, _name, platform, overview, release, developer, publisher, genres = row
    hit: dict[str, Any] = {
        'source': 'launchbox',
        'id': game_id,
        'launchbox_id': game_id,
        'name': name,
        'title': _name,
        'platform': platform,
        'url': LAUNCHBOX_GAME_URL.format(id=game_id),
    }
    if overview:
        hit['summary'] = overview
    if re.match(r'^\d{4}(-\d{2}-\d{2})?$', release or ''):
        hit['release_date'] = release
    if developer:
        hit['developer'] = developer.split(';')[0].strip()
    if publisher:
        hit['publisher'] = publisher.split(';')[0].strip()
    genre_list = [g.strip() for g in (genres or '').split(';') if g.strip()]
    if genre_list:
        hit['genres'] = genre_list[:6]
    cover = _pick_cover(images)
    if cover:
        hit['cover_url'] = cover
    return hit


def search_launchbox_games(game_name, limit=10, platform: str | None = None) -> list[dict]:
    """Exact-name LaunchBox hits for ``game_name``, narrowed to ``platform`` when known.

    The hit's ``name`` is the query itself (the match may be an alternate
    name), so the cascade's exact-title filter keeps it. Never raises.
    """
    name = re.sub(r'\s+', ' ', str(game_name or '')).strip()
    norm = normalize_name(name)
    if not norm or not is_configured():
        return []
    index = _ready_index()
    if index is None:
        return []
    try:
        limit = max(1, min(int(limit or 10), 25))
    except (TypeError, ValueError):
        limit = 10
    wanted_platforms = PLATFORM_NAMES.get((platform or '').strip().upper(), ())
    try:
        with closing(sqlite3.connect(f'file:{index}?mode=ro', uri=True)) as conn:
            rows = conn.execute(
                'SELECT DISTINCT g.id, g.name, g.platform, g.overview, g.release_date, '
                'g.developer, g.publisher, g.genres FROM names n JOIN games g ON g.id = n.id '
                'WHERE n.norm = ? LIMIT 200',
                (norm,),
            ).fetchall()
            if wanted_platforms:
                folded = {p.casefold() for p in wanted_platforms}
                rows = [row for row in rows if (row[2] or '').casefold() in folded]
            hits = []
            for row in rows[:limit]:
                images = conn.execute(
                    'SELECT type, region, file FROM images WHERE id = ?', (row[0],)
                ).fetchall()
                hits.append(_hit(name, row, images))
    except sqlite3.Error as exc:
        logger.warning('LaunchBox lookup failed for %r: %s', name, exc)
        return []
    return hits


def launchbox_identify_hit(names, platform: str | None) -> dict | None:
    """One LaunchBox game every given name points at, on the library's system.

    Identify rule (stricter than enrichment): the platform must be one this
    module maps, each name is matched exactly (normalized, alternate names
    included) on that platform, and all of the hits must be the same LaunchBox
    game. Several games under one name, or names that disagree, are a miss.
    """
    if not PLATFORM_NAMES.get((platform or '').strip().upper()):
        return None
    if not is_configured():
        return None
    try:
        from oneirodex.utils.metadata_providers import resolve_metadata_providers

        if resolve_metadata_providers().get('launchbox') is False:
            return None
    except Exception:  # noqa: BLE001 -- a settings hiccup keeps the default (on)
        pass
    found: dict | None = None
    for name in names or ():
        if not (name or '').strip():
            continue
        hits = search_launchbox_games(name, limit=5, platform=platform)
        ids = {hit.get('launchbox_id') for hit in hits}
        if len(ids) > 1:
            return None
        if not hits:
            continue
        if found is not None and found.get('launchbox_id') != hits[0].get('launchbox_id'):
            return None
        found = found or hits[0]
    return found
