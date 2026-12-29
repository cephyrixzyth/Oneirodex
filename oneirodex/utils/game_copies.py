"""Member-private copy records (INSP-18): validation and owner-scoped CRUD."""
from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation

from sqlalchemy import func, select

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.models import CopyPhoto, CopyValue, Game, Library, UserGameCopy

KINDS = ('physical', 'digital')
CONDITIONS = ('sealed', 'mint', 'good', 'fair', 'poor')
COMPLETENESS = ('cib', 'boxed', 'loose', 'manual')
MAX_COPIES_PER_GAME = 50
#: Copies of games that are not in the library.
MAX_LOOSE_COPIES = 5000
MAX_OWN_FIELDS = 20
_TEXT_LIMITS = {'edition': 120, 'region': 32, 'location': 120, 'lent_to': 120, 'notes': 2000, 'title': 255,
                'system': 80, 'graded_by': 40, 'grade': 20, 'cert_number': 40, 'swap_note': 200}
_GRADES = {'condition': 'Condition', 'grade_game': 'Game grade', 'grade_box': 'Box grade',
           'grade_manual': 'Manual grade'}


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
    if not price.is_finite() or price < 0 or price >= Decimal('100000000'):
        raise CopyError('Price is out of range')
    return price


def clean_copy_fields(body: dict, *, partial: bool = False) -> dict:
    fields: dict = {}
    if not partial or 'kind' in body:
        fields['kind'] = _choice(body.get('kind') or 'physical', KINDS, 'Kind')
    for name, label in _GRADES.items():
        if name in body:
            fields[name] = _choice(body.get(name), CONDITIONS, label)
    if 'completeness' in body:
        fields['completeness'] = _choice(body.get('completeness'), COMPLETENESS, 'Completeness')
    for name, limit in _TEXT_LIMITS.items():
        if name in body:
            fields[name] = _text(body.get(name), limit)
    if 'barcode' in body:
        from oneirodex.utils.barcodes import clean

        fields['barcode'] = clean(body['barcode']) if body['barcode'] else None
    if 'own_fields' in body:
        fields['own_fields'] = _own_fields(body['own_fields'])
    if 'swap' in body:
        fields['swap'] = body['swap'] is True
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


def _own_fields(value) -> list[dict]:
    if value in (None, []):
        return []
    if not isinstance(value, list) or len(value) > MAX_OWN_FIELDS or not all(isinstance(row, dict) for row in value):
        raise CopyError(f'Keep at most {MAX_OWN_FIELDS} fields of your own')
    rows = [{'name': _text(row.get('name'), 40), 'value': _text(row.get('value'), 200)} for row in value]
    return [row for row in rows if row['name'] and row['value']]


# -- photos and value over time -----------------------------------------------

def _with_extras(rows: list[dict]) -> list[dict]:
    """Add each copy's photo numbers and what it was worth over time."""
    ids = [row['id'] for row in rows]
    photos: dict[int, list[int]] = {}
    values: dict[int, list[dict]] = {}
    if ids:
        for copy_id, photo_id in db.session.execute(
                select(CopyPhoto.copy_id, CopyPhoto.id).where(CopyPhoto.copy_id.in_(ids)).order_by(CopyPhoto.id)):
            photos.setdefault(copy_id, []).append(photo_id)
        for point in db.session.execute(
                select(CopyValue).where(CopyValue.copy_id.in_(ids)).order_by(CopyValue.noted_on)).scalars():
            values.setdefault(point.copy_id, []).append(
                {'on': point.noted_on.isoformat(), 'value': str(point.value), 'currency': point.currency})
    return [{**row, 'photos': photos.get(row['id'], []), 'values': values.get(row['id'], [])} for row in rows]


def _note_value(row: UserGameCopy) -> None:
    """Keep what the copy is worth today as a point of its line."""
    today = datetime.now(timezone.utc).date()
    point = db.session.execute(select(CopyValue).filter_by(copy_id=row.id, noted_on=today)).scalars().first()
    if row.value_now is None:
        # Taking back today's answer takes back its point. Older ones were true then.
        if point is not None:
            db.session.delete(point)
    elif point is None:
        db.session.add(CopyValue(copy_id=row.id, noted_on=today, value=row.value_now, currency=row.currency))
    else:
        point.value, point.currency = row.value_now, row.currency


# -- the copies ---------------------------------------------------------------

def list_copies(user_id: int, game_uuid: str) -> list[dict]:
    rows = db.session.execute(
        select(UserGameCopy).where(UserGameCopy.user_id == user_id, UserGameCopy.game_uuid == game_uuid)
        .order_by(UserGameCopy.id)
    ).scalars().all()
    return _with_extras([row.to_dict() for row in rows])


def _remember_barcode(row: UserGameCopy) -> None:
    if row.barcode:
        from oneirodex.utils.barcodes import remember

        remember(row)


def add_copy(user_id: int, game: Game | None, body: dict) -> dict:
    """Add a copy of a library game, or of one that is only on the shelf (``game`` is None)."""
    fields = clean_copy_fields(body)
    if game is not None:
        fields.update(title=(game.name or '')[:255], system=None)
    elif not fields.get('title'):
        raise CopyError('Give the game a name')
    count = db.session.execute(select(func.count(UserGameCopy.id)).where(
        UserGameCopy.user_id == user_id,
        UserGameCopy.game_uuid == game.uuid if game is not None else UserGameCopy.game_uuid.is_(None))).scalar_one()
    if count >= (MAX_COPIES_PER_GAME if game is not None else MAX_LOOSE_COPIES):
        raise CopyError('That is the most copies one game can hold' if game is not None
                        else f'The shelf holds at most {MAX_LOOSE_COPIES} games that are not in the library')
    row = UserGameCopy(user_id=user_id, game_uuid=game.uuid if game is not None else None, **fields)
    db.session.add(row)
    db.session.flush()
    _note_value(row)
    _remember_barcode(row)
    db.session.commit()
    return _with_extras([row.to_dict()])[0]


def own_copy(user_id: int, copy_id: int, game_uuid: str | None = None) -> UserGameCopy:
    row = db.session.get(UserGameCopy, copy_id)
    if row is None or row.user_id != user_id or (game_uuid is not None and row.game_uuid != game_uuid):
        raise LookupError('Copy not found')
    return row


def update_copy(row: UserGameCopy, body: dict, *, game: Game | None = None) -> dict:
    """Change a copy. ``game`` moves it to a game of the library."""
    fields = clean_copy_fields(body, partial=True)
    if game is not None:
        row.game_uuid, row.title, row.system = game.uuid, (game.name or '')[:255], None
    if row.game_uuid is not None:
        # The library says what the game is.
        fields.pop('title', None)
        fields.pop('system', None)
    elif 'title' in fields and not fields['title']:
        raise CopyError('Give the game a name')
    for key, value in fields.items():
        setattr(row, key, value)
    if {'value_now', 'currency'} & fields.keys():
        _note_value(row)
    if game is not None or {'barcode', 'title', 'system'} & fields.keys():
        _remember_barcode(row)
    db.session.commit()
    return _with_extras([row.to_dict()])[0]


def delete_copy(row: UserGameCopy) -> None:
    db.session.delete(row)
    db.session.commit()


def named_copies(*conditions) -> list[tuple[UserGameCopy, dict]]:
    """Copies with the game's name and system, whether or not the library has the game."""
    rows = db.session.execute(
        select(UserGameCopy, Game.name, Game.browse_title_key, Library.platform)
        .outerjoin(Game, Game.uuid == UserGameCopy.game_uuid)
        .outerjoin(Library, Library.uuid == Game.library_uuid)
        .where(*conditions).order_by(func.lower(func.coalesce(Game.name, UserGameCopy.title)), UserGameCopy.id)
    ).all()
    found = []
    for copy, name, key, platform in rows:
        name = name or copy.title or 'Unknown game'
        found.append((copy, {**copy.to_dict(), 'game_name': name, 'title_key': key or name.lower(),
                             'system': platform.value if platform else copy.system}))
    return found


def shelf_copies(user_id: int) -> list[dict]:
    return _with_extras([row for _copy, row in named_copies(UserGameCopy.user_id == user_id)])


def my_shelf(user_id: int) -> dict:
    """Every copy this member recorded, with game names, and what is lent out."""
    copies = shelf_copies(user_id)
    return {
        'copies': copies,
        'lent_out': [copy for copy in copies if copy['lent_to']],
        'count': len(copies),
    }
