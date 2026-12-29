"""A collection kept in a spreadsheet, put on the shelf in one go."""
from __future__ import annotations

from oneirodex.models import UserGameCopy
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import sheets
from oneirodex.utils.game_copies import MAX_COPIES_PER_GAME, MAX_LOOSE_COPIES, CopyError, clean_copy_fields, _note_value
from oneirodex.utils.title_grouping import normalize_title

#: What each answer may be called in somebody's own sheet.
HEADINGS = {
    'title': ('game name', 'title', 'name', 'game', 'product name', 'game title', 'item'),
    'system': ('system', 'platform', 'console', 'console name', 'platforms'),
    'kind': ('kind', 'format', 'media', 'type'),
    'edition': ('edition', 'version', 'release'),
    'region': ('region', 'country'),
    'condition': ('condition', 'condition string', 'item condition', 'state'),
    'completeness': ('completeness', 'complete', 'includes', 'include string', 'ownership'),
    'grade_game': ('grade game',),
    'grade_box': ('grade box',),
    'grade_manual': ('grade manual',),
    'graded_by': ('graded by',),
    'grade': ('grade',),
    'cert_number': ('cert number', 'certificate'),
    'barcode': ('barcode', 'upc', 'ean'),
    'price_paid': ('price paid', 'price', 'paid', 'cost', 'cost basis', 'purchase price'),
    'value_now': ('value now', 'value', 'worth', 'price in pennies', 'current value', 'market value'),
    'currency': ('currency',),
    'acquired_on': ('acquired on', 'acquired', 'date purchased', 'purchase date', 'date acquired', 'date entered'),
    'location': ('location', 'where', 'shelf', 'folder'),
    'lent_to': ('lent to', 'loaned to'),
    'notes': ('notes', 'note', 'comments', 'comment'),
}
_COMPLETENESS = {
    'cib': 'cib', 'complete': 'cib', 'complete in box': 'cib', 'yes': 'cib', 'new': 'cib', 'sealed': 'cib',
    'box only': 'boxed', 'boxed': 'boxed', 'no manual': 'boxed', 'item and box': 'boxed',
    'loose': 'loose', 'cart only': 'loose', 'disc only': 'loose', 'game only': 'loose', 'no': 'loose',
    'item only': 'loose', 'manual': 'manual', 'manual only': 'manual',
}
_CONDITION = {
    'sealed': 'sealed', 'new': 'sealed', 'brand new': 'sealed', 'mint': 'mint', 'near mint': 'mint', 'like new': 'mint',
    'excellent': 'mint', 'very good': 'good', 'good': 'good', 'normal wear': 'good', 'used': 'good',
    'acceptable': 'fair', 'ok': 'fair', 'fair': 'fair', 'poor': 'poor', 'bad': 'poor',
}


def _money(text: str, *, cents: bool = False) -> str | None:
    """``$1,234.50``, ``1.234,50 €`` and ``12,5`` as plain numbers."""
    digits = ''.join(char for char in text if char.isdigit() or char in '.,-')
    if not any(char.isdigit() for char in digits):
        return None
    comma, dot = digits.rfind(','), digits.rfind('.')
    if comma > dot and not (dot < 0 and len(digits) - comma == 4):
        digits = digits.replace('.', '').replace(',', '.')
    digits = digits.replace(',', '')
    if not cents:
        return digits
    try:
        return f'{int(float(digits)) / 100:.2f}'
    except (ValueError, OverflowError):
        return digits


def _day(text: str) -> str | None:
    from datetime import datetime

    for shape in ('%Y-%m-%d', '%Y/%m/%d', '%d.%m.%Y', '%d %b %Y', '%d %B %Y', '%b %d, %Y', '%B %d, %Y'):
        try:
            return datetime.strptime(text[:32].split('T')[0] if shape == '%Y-%m-%d' else text[:32], shape).date().isoformat()
        except ValueError:
            continue
    # 03/04/2020 is two different days, so it is only read when one part cannot be a month.
    parts = text.split('/')
    if len(parts) == 3 and all(part.isdigit() for part in parts):
        first, second, year = (int(part) for part in parts)
        for month, day in ((first, second), (second, first)):
            if month <= 12 < day <= 31:
                return f'{year:04d}-{month:02d}-{day:02d}'
        if first == second and 1 <= first <= 12:
            return f'{year:04d}-{first:02d}-{first:02d}'
    return None


def _fields(row: dict, columns: dict[str, str]) -> tuple[dict, list[str]]:
    """What a row says about its copy, and what in it could not be read."""
    fields, unread = {}, []
    for name, column in columns.items():
        text = row.get(column) or ''
        if not text or name in ('title', 'system'):
            continue
        plain = sheets.heading(text)
        if name == 'kind':
            fields[name] = 'digital' if 'digital' in plain or 'download' in plain else 'physical'
            continue
        if name == 'completeness':
            value = _COMPLETENESS.get(plain)
            if value is None and plain in _CONDITION:
                fields.setdefault('condition', _CONDITION[plain])
                continue
        elif name in ('condition', 'grade_game', 'grade_box', 'grade_manual'):
            value = _CONDITION.get(plain)
        elif name in ('price_paid', 'value_now'):
            value = _money(text, cents=column == 'price in pennies')
        elif name == 'acquired_on':
            value = _day(text)
        elif name == 'notes':
            value = text[:2000]
        else:
            value = text
        if value is None:
            unread.append(f'{column}: {text[:40]}')
            continue
        try:
            fields[name] = clean_copy_fields({name: value}, partial=True)[name]
        except (CopyError, ValueError):
            unread.append(f'{column}: {text[:40]}')
    return fields, unread


def _same(title: str, system: str | None, edition, region) -> tuple:
    return normalize_title(title), sheets.heading(system), sheets.heading(edition), sheets.heading(region)


def _on_shelf(user_id: int) -> tuple[set[tuple], dict[str | None, int]]:
    from oneirodex.utils.game_copies import named_copies

    have, counts = set(), {}
    for copy, row in named_copies(UserGameCopy.user_id == user_id):
        have.add(_same(row['game_name'] or '', row['system'], copy.edition, copy.region))
        counts[copy.game_uuid] = counts.get(copy.game_uuid, 0) + 1
    return have, counts


def plan(user, text) -> dict:
    """What importing the sheet would do, row by row."""
    names, rows = sheets.read(text)
    columns = {name: column for name, options in HEADINGS.items() if (column := sheets.pick(names, *options))}
    if 'title' not in columns:
        raise ValueError('The sheet needs a column called Title or Name')
    finder, (have, counts) = sheets.Finder(user), _on_shelf(user.id)
    out = []
    for number, row in enumerate(rows, start=2):
        title, told = (row.get(columns['title']) or '')[:255], row.get(columns.get('system', ''), '') or ''
        if not title:
            out.append({'row': number, 'title': '', 'system': told, 'result': 'skip', 'why': 'No name', 'unread': []})
            continue
        system = sheets.system_of(told)
        found = finder.find(title, system) if system or not told else []
        # Without a system, a name two systems share stays a name.
        game = found[0] if found and (system or len(found) == 1) else None
        fields, unread = _fields(row, columns)
        shown = game[2].value if game else system.value if system else told[:80] or None
        same, uuid = _same(title, shown, fields.get('edition'), fields.get('region')), game[0] if game else None
        why = None
        if same in have:
            why = 'Already on your shelf'
        elif counts.get(uuid, 0) >= (MAX_COPIES_PER_GAME if uuid else MAX_LOOSE_COPIES):
            why = 'No room for more copies'
        else:
            counts[uuid] = counts.get(uuid, 0) + 1
        out.append({'row': number, 'title': game[1] if game else title, 'system': shown, 'game_uuid': uuid,
                    'result': 'skip' if why else 'add', 'why': why, 'unread': unread, 'fields': fields})
    return {'columns': columns,
            'ignored': [name for name in names if name and name not in columns.values()], 'rows': out}


def _summary(planned: dict) -> dict:
    rows = planned['rows']
    adding = [row for row in rows if row['result'] == 'add']
    return {'columns': planned['columns'], 'ignored': planned['ignored'], 'total': len(rows), 'adding': len(adding),
            'in_library': sum(1 for row in adding if row['game_uuid']), 'skipping': len(rows) - len(adding),
            'unread': sum(len(row['unread']) for row in adding),
            'rows': [{key: value for key, value in row.items() if key != 'fields'} for row in rows[:200]]}


def preview(user, text) -> dict:
    return _summary(plan(user, text))


def apply(user, text) -> dict:
    planned = plan(user, text)
    for row in planned['rows']:
        if row['result'] != 'add':
            continue
        copy = UserGameCopy(user_id=user.id, game_uuid=row['game_uuid'], title=row['title'],
                            system=None if row['game_uuid'] else row['system'], **{'kind': 'physical', **row['fields']})
        db.session.add(copy)
        row['copy'] = copy
    db.session.flush()
    for row in planned['rows']:
        if (copy := row.pop('copy', None)) is not None and copy.value_now is not None:
            _note_value(copy)
    db.session.commit()
    return _summary(planned)
