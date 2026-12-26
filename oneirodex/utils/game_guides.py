"""Walkthroughs kept with a game: PDF, text and Markdown files.

A file lives at ``<library>/guides/<game>/<random name>``, which is never served
from a static address. What a file is follows from its first bytes, not from
the name it was sent with.
"""
from __future__ import annotations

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

MAX_BYTES = 64 * 1024 * 1024
# A text is read whole into the page; the largest FAQs are around 2 MB.
MAX_TEXT_BYTES = 8 * 1024 * 1024
MAX_PER_GAME = 50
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
    if len(data) > MAX_TEXT_BYTES:
        raise GuideError('A text walkthrough can be at most 8 MB')
    if b'\0' in data:
        raise GuideError('Only PDF, text and Markdown files can be read here')
    return 'markdown' if name.lower().endswith(('.md', '.markdown')) else 'text'


def _title(name: str) -> str:
    stem = Path(name.replace('\\', '/')).name
    stem = re.sub(r'\.(pdf|txt|text|md|markdown|nfo|faq)$', '', stem, flags=re.I)
    stem = ''.join(char for char in stem.replace('_', ' ') if char.isprintable())
    return ' '.join(stem.split())[:160] or 'Walkthrough'


def _row(guide: GameGuide, place: float | None) -> dict:
    return {
        'id': guide.id, 'title': guide.title, 'kind': guide.kind, 'size_bytes': guide.size_bytes,
        'place': place,
    }


def list_guides(user, game_uuid: str) -> list[dict]:
    rows = db.session.execute(
        select(GameGuide, UserGuidePlace.place)
        .outerjoin(UserGuidePlace, (UserGuidePlace.guide_id == GameGuide.id)
                   & (UserGuidePlace.user_id == user.id))
        .where(GameGuide.game_uuid == game_uuid).order_by(GameGuide.title, GameGuide.id)).all()
    return [_row(guide, place) for guide, place in rows]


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
                      file_name=uuid.uuid4().hex + ('.pdf' if kind == 'pdf' else '.txt'))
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


def set_place(user, guide: GameGuide, place) -> float:
    try:
        place = float(place)
    except (TypeError, ValueError):
        raise GuideError('The place must be a number') from None
    if not math.isfinite(place):
        raise GuideError('The place must be a number')
    place = min(max(1, int(place)), 100_000) if guide.kind == 'pdf' else min(max(0.0, place), 1.0)
    # merge, so two tabs saving at once do not both insert.
    db.session.merge(UserGuidePlace(user_id=user.id, guide_id=guide.id, place=place,
                                    updated_at=datetime.now(timezone.utc)))
    db.session.commit()
    return place


def forget_game(game_uuid: str) -> None:
    """Drop a deleted game's files; its rows went with the game."""
    try:
        folder = _folder(game_uuid)
    except GuideError:
        return
    if os.path.isdir(folder):
        shutil.rmtree(folder, ignore_errors=True)
