"""Pictures, clips, sounds, subtitles and 3D models a member puts on cabinets and in rooms.

They live at ``<library>/arcade/<random name>``, which is never served from a
static address. What a file is follows from its bytes, not from its name.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import struct
import time
import uuid
from io import BytesIO
from pathlib import Path

from sqlalchemy import func, select

from oneirodex.models import ArcadeFile
from oneirodex.runtime_native.db_session import native_db as db

MAX_BYTES = 64 * 1024 * 1024
MAX_PICTURE_BYTES = 12 * 1024 * 1024
MAX_FILES = 500
MAX_WORDS_BYTES = 2 * 1024 * 1024
#: One piece of a large file; a reverse proxy often allows no more than 100 MB at once.
PART_BYTES = 16 * 1024 * 1024
DAY = 86_400
MAX_PIXELS = 60_000_000
SIDE = 1024


class ArcadeError(ValueError):
    pass


def _limit(name: str, default: int, unit: int) -> int:
    raw = (os.getenv(name) or '').strip()
    return (int(raw) if raw.isdigit() and int(raw) > 0 else default) * unit


def max_clip_bytes() -> int:
    return _limit('ARCADE_CLIP_MAX_MB', 2048, 1024 * 1024)


def max_total_bytes() -> int:
    return _limit('ARCADE_FILES_MAX_GB', 4, 1024 ** 3)


def _folder() -> Path:
    from oneirodex.utils.library_paths import PACKAGE_ROOT, library_dir

    return Path(library_dir(PACKAGE_ROOT)) / 'arcade'


def path_of(row: ArcadeFile) -> Path:
    return _folder() / row.file_name


def _picture(raw: bytes) -> bytes:
    """A WebP that fits a cabinet, see-through parts kept: a bezel has a hole for the screen."""
    from PIL import Image, ImageOps

    if len(raw) > MAX_PICTURE_BYTES:
        raise ArcadeError('A picture can be at most 12 MB')
    try:
        with Image.open(BytesIO(raw), formats=('PNG', 'JPEG', 'WEBP')) as picture:
            if picture.width * picture.height > MAX_PIXELS:
                raise ArcadeError('That picture is too large')
            picture.draft('RGB', (SIDE, SIDE))
            small = ImageOps.exif_transpose(picture).convert('RGBA')
            small.thumbnail((SIDE, SIDE))
    except (OSError, SyntaxError, Image.DecompressionBombError):
        raise ArcadeError('That picture could not be read') from None
    # A fresh picture, so that nothing of the old file's details comes along.
    bare = Image.new('RGBA', small.size)
    bare.paste(small)
    out = BytesIO()
    bare.save(out, 'WEBP', quality=82)
    return out.getvalue()


def _kind(raw: bytes) -> tuple[str, str, str]:
    """(kind, media type, ending) from the first bytes."""
    if raw[:8] == b'\x89PNG\r\n\x1a\n' or raw[:3] == b'\xff\xd8\xff' or (raw[:4] == b'RIFF' and raw[8:12] == b'WEBP'):
        return 'picture', 'image/webp', '.webp'
    if raw[4:8] == b'ftyp':
        if raw[8:12] in (b'M4A ', b'M4B '):
            return 'sound', 'audio/mp4', '.m4a'
        return 'clip', 'video/mp4', '.mp4'
    if raw[:4] == b'\x1aE\xdf\xa3':
        return 'clip', 'video/webm', '.webm'
    if raw[:4] == b'OggS':
        return 'sound', 'audio/ogg', '.ogg'
    if raw[:4] == b'fLaC':
        return 'sound', 'audio/flac', '.flac'
    if raw[:4] == b'RIFF' and raw[8:12] == b'WAVE':
        return 'sound', 'audio/wav', '.wav'
    if raw[:3] == b'ID3' or (len(raw) > 2 and raw[0] == 0xFF and raw[1] & 0xE6 in (0xE2, 0xE4, 0xE6)):
        return 'sound', 'audio/mpeg', '.mp3'
    if raw[:4] == b'glTF':
        return 'model', 'model/gltf-binary', '.glb'
    raise ArcadeError('Use a PNG, JPEG or WebP picture, an MP4 or WebM clip, an MP3, M4A, OGG, FLAC or WAV sound, '
                      'SRT or VTT subtitles, or a GLB model')


def kind_of(raw: bytes) -> str:
    return _kind(raw)[0]


_TIMES = re.compile(r'(\d{1,2}):(\d\d):(\d\d)[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d\d):(\d\d)[,.](\d{1,3})')


def _words(raw: bytes) -> bytes:
    """Subtitles as WebVTT, whatever they came as."""
    if len(raw) > MAX_WORDS_BYTES:
        raise ArcadeError('Subtitles can be at most 2 MB')
    for coding in ('utf-8-sig', 'utf-16' if raw[:2] in (b'\xff\xfe', b'\xfe\xff') else 'cp1252', 'latin-1'):
        try:
            text = raw.decode(coding)
            break
        except UnicodeDecodeError:
            continue
    text = text.replace('\r\n', '\n').replace('\r', '\n').replace('\0', '')
    if text.lstrip().startswith('WEBVTT'):
        return text.lstrip().encode()

    def line(match: re.Match) -> str:
        a, b, c, d, e, f, g, h = match.groups()
        return f'{a:0>2}:{b}:{c}.{d:0<3} --> {e:0>2}:{f}:{g}.{h:0<3}'

    text, count = _TIMES.subn(line, text)
    if not count:
        raise ArcadeError('Those subtitles could not be read. Use SRT or VTT')
    return ('WEBVTT\n\n' + text).encode()


def _check_model(raw: bytes) -> None:
    """A GLB with everything inside: one that names addresses elsewhere would make browsers fetch them."""
    try:
        version, _size, length, what = struct.unpack('<IIII', raw[4:20])
        if version != 2 or what != 0x4E4F534A or length > len(raw) - 20:
            raise ValueError
        tree = json.loads(raw[20:20 + length])
        parts = [*(tree.get('buffers') or []), *(tree.get('images') or [])]
        if any('uri' in part and not str(part['uri']).startswith('data:') for part in parts):
            raise ArcadeError('That model keeps parts of it in other files. Export it as one GLB file')
        needs = set(tree.get('extensionsRequired') or [])
    except ArcadeError:
        raise
    except (struct.error, ValueError, AttributeError, TypeError):
        raise ArcadeError('That 3D model could not be read') from None
    if any('draco' in name.lower() or 'meshopt' in name.lower() or 'basisu' in name.lower() for name in needs):
        raise ArcadeError('That model is packed in a way the arcade cannot open. Export it without compression')


def _title(name: str) -> str:
    stem = re.sub(r'\.[A-Za-z0-9]{2,5}$', '', Path(name.replace('\\', '/')).name)
    stem = ''.join(char for char in stem.replace('_', ' ') if char.isprintable())
    return ' '.join(stem.split())[:120] or 'File'


def payload(row: ArcadeFile) -> dict:
    return {'id': row.id, 'kind': row.kind, 'title': row.title, 'size_bytes': row.size_bytes,
            'url': f'/api/arcade/files/{row.id}/content'}


def mine(user) -> list[dict]:
    rows = db.session.execute(
        select(ArcadeFile).filter_by(user_id=user.id).order_by(func.lower(ArcadeFile.title), ArcadeFile.id)
    ).scalars()
    return [payload(row) for row in rows]


def find(user, file_id: int) -> ArcadeFile:
    row = db.session.get(ArcadeFile, file_id)
    if row is None or row.user_id != user.id:
        raise LookupError('File not found')
    return row


def to_show(user, file_id: int) -> ArcadeFile:
    """A file of the member's own, or of the arcade they are visiting right now."""
    from oneirodex.utils import arcade_party
    from oneirodex.utils.library_acl import age_limit

    row = db.session.get(ArcadeFile, file_id)
    if row is None or (row.user_id != user.id and not arcade_party.is_guest_of(user, row.user_id)):
        raise LookupError('File not found')
    if row.user_id != user.id and row.kind == 'clip' and age_limit(user)[0] is not None:
        # Nobody has said from what age it is.
        raise LookupError('File not found')
    return row


def _sweep() -> None:
    """Files of members who are gone. New ones are left alone: their row may still be on its way."""
    known = set(db.session.execute(select(ArcadeFile.file_name)).scalars())
    for path in [*_folder().iterdir(), *_parts().glob('*')]:
        try:
            if path.is_file() and path.name not in known and path.stat().st_mtime < time.time() - DAY:
                path.unlink()
        except OSError:
            continue


def _room_for(user, size: int, files: int = 1) -> None:
    count, held = db.session.execute(
        select(func.count(ArcadeFile.id), func.coalesce(func.sum(ArcadeFile.size_bytes), 0))
        .filter_by(user_id=user.id)).one()
    if count + files > MAX_FILES or held + size > max_total_bytes():
        raise ArcadeError('Your arcade files are full. Delete some first')


def _keep(user, title: str, facts: tuple[str, str, str], fill) -> ArcadeFile:
    """``fill`` writes the file to the path it is given."""
    kind, media, ending = facts
    row = ArcadeFile(user_id=user.id, kind=kind, title=title, media_type=media, size_bytes=0,
                     file_name=uuid.uuid4().hex + ending)
    path = path_of(row)
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        fill(path)
        row.size_bytes = path.stat().st_size
        db.session.add(row)
        db.session.commit()
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return row


def add(user, name: str, raw: bytes) -> dict:
    if not raw:
        raise ArcadeError('The file is empty')
    if len(raw) > MAX_BYTES:
        raise ArcadeError('A file can be at most 64 MB')
    _room_for(user, len(raw))
    if name.lower().endswith(('.srt', '.vtt')):
        facts, raw = ('words', 'text/vtt', '.vtt'), _words(raw)
    else:
        facts = _kind(raw)
    if facts[0] == 'picture':
        raw = _picture(raw)
    elif facts[0] == 'model':
        _check_model(raw)
    row = _keep(user, _title(name), facts, lambda path: path.write_bytes(raw))
    _sweep()
    return payload(row)


# -- large files, in pieces ------------------------------------------------------

def _parts() -> Path:
    return _folder() / 'parts'


_UPLOAD = re.compile(r'[0-9a-f]{32}')


def add_part(user, upload: str, at: int, raw: bytes) -> Path:
    """Puts the next piece of an upload behind the ones before it."""
    if not _UPLOAD.fullmatch(upload):
        raise ArcadeError('Unknown upload')
    path = _parts() / f'{user.id}-{upload}'
    path.parent.mkdir(parents=True, exist_ok=True)
    if at == 0:
        # One upload at a time: an unfinished one from before makes room.
        for old in path.parent.glob(f'{user.id}-*'):
            old.unlink(missing_ok=True)
    held = path.stat().st_size if path.exists() else 0
    if held != at:
        raise ArcadeError('A piece of the file got lost. Start again')
    if held + len(raw) > max_clip_bytes():
        path.unlink(missing_ok=True)
        raise ArcadeError(f'A clip can be at most {max_clip_bytes() // 1024 // 1024} MB')
    _room_for(user, held + len(raw))
    with path.open('ab') as handle:
        handle.write(raw)
    return path


def open_pack(user, path: Path) -> dict:
    from oneirodex.utils import arcade_packs

    try:
        return arcade_packs.open_pack(user, path)
    finally:
        path.unlink(missing_ok=True)


def finish(user, name: str, path: Path) -> dict:
    """The last piece has come. Only clips stay on disk all the way; anything else is small."""
    try:
        with path.open('rb') as handle:
            head = handle.read(16)
        if path.stat().st_size <= MAX_BYTES:
            return add(user, name, path.read_bytes())
        facts = _kind(head)
        if facts[0] != 'clip':
            raise ArcadeError('A file can be at most 64 MB, a clip more')
        row = _keep(user, _title(name), facts, lambda place: shutil.move(path, place))
    finally:
        path.unlink(missing_ok=True)
    _sweep()
    return payload(row)


def copies(user, rows: list[ArcadeFile]) -> dict[int, int]:
    """Files of somebody else as this member's own. Gives the new number of each."""
    rows = [row for row in rows if path_of(row).is_file()]
    if not rows:
        return {}
    _room_for(user, sum(row.size_bytes for row in rows), len(rows))
    return {row.id: _keep(user, row.title, (row.kind, row.media_type, Path(row.file_name).suffix),
                          lambda place, row=row: shutil.copyfile(path_of(row), place)).id for row in rows}


def rename(user, file_id: int, title) -> dict:
    row = find(user, file_id)
    if not isinstance(title, str) or not title.strip():
        raise ArcadeError('Give the file a name')
    row.title = ' '.join(title.split())[:120]
    db.session.commit()
    return payload(row)


def remove(user, file_id: int) -> None:
    row = find(user, file_id)
    path = path_of(row)
    db.session.delete(row)
    db.session.commit()
    path.unlink(missing_ok=True)
