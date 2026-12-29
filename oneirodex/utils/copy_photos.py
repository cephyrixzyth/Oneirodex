"""Pictures of a copy: its box, its label, a scratch."""
from __future__ import annotations

from io import BytesIO

from sqlalchemy import func, select

from oneirodex.models import CopyPhoto, UserGameCopy
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.game_copies import CopyError

MAX_PHOTOS = 8
MAX_PHOTO_BYTES = 12 * 1024 * 1024
MAX_PIXELS = 60_000_000
SIDE = 1600


def _web_picture(raw: bytes) -> bytes:
    """A WebP of a sensible size. Where and when it was taken is left behind."""
    from PIL import Image, ImageOps

    try:
        with Image.open(BytesIO(raw), formats=('PNG', 'JPEG', 'WEBP')) as picture:
            if picture.width * picture.height > MAX_PIXELS:
                raise CopyError('That picture is too large')
            picture.draft('RGB', (SIDE, SIDE))
            small = ImageOps.exif_transpose(picture).convert('RGB')
            small.thumbnail((SIDE, SIDE))
    except (OSError, SyntaxError, Image.DecompressionBombError):
        raise CopyError('A photo must be a JPEG, PNG or WebP picture') from None
    # A fresh picture, so that nothing of the old file's details comes along.
    bare = Image.new('RGB', small.size)
    bare.paste(small)
    out = BytesIO()
    bare.save(out, 'WEBP', quality=80)
    return out.getvalue()


def add(copy: UserGameCopy, raw: bytes) -> int:
    if not raw or len(raw) > MAX_PHOTO_BYTES:
        raise CopyError('A photo can be at most 12 MB')
    count = db.session.execute(select(func.count(CopyPhoto.id)).filter_by(copy_id=copy.id)).scalar_one()
    if count >= MAX_PHOTOS:
        raise CopyError(f'Keep at most {MAX_PHOTOS} photos of one copy')
    photo = CopyPhoto(copy_id=copy.id, data=_web_picture(raw))
    db.session.add(photo)
    db.session.commit()
    return photo.id


def find(user, copy_id: int, photo_id: int, *, own: bool = False) -> CopyPhoto:
    """A photo of this member's copy, or of one on the swap list they can see."""
    from oneirodex.utils.swaps import may_see

    photo = db.session.get(CopyPhoto, photo_id)
    copy = db.session.get(UserGameCopy, copy_id)
    if photo is None or copy is None or photo.copy_id != copy.id or not (
            copy.user_id == user.id or (not own and may_see(user, copy))):
        raise LookupError('Photo not found')
    return photo


def remove(user, copy_id: int, photo_id: int) -> None:
    db.session.delete(find(user, copy_id, photo_id, own=True))
    db.session.commit()
