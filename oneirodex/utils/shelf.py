"""A member's physical shelf: hardware with receipts, and reports over copies and hardware."""
from __future__ import annotations

import csv
import io
from decimal import Decimal
from pathlib import PurePosixPath

from sqlalchemy import func, select

from oneirodex.models import Game, HardwareReceipt, UserHardware
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.game_copies import (
    CONDITIONS, CopyError, _choice, _money_and_dates, _text, shelf_copies,
)

HARDWARE_KINDS = ('console', 'handheld', 'controller', 'accessory', 'pc', 'display', 'other')
REPORTS = ('everything', 'duplicates', 'missing', 'insurance')
MAX_HARDWARE = 1000
MAX_RECEIPTS = 5
MAX_RECEIPT_BYTES = 8 * 1024 * 1024
_TEXTS = {'name': 120, 'system': 80, 'serial': 80, 'location': 120, 'lent_to': 120, 'notes': 2000}
#: What a copy's "in the box" answer says is not there.
_MISSING = {'boxed': 'Manual', 'loose': 'Box and manual', 'manual': 'Game and box'}


# -- hardware ----------------------------------------------------------------

def _date(value):
    return value.isoformat() if value else None


def _money(value):
    return str(value) if value is not None else None


def _hardware_row(row: UserHardware, receipts: list[dict]) -> dict:
    return {
        'id': row.id, 'name': row.name, 'kind': row.kind, 'system': row.system, 'serial': row.serial,
        'condition': row.condition, 'price_paid': _money(row.price_paid), 'value_now': _money(row.value_now),
        'currency': row.currency, 'acquired_on': _date(row.acquired_on), 'location': row.location,
        'lent_to': row.lent_to, 'lent_on': _date(row.lent_on), 'notes': row.notes, 'receipts': receipts,
    }


def _receipts(hardware_ids) -> dict[int, list[dict]]:
    found: dict[int, list[dict]] = {}
    # The files themselves stay in the database until one is opened.
    for row in db.session.execute(
        select(HardwareReceipt.id, HardwareReceipt.hardware_id, HardwareReceipt.file_name,
               HardwareReceipt.media_type)
        .where(HardwareReceipt.hardware_id.in_(hardware_ids)).order_by(HardwareReceipt.id)
    ):
        found.setdefault(row.hardware_id, []).append(
            {'id': row.id, 'file_name': row.file_name, 'media_type': row.media_type})
    return found


def list_hardware(user_id: int) -> list[dict]:
    rows = db.session.execute(
        select(UserHardware).where(UserHardware.user_id == user_id).order_by(UserHardware.name, UserHardware.id)
    ).scalars().all()
    receipts = _receipts([row.id for row in rows])
    return [_hardware_row(row, receipts.get(row.id, [])) for row in rows]


def _hardware_fields(body: dict) -> dict:
    fields = {name: _text(body.get(name), limit) for name, limit in _TEXTS.items() if name in body}
    if 'name' in fields and not fields['name']:
        raise CopyError('Give it a name')
    if 'kind' in body:
        fields['kind'] = _choice(body.get('kind'), HARDWARE_KINDS, 'Kind') or 'console'
    if 'condition' in body:
        fields['condition'] = _choice(body.get('condition'), CONDITIONS, 'Condition')
    return {**fields, **_money_and_dates(body)}


def find_hardware(user_id: int, hardware_id: int) -> UserHardware:
    row = db.session.get(UserHardware, hardware_id)
    if row is None or row.user_id != user_id:
        raise LookupError('That is not on your shelf')
    return row


def add_hardware(user_id: int, body: dict) -> dict:
    fields = _hardware_fields({'name': None, **body})
    count = db.session.execute(
        select(func.count(UserHardware.id)).where(UserHardware.user_id == user_id)).scalar_one()
    if count >= MAX_HARDWARE:
        raise CopyError(f'The list holds at most {MAX_HARDWARE} things')
    row = UserHardware(user_id=user_id, **fields)
    db.session.add(row)
    db.session.commit()
    return _hardware_row(row, [])


def update_hardware(row: UserHardware, body: dict) -> dict:
    for key, value in _hardware_fields(body).items():
        setattr(row, key, value)
    db.session.commit()
    return _hardware_row(row, _receipts([row.id]).get(row.id, []))


def remove_hardware(row: UserHardware) -> None:
    db.session.delete(row)
    db.session.commit()


def _receipt_type(data: bytes) -> str:
    """What the file is, from its first bytes. Anything a browser could run is refused."""
    if data[:5] == b'%PDF-':
        return 'application/pdf'
    if data[:3] == b'\xff\xd8\xff':
        return 'image/jpeg'
    if data[:8] == b'\x89PNG\r\n\x1a\n':
        return 'image/png'
    if data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        return 'image/webp'
    raise CopyError('A receipt must be a PDF, JPEG, PNG or WebP file')


def add_receipt(row: UserHardware, name: str, data: bytes) -> dict:
    if len(data) > MAX_RECEIPT_BYTES:
        raise CopyError('A receipt can be at most 8 MB')
    media_type = _receipt_type(data)
    if len(_receipts([row.id]).get(row.id, [])) >= MAX_RECEIPTS:
        raise CopyError(f'Keep at most {MAX_RECEIPTS} receipts for one thing')
    name = PurePosixPath(name.replace('\\', '/')).name
    name = ''.join(char for char in name if char.isprintable()).strip()[-160:] or 'Receipt'
    receipt = HardwareReceipt(hardware_id=row.id, file_name=name, media_type=media_type, data=data)
    db.session.add(receipt)
    db.session.commit()
    return {'id': receipt.id, 'file_name': name, 'media_type': media_type}


def find_receipt(row: UserHardware, receipt_id: int) -> HardwareReceipt:
    receipt = db.session.get(HardwareReceipt, receipt_id)
    if receipt is None or receipt.hardware_id != row.id:
        raise LookupError('Receipt not found')
    return receipt


# -- reports -----------------------------------------------------------------

def _duplicates(copies: list[dict]) -> list[dict]:
    """Physical copies of the same game for the same system, also across two libraries."""
    groups: dict[tuple, list[dict]] = {}
    for copy in copies:
        if copy['kind'] == 'physical':
            groups.setdefault((copy['title_key'], copy['system']), []).append(copy)
    return [copy for group in groups.values() if len(group) > 1 for copy in group]


def _insurance(copies: list[dict], hardware: list[dict]) -> dict:
    """What it would cost to replace: today's value where given, else the price paid."""
    rows, totals, unvalued = [], {}, 0
    physical = [{'type': 'game', 'name': copy['game_name'], 'serial': None, 'receipts': [], **copy}
                for copy in copies if copy['kind'] == 'physical']
    for item in physical + [{'type': 'hardware', **row} for row in hardware]:
        worth = item['value_now'] or item['price_paid']
        rows.append({
            key: item[key] for key in ('type', 'name', 'system', 'serial', 'condition', 'acquired_on',
                                       'location', 'currency')
        } | {'worth': worth, 'worth_is': 'value' if item['value_now'] else 'price' if worth else None,
             'receipts': len(item['receipts'])})
        if worth:
            currency = item['currency'] or ''
            totals[currency] = totals.get(currency, Decimal(0)) + Decimal(worth)
        else:
            unvalued += 1
    return {'rows': rows, 'unvalued': unvalued,
            'totals': [{'currency': key or None, 'amount': str(totals[key])} for key in sorted(totals)]}


def _covers(uuids: set[str]) -> dict[str, str | None]:
    from oneirodex.utils.cover_url import game_cover_urls

    if not uuids:
        return {}
    return game_cover_urls(db.session.execute(select(Game).where(Game.uuid.in_(uuids))).scalars().all())


def _worth_over_time(copies: list[dict]) -> list[dict]:
    """What the copies still on the shelf were worth together, on each day one of them got a new value."""
    days: dict[str, dict[int, tuple[str, Decimal]]] = {}
    for copy in copies:
        for point in copy['values']:
            days.setdefault(point['on'], {})[copy['id']] = (point['currency'] or '', Decimal(point['value']))
    latest: dict[int, tuple[str, Decimal]] = {}
    lines: dict[str, list[dict]] = {}
    for day in sorted(days):
        latest.update(days[day])
        for currency in {currency for currency, _value in days[day].values()}:
            total = sum((value for kept, value in latest.values() if kept == currency), Decimal(0))
            lines.setdefault(currency, []).append({'on': day, 'value': str(total)})
    return [{'currency': currency or None, 'points': points} for currency, points in sorted(lines.items())]


def build(user_id: int) -> dict:
    copies, hardware = shelf_copies(user_id), list_hardware(user_id)
    covers = _covers({copy['game_uuid'] for copy in copies if copy['game_uuid']})
    copies = [{**copy, 'cover_url': covers.get(copy['game_uuid'])} for copy in copies]
    missing = [{**copy, 'missing': _MISSING[copy['completeness']]} for copy in copies
               if copy['kind'] == 'physical' and copy['completeness'] in _MISSING]
    return {'copies': copies, 'hardware': hardware, 'duplicates': _duplicates(copies), 'missing': missing,
            'insurance': _insurance(copies, hardware), 'worth_over_time': _worth_over_time(copies)}


_COPY_COLUMNS = ('game_name', 'system', 'kind', 'edition', 'region', 'condition', 'completeness', 'grade_game',
                 'grade_box', 'grade_manual', 'graded_by', 'grade', 'cert_number', 'barcode', 'price_paid', 'value_now',
                 'currency', 'acquired_on', 'location', 'lent_to', 'lent_on', 'swap', 'swap_note', 'own_fields',
                 'notes')
_COLUMNS = {
    'everything': _COPY_COLUMNS,
    'duplicates': _COPY_COLUMNS,
    'missing': ('game_name', 'system', 'missing', 'edition', 'region', 'condition', 'location', 'notes'),
    'insurance': ('type', 'name', 'system', 'serial', 'condition', 'acquired_on', 'location', 'worth',
                  'worth_is', 'currency', 'receipts'),
}


def render_csv(user_id: int, report: str) -> str:
    from oneirodex.utils.csv_safety import neutralize_spreadsheet_formulas

    shelf = build(user_id)
    rows = {'everything': shelf['copies'], 'insurance': shelf['insurance']['rows']}.get(report)
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=_COLUMNS[report], extrasaction='ignore')
    writer.writeheader()
    for row in shelf[report] if rows is None else rows:
        if 'own_fields' in row:
            row = {**row, 'own_fields': '; '.join(f"{own['name']}: {own['value']}" for own in row['own_fields'])}
        writer.writerow(neutralize_spreadsheet_formulas(row))
    return out.getvalue()
