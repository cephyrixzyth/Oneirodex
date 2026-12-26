"""Member-private copy records (INSP-18): validation and owner-scoped CRUD."""
from __future__ import annotations

from datetime import date
from decimal import Decimal, InvalidOperation

from sqlalchemy import select

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.models import Game, UserGameCopy

KINDS = ('physical', 'digital')
CONDITIONS = ('sealed', 'mint', 'good', 'fair', 'poor')
COMPLETENESS = ('cib', 'boxed', 'loose', 'manual')
MAX_COPIES_PER_GAME = 50
_TEXT_LIMITS = {'edition': 120, 'region': 32, 'location': 120, 'lent_to': 120, 'notes': 2000}


class CopyError(ValueError):
    pass


def _text(value, limit):
    if value is None:
        return None
    if not isinstance(value, str):
        raise CopyError('Text fields must be strings')
    text = value.strip()
    if len(text) > limit:
        raise CopyError(f'Keep it under {limit} characters')
    return text or None


def _choice(value, choices, name):
    if value in (None, ''):
        return None
    if value not in choices:
        raise CopyError(f'{name} must be one of: {", ".join(choices)}')
    return value


def _date(value, name):
    if value in (None, ''):
        return None
    try:
        return date.fromisoformat(str(value))
    except ValueError:
        raise CopyError(f'{name} must be a date (YYYY-MM-DD)') from None


def _price(value):
    if value in (None, ''):
        return None
    try:
        price = Decimal(str(value)).quantize(Decimal('0.01'))
    except (InvalidOperation, ValueError):
        raise CopyError('Price must be a number') from None
    if price < 0 or price >= Decimal('100000000'):
        raise CopyError('Price is out of range')
    return price


def clean_copy_fields(body: dict, *, partial: bool = False) -> dict:
    fields: dict = {}
    if not partial or 'kind' in body:
        fields['kind'] = _choice(body.get('kind') or 'physical', KINDS, 'Kind')
    if 'condition' in body:
        fields['condition'] = _choice(body.get('condition'), CONDITIONS, 'Condition')
    if 'completeness' in body:
        fields['completeness'] = _choice(body.get('completeness'), COMPLETENESS, 'Completeness')
    for name, limit in _TEXT_LIMITS.items():
        if name in body:
            fields[name] = _text(body.get(name), limit)
    fields.update(_money_and_dates(body))
    return fields


def _money_and_dates(body: dict) -> dict:
    fields = {name: _price(body.get(name)) for name in ('price_paid', 'value_now') if name in body}
    if 'currency' in body:
        currency = _text(body.get('currency'), 3)
        if currency and (len(currency) != 3 or not currency.isalpha()):
            raise CopyError('Currency is a three-letter code, such as USD')
        fields['currency'] = currency.upper() if currency else None
    if 'acquired_on' in body:
        fields['acquired_on'] = _date(body.get('acquired_on'), 'Acquired on')
    if 'lent_on' in body:
        fields['lent_on'] = _date(body.get('lent_on'), 'Lent on')
    return fields


def list_copies(user_id: int, game_uuid: str) -> list[dict]:
    rows = db.session.execute(
        select(UserGameCopy).where(UserGameCopy.user_id == user_id, UserGameCopy.game_uuid == game_uuid)
        .order_by(UserGameCopy.id)
    ).scalars().all()
    return [row.to_dict() for row in rows]


def add_copy(user_id: int, game_uuid: str, body: dict) -> dict:
    count = len(list_copies(user_id, game_uuid))
    if count >= MAX_COPIES_PER_GAME:
        raise CopyError('That is the most copies one game can hold')
    row = UserGameCopy(user_id=user_id, game_uuid=game_uuid, **clean_copy_fields(body))
    db.session.add(row)
    db.session.commit()
    return row.to_dict()


def _own(user_id: int, game_uuid: str, copy_id: int) -> UserGameCopy:
    row = db.session.get(UserGameCopy, copy_id)
    if row is None or row.user_id != user_id or row.game_uuid != game_uuid:
        raise LookupError('Copy not found')
    return row


def update_copy(user_id: int, game_uuid: str, copy_id: int, body: dict) -> dict:
    row = _own(user_id, game_uuid, copy_id)
    for key, value in clean_copy_fields(body, partial=True).items():
        setattr(row, key, value)
    db.session.commit()
    return row.to_dict()


def delete_copy(user_id: int, game_uuid: str, copy_id: int) -> None:
    db.session.delete(_own(user_id, game_uuid, copy_id))
    db.session.commit()


def my_shelf(user_id: int) -> dict:
    """Every copy this member recorded, with game names, and what is lent out."""
    rows = db.session.execute(
        select(UserGameCopy, Game.name).join(Game, Game.uuid == UserGameCopy.game_uuid)
        .where(UserGameCopy.user_id == user_id).order_by(Game.name, UserGameCopy.id)
    ).all()
    copies = [{**row.to_dict(), 'game_name': name} for row, name in rows]
    return {
        'copies': copies,
        'lent_out': [copy for copy in copies if copy['lent_to']],
        'count': len(copies),
    }
