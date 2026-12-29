"""Pictures, clips and sounds a member puts on cabinets and in rooms.

They live at ``<library>/arcade/<random name>``, which is never served from a
static address. What a file is follows from its bytes, not from its name.
"""
from __future__ import annotations

import re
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
MAX_TOTAL_BYTES = 4 * 1024 * 1024 * 1024
MAX_PIXELS = 60_000_000
SIDE = 1024


class ArcadeError(ValueError):
    pass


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
    raise ArcadeError('Use a PNG, JPEG or WebP picture, an MP4 or WebM clip, or an MP3, M4A, OGG, FLAC or WAV sound')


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

    row = db.session.get(ArcadeFile, file_id)
    if row is None or (row.user_id != user.id and not arcade_party.is_guest_of(user, row.user_id)):
        raise LookupError('File not found')
    return row


def _sweep() -> None:
    """Files of members who are gone. New ones are left alone: their row may still be on its way."""
    known = set(db.session.execute(select(ArcadeFile.file_name)).scalars())
    for path in _folder().iterdir():
        try:
            if path.name not in known and path.stat().st_mtime < time.time() - 86_400:
                path.unlink()
        except OSError:
            continue


def add(user, name: str, raw: bytes) -> dict:
    if not raw:
        raise ArcadeError('The file is empty')
    if len(raw) > MAX_BYTES:
        raise ArcadeError('A file can be at most 64 MB')
    count, held = db.session.execute(
        select(func.count(ArcadeFile.id), func.coalesce(func.sum(ArcadeFile.size_bytes), 0))
        .filter_by(user_id=user.id)).one()
    if count >= MAX_FILES or held + len(raw) > MAX_TOTAL_BYTES:
        raise ArcadeError('Your arcade files are full. Delete some first')
    kind, media, ending = _kind(raw)
    if kind == 'picture':
        raw = _picture(raw)
    row = ArcadeFile(user_id=user.id, kind=kind, title=_title(name), media_type=media, size_bytes=len(raw),
                     file_name=uuid.uuid4().hex + ending)
    path = path_of(row)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(raw)
    db.session.add(row)
    try:
        db.session.commit()
    except Exception:
        path.unlink(missing_ok=True)
        raise
    _sweep()
    return payload(row)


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
