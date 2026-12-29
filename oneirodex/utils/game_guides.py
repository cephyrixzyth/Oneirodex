"""Walkthroughs kept with a game: PDF, EPUB, comic archives, text and Markdown files.

A file lives at ``<library>/guides/<game>/<random name>``, which is never served
from a static address. What a file is follows from its first bytes, not from
the name it was sent with.
"""
from __future__ import annotations

import io
import math
import os
import re
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select

from oneirodex.models import GameGuide, UserGuidePlace
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import guide_books

MAX_BYTES = 64 * 1024 * 1024
# A text is read whole into the page; the largest FAQs are around 2 MB.
MAX_TEXT_BYTES = 8 * 1024 * 1024
MAX_PER_GAME = 50
MAX_BOOKMARKS = 100
_EXTENSIONS = {'pdf': '.pdf', 'epub': '.epub', 'comic': '.cbz'}
_UUID = re.compile(r'[0-9a-fA-F-]{36}')


class GuideError(ValueError):
    pass


def _folder(game_uuid: str) -> Path:
    from oneirodex.utils.library_paths import PACKAGE_ROOT, library_dir

    if not _UUID.fullmatch(game_uuid):
        raise GuideError('Unknown game')
    return Path(library_dir(PACKAGE_ROOT)) / 'guides' / game_uuid


def file_path(guide: GameGuide) -> Path:
    return _folder(guide.game_uuid) / guide.file_name


def _decode(data: bytes) -> str:
    try:
        return data.decode('utf-8-sig')
    except UnicodeDecodeError:
        # Older FAQs are Windows or DOS text. cp1252 leaves a few bytes undefined.
        return data.decode('cp1252', errors='replace')


def _kind(name: str, data: bytes) -> str:
    # The PDF header may be preceded by up to a kilobyte of anything.
    if b'%PDF-' in data[:1024]:
        return 'pdf'
    if data[:4] == b'PK\x03\x04':
        kind = guide_books.kind_of(io.BytesIO(data))
        if kind:
            return kind
    if len(data) > MAX_TEXT_BYTES:
        raise GuideError('A text walkthrough can be at most 8 MB')
    if b'\0' in data:
        raise GuideError('Only PDF, EPUB, CBZ, text and Markdown files can be read here')
    return 'markdown' if name.lower().endswith(('.md', '.markdown')) else 'text'


def _title(name: str) -> str:
    stem = Path(name.replace('\\', '/')).name
    stem = re.sub(r'\.(pdf|epub|cbz|zip|txt|text|md|markdown|nfo|faq)$', '', stem, flags=re.I)
    stem = ''.join(char for char in stem.replace('_', ' ') if char.isprintable())
    return ' '.join(stem.split())[:160] or 'Walkthrough'


def _row(guide: GameGuide, place: float | None, bookmarks: list | None = None) -> dict:
    return {
        'id': guide.id, 'title': guide.title, 'kind': guide.kind, 'size_bytes': guide.size_bytes,
        'place': place, 'bookmarks': bookmarks or [],
    }


def list_guides(user, game_uuid: str) -> list[dict]:
    rows = db.session.execute(
        select(GameGuide, UserGuidePlace.place, UserGuidePlace.bookmarks)
        .outerjoin(UserGuidePlace, (UserGuidePlace.guide_id == GameGuide.id)
                   & (UserGuidePlace.user_id == user.id))
        .where(GameGuide.game_uuid == game_uuid).order_by(GameGuide.title, GameGuide.id)).all()
    return [_row(guide, place, bookmarks) for guide, place, bookmarks in rows]


def find(game_uuid: str, guide_id) -> GameGuide:
    try:
        guide = db.session.get(GameGuide, int(guide_id))
    except (TypeError, ValueError):
        guide = None
    if guide is None or guide.game_uuid != game_uuid:
        raise LookupError('Walkthrough not found')
    return guide


def add(game_uuid: str, name: str, data: bytes) -> dict:
    if not data:
        raise GuideError('The file is empty')
    if len(data) > MAX_BYTES:
        raise GuideError('A walkthrough can be at most 64 MB')
    kind = _kind(name, data)
    held = db.session.execute(select(GameGuide.id).where(GameGuide.game_uuid == game_uuid)).all()
    if len(held) >= MAX_PER_GAME:
        raise GuideError(f'A game can keep at most {MAX_PER_GAME} walkthroughs')
    guide = GameGuide(game_uuid=game_uuid, title=_title(name), kind=kind, size_bytes=len(data),
                      file_name=uuid.uuid4().hex + _EXTENSIONS.get(kind, '.txt'))
    path = file_path(guide)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    try:
        db.session.add(guide)
        db.session.commit()
    except Exception:
        db.session.rollback()
        path.unlink(missing_ok=True)
        raise
    return _row(guide, None)


def rename(guide: GameGuide, title) -> dict:
    title = ' '.join(str(title or '').split())[:160]
    if not title:
        raise GuideError('Give the walkthrough a name')
    guide.title = title
    db.session.commit()
    return _row(guide, None)


def remove(guide: GameGuide) -> None:
    path = file_path(guide)
    db.session.delete(guide)
    db.session.commit()
    path.unlink(missing_ok=True)


def read_text(guide: GameGuide) -> str:
    return _decode(file_path(guide).read_bytes())


def _place(guide: GameGuide, place) -> float:
    try:
        place = float(place)
    except (TypeError, ValueError):
        raise GuideError('The place must be a number') from None
    if not math.isfinite(place):
        raise GuideError('The place must be a number')
    if guide.kind in ('pdf', 'comic'):
        return min(max(1, int(place)), 100_000)
    # A book counts chapters from 0, with how far down the chapter after the point.
    return min(max(0.0, place), float(guide_books.MAX_CHAPTERS) if guide.kind == 'epub' else 1.0)


def set_place(user, guide: GameGuide, place) -> float:
    place = _place(guide, place)
    # merge, so two tabs saving at once do not both insert.
    db.session.merge(UserGuidePlace(user_id=user.id, guide_id=guide.id, place=place,
                                    updated_at=datetime.now(timezone.utc)))
    db.session.commit()
    return place


def set_bookmarks(user, guide: GameGuide, rows) -> list[dict]:
    if not isinstance(rows, list) or len(rows) > MAX_BOOKMARKS:
        raise GuideError(f'Keep at most {MAX_BOOKMARKS} bookmarks')
    kept = {}
    for row in rows:
        if not isinstance(row, dict):
            raise GuideError('A bookmark needs a place')
        place = _place(guide, row.get('place'))
        kept[place] = {'place': place, 'label': ' '.join(str(row.get('label') or '').split())[:120]}
    marks = [kept[place] for place in sorted(kept)]
    db.session.merge(UserGuidePlace(user_id=user.id, guide_id=guide.id, bookmarks=marks))
    db.session.commit()
    return marks


def forget_game(game_uuid: str) -> None:
    """Drop a deleted game's files; its rows went with the game."""
    try:
        folder = _folder(game_uuid)
    except GuideError:
        return
    if os.path.isdir(folder):
        shutil.rmtree(folder, ignore_errors=True)
