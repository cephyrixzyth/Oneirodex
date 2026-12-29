"""The library as a shelf in Jellyfin, Emby or Kodi.

Those programs show folders of films. For every game this writes one: the
cover, a backdrop, the description in the NFO file they all read, and a few
seconds of video that shows the cover and says where to play. The folder is
Oneirodex's own: it only starts in an empty one, keeps a list of what it wrote,
and touches nothing else.
"""
from __future__ import annotations

import hashlib
import io
import json
import logging
import os
import re
import struct
import threading
from pathlib import Path
from xml.etree import ElementTree

from sqlalchemy import select
from sqlalchemy.orm import joinedload, selectinload

from oneirodex.models import Game, Image, Library
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.periodic_worker import PeriodicWorker

logger = logging.getLogger(__name__)

SETTINGS_KEY = 'mediaShelf'
LIST_FILE = '.oneirodex-shelf.json'
#: Raise it when the files are made differently, so all of them are made again.
VERSION = 1
POLL_SECONDS = 3600
CARD = (1280, 720)
CARD_SECONDS = 10
_busy = threading.Lock()


class ShelfError(ValueError):
    pass


def folder() -> Path:
    return Path((os.getenv('MEDIA_SHELF_DIR') or '/media-shelf').strip())


def load() -> dict:
    from oneirodex.utils.global_settings import global_settings_row

    row = global_settings_row()
    stored = (row.settings or {}).get(SETTINGS_KEY) if row else None
    stored = stored if isinstance(stored, dict) else {}
    chosen = stored.get('libraries')
    return {'enabled': stored.get('enabled') is True, 'libraries': chosen if isinstance(chosen, list) else []}


def summary() -> dict:
    root = folder()
    listed = _read_list(root) or {}
    return {**load(), 'folder': str(root), 'set_up': root.is_dir() and os.access(root, os.W_OK),
            'games': len(listed.get('games') or {}),
            'choices': [{'uuid': uuid, 'name': name} for uuid, name in db.session.execute(
                select(Library.uuid, Library.name).order_by(Library.name))]}


def save(body: dict) -> dict:
    from oneirodex.utils.global_settings import global_settings_row_or_create

    known = set(db.session.execute(select(Library.uuid)).scalars())
    chosen = body.get('libraries') or []
    if not isinstance(chosen, list) or not all(uuid in known for uuid in chosen):
        raise ShelfError('Choose from the libraries on this server')
    row = global_settings_row_or_create()
    row.settings = {**(row.settings or {}), SETTINGS_KEY: {
        'enabled': body.get('enabled') is True, 'libraries': list(dict.fromkeys(chosen))}}
    db.session.commit()
    return summary()


# -- the list of what is ours ----------------------------------------------------

def _read_list(root: Path) -> dict | None:
    try:
        listed = json.loads((root / LIST_FILE).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None
    return listed if isinstance(listed, dict) and isinstance(listed.get('games'), dict) else None


def _write(path: Path, data: bytes) -> None:
    """Whole or not at all: the media server may be reading at that moment."""
    part = path.with_name(f'.{path.name}.part')
    part.write_bytes(data)
    os.replace(part, path)


def _open_list(root: Path) -> dict:
    if not root.is_dir():
        raise ShelfError(f'There is no folder at {root} in the container')
    listed = _read_list(root)
    if listed is None:
        if any(root.iterdir()):
            raise ShelfError(f'{root} already holds other files. Give the shelf an empty folder of its own.')
        listed = {'games': {}}
    return listed


# -- one game --------------------------------------------------------------------

def _safe(name: str) -> str:
    name = re.sub(r'[/\\:*?"<>|\x00-\x1f\x7f]', ' ', name)
    return re.sub(r'\s+', ' ', name).strip(' .')[:100].strip(' .') or 'Game'


def _clean(value) -> str:
    """Text without the control characters XML has no way to write."""
    return re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff\ud800-\udfff]', '', str(value or '')).strip()


def nfo(game: Game, system: str, address: str) -> bytes:
    from oneirodex.utils.age_ratings import strictest_age

    root = ElementTree.Element('movie')

    def add(tag: str, value) -> None:
        text = _clean(value)
        if text:
            ElementTree.SubElement(root, tag).text = text

    add('title', game.name)
    add('plot', '\n\n'.join(filter(None, [_clean(game.summary), f'{system}. Play it at {address}'])))
    if game.first_release_date:
        add('year', game.first_release_date.year)
        add('premiered', f'{game.first_release_date:%Y-%m-%d}')
    age = strictest_age(game.age_ratings or [])
    if age is not None:
        # A plain age is what a media server's parental control compares with.
        add('mpaa', age)
    if game.rating:
        add('rating', round(game.rating / 10, 1))
    for genre in sorted(genre.name for genre in game.genres):
        add('genre', genre)
    add('studio', game.developer.name if game.developer else None)
    add('tag', system)
    # The media server must not look a game up as if it were a film.
    add('lockdata', 'true')
    return b'<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n' + ElementTree.tostring(root, encoding='utf-8')


def _picture_file(image: Image | None, saved_in: str) -> Path | None:
    from oneirodex.utils.image_paths import image_path_under_save_dir

    path = image_path_under_save_dir(image.url, saved_in) if image is not None else None
    return path if path is not None and path.is_file() and not path.is_symlink() else None


def _open_picture(path: Path | None):
    from PIL import Image as Pictures

    if path is None:
        return None
    try:
        with Pictures.open(path, formats=('PNG', 'JPEG', 'WEBP', 'GIF')) as opened:
            return opened.convert('RGB')
    except Exception:  # noqa: BLE001 -- a broken picture is the same as none
        return None


def _jpeg(picture, quality: int = 85) -> bytes:
    out = io.BytesIO()
    picture.save(out, 'JPEG', quality=quality)
    return out.getvalue()


def _lines(draw, text: str, font, width: int, most: int) -> list[str]:
    lines = ['']
    for word in text.split():
        longer = f'{lines[-1]} {word}'.strip()
        if lines[-1] and draw.textlength(longer, font=font) > width:
            lines.append(word)
        else:
            lines[-1] = longer
    if len(lines) > most:
        lines = [*lines[:most - 1], f'{lines[most - 1]} …']
    return lines


def card(title: str, system: str, site: str, cover=None, behind=None):
    """The still picture the video shows. ``site`` is short: nobody types a long address from a TV."""
    from PIL import Image as Pictures
    from PIL import ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

    base = behind or cover
    if base is not None:
        canvas = ImageOps.fit(base, CARD).filter(ImageFilter.GaussianBlur(12))
        canvas = ImageEnhance.Brightness(canvas).enhance(0.3)
    else:
        canvas = Pictures.new('RGB', CARD, (16, 20, 30))
    left = 100
    if cover is not None:
        small = ImageOps.contain(cover, (420, 560))
        canvas.paste(small, (90, (CARD[1] - small.height) // 2))
        left = 90 + small.width + 60
    draw = ImageDraw.Draw(canvas)
    big, plain = ImageFont.load_default(58), ImageFont.load_default(30)
    width, top = CARD[0] - left - 70, 210
    for line in _lines(draw, title, big, width, 3):
        draw.text((left, top), line, font=big, fill='white')
        top += 72
    draw.text((left, top + 16), system, font=plain, fill=(200, 208, 220))
    top += 90
    for line in _lines(draw, f'Play it in {site}', plain, width, 3):
        draw.text((left, top), line, font=plain, fill='white')
        top += 42
    return canvas


def still_video(jpeg: bytes, size: tuple[int, int], seconds: int = CARD_SECONDS) -> bytes:
    """A video of one picture: an AVI with the JPEG in it twice, shown for half the time each."""
    frames, each = 2, seconds // 2
    width, height = size

    def chunk(name: bytes, data: bytes) -> bytes:
        return name + struct.pack('<I', len(data)) + data + b'\0' * (len(data) % 2)

    def group(name: bytes, data: bytes) -> bytes:
        return chunk(b'LIST', name + data)

    main = struct.pack('<14I', each * 1_000_000, len(jpeg), 0, 0x10, frames, 0, 1, len(jpeg), width, height, 0, 0, 0, 0)
    stream = struct.pack('<4s4sIHHIIIIIIII4H', b'vids', b'MJPG', 0, 0, 0, 0, each, 1, 0, frames, len(jpeg),
                         0xFFFFFFFF, 0, 0, 0, width, height)
    shape = struct.pack('<IiiHH4sIiiII', 40, width, height, 1, 24, b'MJPG', width * height * 3, 0, 0, 0, 0)
    head = group(b'hdrl', chunk(b'avih', main) + group(b'strl', chunk(b'strh', stream) + chunk(b'strf', shape)))
    frame = chunk(b'00dc', jpeg)
    index = b''.join(struct.pack('<4sIII', b'00dc', 0x10, 4 + at * len(frame), len(jpeg)) for at in range(frames))
    return chunk(b'RIFF', b'AVI ' + head + group(b'movi', frame * frames) + chunk(b'idx1', index))


def _files(game: Game, name: str, system: str, address: str, site: str, cover_file, back_file) -> dict[str, bytes]:
    cover, behind = _open_picture(cover_file), _open_picture(back_file)
    files = {'movie.nfo': nfo(game, system, address),
             f'{name}.avi': still_video(_jpeg(card(game.name, system, site, cover, behind), 80), CARD)}
    if cover is not None:
        files['poster.jpg'] = _jpeg(cover)
    if behind is not None:
        files['backdrop.jpg'] = _jpeg(behind)
    return files


def _drop(root: Path, entry: dict) -> None:
    """Remove a game's folder, but only the files this module put there."""
    name = str(entry.get('folder') or '')
    here = root / name
    if not name or os.path.basename(name) != name or name in ('.', '..') or here.is_symlink():
        return
    for file in entry.get('files') or []:
        if os.path.basename(str(file)) == file:
            (here / file).unlink(missing_ok=True)
    try:
        here.rmdir()
    except OSError:
        pass  # The media server keeps something of its own in it, or it is gone.


# -- all of them -----------------------------------------------------------------

def refresh() -> dict:
    """Bring the shelf in line with the library."""
    if not _busy.acquire(blocking=False):
        raise ShelfError('The shelf is being written right now. Try again in a minute.')
    try:
        return _refresh()
    finally:
        _busy.release()


def _pictures(uuids: list[str]) -> dict[str, dict[str, Image]]:
    found: dict[str, dict[str, Image]] = {}
    for image in db.session.execute(select(Image).where(
            Image.game_uuid.in_(uuids), Image.is_downloaded.is_(True),
            Image.image_type.in_(('cover', 'hero', 'fanart', 'screenshot'))).order_by(Image.id)).scalars():
        kind = 'cover' if image.image_type == 'cover' else 'behind'
        kept = found.setdefault(image.game_uuid, {})
        if kind not in kept or (kind == 'behind' and kept[kind].image_type == 'screenshot'
                                and image.image_type != 'screenshot'):
            kept[kind] = image
    return found


def _refresh() -> dict:
    from oneirodex.platform import LibraryPlatform
    from oneirodex.utils.library_paths import PACKAGE_ROOT, image_save_dir, library_dir
    from oneirodex.utils.public_origin import configured_site_url

    root, settings = folder(), load()
    listed = _open_list(root)
    before, now = listed['games'], {}
    saved_in, origin = image_save_dir(library_dir(PACKAGE_ROOT)), configured_site_url()
    query = select(Game).options(joinedload(Game.developer), selectinload(Game.genres), joinedload(Game.library))
    if settings['libraries']:
        query = query.where(Game.library_uuid.in_(settings['libraries']))
    ids = db.session.execute(query.with_only_columns(Game.id).order_by(Game.id)).scalars().all()
    if not ids and before:
        # An empty library is far more often a mistake than a wish.
        raise ShelfError('No games to show, so the shelf was left as it is')
    site = f'Oneirodex, {origin.split("://", 1)[1]}' if origin else 'Oneirodex'
    written = 0

    def keep_list() -> None:
        _write(root / LIST_FILE, json.dumps({'version': VERSION, 'games': {**before, **now}}).encode())

    for start in range(0, len(ids), 100):
        games = db.session.execute(query.where(Game.id.in_(ids[start:start + 100]))).unique().scalars().all()
        pictures = _pictures([game.uuid for game in games])
        for game in games:
            platform = game.library.platform if game.library else None
            system = platform.value if isinstance(platform, LibraryPlatform) else 'Game'
            year = f' ({game.first_release_date.year})' if game.first_release_date else ''
            name = f'{_safe(game.name)}{year}'
            address = f'{origin}/game_details/{game.uuid}' if origin else 'Oneirodex'
            kinds = pictures.get(game.uuid, {})
            cover, behind = (_picture_file(kinds.get(kind), saved_in) for kind in ('cover', 'behind'))
            mark = hashlib.sha256(b'\0'.join([str(VERSION).encode(), site.encode(), nfo(game, system, address), *(
                f'{path}:{path.stat().st_mtime_ns}'.encode() if path else b'' for path in (cover, behind))])).hexdigest()
            old = before.get(game.uuid)
            where = f'{name} [{game.uuid[:8]}]'
            if old and old.get('mark') == mark and old.get('folder') == where and (root / where / 'movie.nfo').is_file():
                now[game.uuid] = old
                continue
            files = _files(game, name, system, address, site, cover, behind)
            if old:
                _drop(root, old)
            here = root / where
            here.mkdir(exist_ok=True)
            for file, data in files.items():
                _write(here / file, data)
            now[game.uuid] = {'folder': where, 'mark': mark, 'files': sorted(files)}
            written += 1
        # Kept as it goes, so that a stop half way leaves nothing unaccounted for.
        keep_list()
    gone = [uuid for uuid in before if uuid not in now]
    for uuid in gone:
        _drop(root, before.pop(uuid))
    keep_list()
    return {'games': len(now), 'written': written, 'removed': len(gone)}


_worker = PeriodicWorker('oneirodex-media-shelf')


def start_media_shelf(app):
    def run_once():
        try:
            with app.app_context():
                if load()['enabled'] and folder().is_dir():
                    refresh()
        except ShelfError as exc:
            logger.warning('The media shelf was not written: %s', exc)
        except Exception as exc:  # noqa: BLE001 -- the next round tries again
            logger.warning('The media shelf was not written: %s', type(exc).__name__)

    return _worker.start(run_once, interval=POLL_SECONDS, delay=120)
