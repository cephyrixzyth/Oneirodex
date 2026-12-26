"""Spare game keys the household shares.

Everyone sees which games there are keys for. The key itself is shown only to
whoever takes it, and to the member who put it there.
"""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import select, update

from oneirodex.models import SpareKey, User
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.secret_box import seal, unseal

STORES = ('Steam', 'GOG', 'Epic', 'EA', 'Ubisoft', 'Battle.net', 'Xbox', 'PlayStation', 'Nintendo', 'Itch.io', 'Other')
MAX_KEYS = 2000
_PURPOSE = 'spare-key'


class KeyShelfError(ValueError):
    pass


def _line(value, limit: int, label: str) -> str:
    text = ' '.join(str(value or '').split())
    if len(text) > limit:
        raise KeyShelfError(f'{label} can be at most {limit} characters')
    return text


def _is_admin(user) -> bool:
    from oneirodex.utils.role_catalog import normalize_role

    return normalize_role(getattr(user, 'role', None)) == 'admin'


def _row(key: SpareKey, user, names: dict[int, str]) -> dict:
    mine = key.added_by == user.id
    return {
        'id': key.id, 'title': key.title, 'store': key.store, 'note': key.note,
        'added_by': names.get(key.added_by), 'added_at': key.added_at.isoformat(),
        'taken': key.redeemed_at is not None,
        'taken_by': names.get(key.redeemed_by),
        'taken_at': key.redeemed_at.isoformat() if key.redeemed_at else None,
        'taken_by_me': key.redeemed_by == user.id,
        'can_show': mine or key.redeemed_by == user.id,
        'can_remove': mine or _is_admin(user),
    }


def _names(keys) -> dict[int, str]:
    ids = {value for key in keys for value in (key.added_by, key.redeemed_by) if value}
    if not ids:
        return {}
    return dict(db.session.execute(select(User.id, User.name).where(User.id.in_(ids))).all())


def list_keys(user) -> list[dict]:
    keys = db.session.execute(select(SpareKey).order_by(SpareKey.title, SpareKey.id)).scalars().all()
    names = _names(keys)
    return [_row(key, user, names) for key in keys]


def _one(key: SpareKey, user) -> dict:
    return _row(key, user, _names([key]))


def find(key_id: int) -> SpareKey:
    key = db.session.get(SpareKey, key_id)
    if key is None:
        raise LookupError('That key is not on the shelf')
    return key


def add(config, user, body: dict) -> dict:
    title = _line(body.get('title'), 200, 'The name')
    secret = _line(body.get('key'), 200, 'The key')
    store = str(body.get('store') or 'Steam')
    if not title or not secret:
        raise KeyShelfError('Give the game a name and enter its key')
    if store not in STORES:
        raise KeyShelfError(f'The store must be one of: {", ".join(STORES)}')
    held = db.session.execute(select(SpareKey.secret)).scalars().all()
    if len(held) >= MAX_KEYS:
        raise KeyShelfError(f'The shelf holds at most {MAX_KEYS} keys')
    if any(unseal(config, _PURPOSE, other) == secret for other in held):
        raise KeyShelfError('That key is already on the shelf')
    key = SpareKey(title=title, store=store, note=_line(body.get('note'), 300, 'The note') or None,
                   secret=seal(config, _PURPOSE, secret), added_by=user.id)
    db.session.add(key)
    db.session.commit()
    return _one(key, user)


def _open(config, key: SpareKey) -> str:
    text = unseal(config, _PURPOSE, key.secret)
    if text is None:
        raise KeyShelfError('This key can no longer be read, because the server’s SECRET_KEY has changed')
    return text


def show(config, user, key: SpareKey) -> str:
    if user.id not in (key.added_by, key.redeemed_by):
        raise KeyShelfError('Take the key first')
    return _open(config, key)


def take(config, user, key: SpareKey) -> dict:
    """Give the key to ``user``. Of two people asking at once, one gets it."""
    secret = _open(config, key)
    taken = db.session.execute(
        update(SpareKey).where(SpareKey.id == key.id, SpareKey.redeemed_at.is_(None))
        .values(redeemed_by=user.id, redeemed_at=datetime.now(timezone.utc))
        .execution_options(synchronize_session=False))
    db.session.commit()
    db.session.refresh(key)
    if not taken.rowcount:
        raise KeyShelfError('Somebody else took this key first')
    return {**_one(key, user), 'key': secret}


def put_back(user, key: SpareKey) -> dict:
    if key.redeemed_by != user.id:
        raise KeyShelfError('Only the person who took a key can put it back')
    key.redeemed_by = key.redeemed_at = None
    db.session.commit()
    return _one(key, user)


def remove(user, key: SpareKey) -> None:
    if key.added_by != user.id and not _is_admin(user):
        raise KeyShelfError('Only the person who added a key, or an admin, can remove it')
    db.session.delete(key)
    db.session.commit()
