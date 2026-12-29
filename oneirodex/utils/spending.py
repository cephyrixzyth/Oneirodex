"""Money put into a game after getting it: season passes, skins, coins, subscriptions."""
from __future__ import annotations

from decimal import Decimal

from sqlalchemy import func, select

from oneirodex.models import Game, GameSpend, UserGameCopy, UserGameProgress
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.board_games import day, text
from oneirodex.utils.game_copies import _price

MAX_ROWS = 2000


def currency(value) -> str | None:
    code = text(value, 3)
    if code and (len(code) != 3 or not code.isascii() or not code.isalpha()):
        raise ValueError('A currency is three letters, such as EUR')
    return code.upper() if code else None


def money(value) -> Decimal:
    amount = _price(value)
    if not amount:
        raise ValueError('Say how much it was')
    return amount


def _sums(rows) -> list[dict]:
    totals: dict[str, Decimal] = {}
    for code, amount in rows:
        totals[code or ''] = totals.get(code or '', Decimal(0)) + amount
    return [{'currency': code or None, 'amount': str(totals[code])} for code in sorted(totals)]


def of_game(user, game) -> dict:
    rows = db.session.execute(select(GameSpend).filter_by(user_id=user.id, game_uuid=game.uuid)
                              .order_by(GameSpend.spent_on.desc(), GameSpend.id.desc())).scalars().all()
    # What the copies cost counts too: an hour's price is of everything paid.
    bought = db.session.execute(select(UserGameCopy.currency, UserGameCopy.price_paid).where(
        UserGameCopy.user_id == user.id, UserGameCopy.game_uuid == game.uuid,
        UserGameCopy.price_paid.is_not(None))).all()
    totals = _sums([(row.currency, row.amount) for row in rows] + [tuple(row) for row in bought])
    seconds = db.session.execute(select(UserGameProgress.total_seconds).filter_by(
        user_id=user.id, game_uuid=game.uuid)).scalar() or 0
    an_hour = None
    if len(totals) == 1 and seconds >= 3600:
        an_hour = str((Decimal(totals[0]['amount']) * 3600 / seconds).quantize(Decimal('0.01')))
    return {'spends': [{'id': row.id, 'spent_on': row.spent_on.isoformat(), 'amount': str(row.amount),
                        'currency': row.currency, 'what': row.what} for row in rows],
            'spent': _sums((row.currency, row.amount) for row in rows), 'with_copies': totals, 'an_hour': an_hour}


def add(user, game, fields: dict) -> dict:
    if db.session.query(GameSpend.id).filter_by(user_id=user.id).count() >= MAX_ROWS:
        raise ValueError(f'You can note at most {MAX_ROWS} payments')
    db.session.add(GameSpend(user_id=user.id, game_uuid=game.uuid, spent_on=day(fields.get('spent_on')),
                             amount=money(fields.get('amount')), currency=currency(fields.get('currency')),
                             what=text(fields.get('what'), 120)))
    db.session.commit()
    return of_game(user, game)


def remove(user, spend_id: int) -> str:
    row = db.session.get(GameSpend, spend_id)
    if row is None or row.user_id != user.id:
        raise LookupError('Payment not found')
    game_uuid = row.game_uuid
    db.session.delete(row)
    db.session.commit()
    return game_uuid


def summary(user) -> dict:
    """Everything a member spent inside games: by game, and by year."""
    by_game: dict[str, dict] = {}
    for uuid, name, code, amount in db.session.execute(
            select(Game.uuid, Game.name, GameSpend.currency, func.sum(GameSpend.amount))
            .join(Game, Game.uuid == GameSpend.game_uuid).where(GameSpend.user_id == user.id)
            .group_by(Game.uuid, Game.name, GameSpend.currency)):
        by_game.setdefault(uuid, {'uuid': uuid, 'name': name, 'rows': []})['rows'].append((code, amount))
    years: dict[int, list] = {}
    rows = db.session.execute(select(GameSpend.spent_on, GameSpend.currency, GameSpend.amount)
                              .filter_by(user_id=user.id)).all()
    for on, code, amount in rows:
        years.setdefault(on.year, []).append((code, amount))
    games = sorted(by_game.values(), key=lambda game: -sum(amount for _code, amount in game['rows']))
    return {'total': _sums((code, amount) for _on, code, amount in rows),
            'games': [{'uuid': game['uuid'], 'name': game['name'], 'spent': _sums(game['rows'])} for game in games[:50]],
            'years': [{'year': year, 'spent': _sums(years[year])} for year in sorted(years, reverse=True)]}
