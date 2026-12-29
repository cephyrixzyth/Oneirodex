"""Who brings what to a game night, what it cost, and who owes whom."""
from __future__ import annotations

from decimal import Decimal

from sqlalchemy import select

from oneirodex.models import GameNightGuest, NightItem
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import game_nights, household
from oneirodex.utils.board_games import text
from oneirodex.utils.spending import currency, money

MAX_ITEMS = 100
_CENT = Decimal('0.01')


def settle(paid: dict[int, Decimal], sharers: list[int]) -> list[tuple[int, int, Decimal]]:
    """(who pays, whom, how much) so that everybody in ``sharers`` paid the same."""
    if not sharers or not paid:
        return []
    cents = int(sum(paid.values()) / _CENT)
    each, rest = divmod(cents, len(sharers))
    # The cents that do not divide go to the first few, one each.
    balance = {user_id: int(amount / _CENT) for user_id, amount in paid.items()}
    for place, user_id in enumerate(sharers):
        balance[user_id] = balance.get(user_id, 0) - each - (place < rest)
    owed = sorted(([amount, user_id] for user_id, amount in balance.items() if amount > 0), reverse=True)
    owing = sorted(([-amount, user_id] for user_id, amount in balance.items() if amount < 0), reverse=True)
    moves = []
    while owed and owing:
        amount = min(owed[0][0], owing[0][0])
        moves.append((owing[0][1], owed[0][1], amount * _CENT))
        for line in (owed, owing):
            line[0][0] -= amount
            if not line[0][0]:
                line.pop(0)
    return moves


def view(user, night_id: int) -> dict:
    night = game_nights.find(user, night_id)
    rows = db.session.execute(select(NightItem).filter_by(night_id=night.id).order_by(NightItem.id)).scalars().all()
    coming = sorted(db.session.execute(select(GameNightGuest.user_id).filter_by(
        night_id=night.id, answer='yes')).scalars())
    names = household.names({row.user_id for row in rows if row.user_id} | set(coming))
    sums = []
    for code in sorted({row.currency or '' for row in rows if row.amount is not None}):
        paid: dict[int, Decimal] = {}
        total = Decimal(0)
        for row in rows:
            if row.amount is not None and (row.currency or '') == code and row.user_id in names:
                paid[row.user_id] = paid.get(row.user_id, Decimal(0)) + row.amount
                total += row.amount
        sums.append({'currency': code or None, 'total': str(total),
                     'moves': [{'from': names[giver], 'to': names[taker], 'amount': str(amount)}
                               for giver, taker, amount in settle(paid, [one for one in coming if one in names])]})
    return {
        'bring': [{'id': row.id, 'text': row.text, 'who': names.get(row.user_id), 'mine': row.user_id == user.id}
                  for row in rows if row.amount is None],
        'costs': [{'id': row.id, 'text': row.text, 'who': names.get(row.user_id), 'mine': row.user_id == user.id,
                   'amount': str(row.amount), 'currency': row.currency} for row in rows if row.amount is not None],
        'sums': sums, 'sharing': len([one for one in coming if one in names]),
    }


def add(user, night_id: int, fields: dict) -> dict:
    night = game_nights._open(game_nights.find(user, night_id))
    words = text(fields.get('text'), 120)
    if not words:
        raise ValueError('Say what it is')
    if db.session.query(NightItem.id).filter_by(night_id=night.id).count() >= MAX_ITEMS:
        raise ValueError(f'A night holds up to {MAX_ITEMS} lines')
    cost = fields.get('amount') not in (None, '')
    db.session.add(NightItem(
        night_id=night.id, text=words, user_id=user.id if cost or fields.get('mine') is True else None,
        amount=money(fields['amount']) if cost else None, currency=currency(fields.get('currency')) if cost else None))
    db.session.commit()
    return view(user, night_id)


def _item(user, night_id: int, item_id: int) -> NightItem:
    night = game_nights.find(user, night_id)
    row = db.session.get(NightItem, item_id)
    if row is None or row.night_id != night.id:
        raise LookupError('That line is gone')
    return row


def take(user, night_id: int, item_id: int, mine) -> dict:
    """"I'll bring it", or not after all."""
    row = _item(user, night_id, item_id)
    if row.amount is not None or row.user_id not in (None, user.id):
        raise ValueError('Somebody else has this one')
    row.user_id = user.id if mine is True else None
    db.session.commit()
    return view(user, night_id)


def remove(user, night_id: int, item_id: int) -> dict:
    row = _item(user, night_id, item_id)
    if row.user_id not in (None, user.id) and game_nights.find(user, night_id).host_id != user.id:
        raise ValueError('Only the host or whoever wrote it can take a line off')
    db.session.delete(row)
    db.session.commit()
    return view(user, night_id)
