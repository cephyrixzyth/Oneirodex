"""A member's notebook for a game: free text, a checklist, and the achievements they are working on."""
from __future__ import annotations

from sqlalchemy import select

from oneirodex.models import GameNotebook, User
from oneirodex.runtime_native.db_session import native_db as db

MAX_TEXT = 20_000
MAX_ITEMS = 200
MAX_ITEM = 300
MAX_PINS = 10


def _items(raw) -> list[dict]:
    if not isinstance(raw, list) or len(raw) > MAX_ITEMS:
        raise ValueError(f'A checklist holds up to {MAX_ITEMS} lines')
    items = []
    for row in raw:
        text = ' '.join(str(row.get('text') or '').split()) if isinstance(row, dict) else ''
        if not 1 <= len(text) <= MAX_ITEM:
            raise ValueError(f'A checklist line has 1 to {MAX_ITEM} characters')
        items.append({'text': text, 'done': row.get('done') is True})
    return items


def _pins(raw) -> list[int]:
    if not isinstance(raw, list) or any(isinstance(pin, bool) or not isinstance(pin, int) or pin < 1 for pin in raw):
        raise ValueError('pins must be a list of achievement numbers')
    pins = list(dict.fromkeys(raw))
    if len(pins) > MAX_PINS:
        raise ValueError(f'Pin up to {MAX_PINS} achievements a game')
    return pins


def view(user, game) -> dict:
    mine = db.session.get(GameNotebook, (user.id, game.uuid))
    shared = db.session.execute(
        select(GameNotebook, User.name).join(User, User.id == GameNotebook.user_id)
        .where(GameNotebook.game_uuid == game.uuid, GameNotebook.shared.is_(True), GameNotebook.user_id != user.id)
        .order_by(User.name)
    ).all()
    return {
        'text': mine.text if mine else '',
        'items': mine.items if mine else [],
        'pins': mine.pins if mine else [],
        'shared': bool(mine and mine.shared),
        'others': [{'name': name, 'text': row.text, 'items': row.items}
                   for row, name in shared if row.text or row.items],
    }


def save(user, game, body: dict) -> dict:
    """Changes only what ``body`` names, so ticking a line never rewrites the text."""
    changes = {}
    if 'text' in body:
        text = body['text']
        if not isinstance(text, str) or len(text) > MAX_TEXT:
            raise ValueError(f'Notes hold up to {MAX_TEXT} characters')
        changes['text'] = text.strip()
    if 'items' in body:
        changes['items'] = _items(body['items'])
    if 'pins' in body:
        changes['pins'] = _pins(body['pins'])
    if 'shared' in body:
        changes['shared'] = body['shared'] is True
    # One writer at a time, so two first saves do not both insert.
    db.session.execute(select(User.id).where(User.id == user.id).with_for_update())
    row = db.session.get(GameNotebook, (user.id, game.uuid), populate_existing=True)
    if row is None:
        row = GameNotebook(user_id=user.id, game_uuid=game.uuid, text='', items=[], pins=[], shared=False)
        db.session.add(row)
    for name, value in changes.items():
        setattr(row, name, value)
    db.session.commit()
    return view(user, game)
