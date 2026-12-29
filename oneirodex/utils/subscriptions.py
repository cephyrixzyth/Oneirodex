"""Wished-for games that a subscription already includes.

Reads the public lists behind the Game Pass pages, once a day, and only when
``ENABLE_SUBSCRIPTION_CHECK`` is true. Nothing about a member is sent: the
lists are fetched whole and compared here.
"""
from __future__ import annotations

import logging
import os
import re
from datetime import datetime, timezone

from sqlalchemy import delete, func, select

from oneirodex.models import GameRequest, SubscriptionGame
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.periodic_worker import PeriodicWorker
from oneirodex.utils.title_grouping import normalize_title

logger = logging.getLogger(__name__)

LIST_URL = 'https://catalog.gamepass.com/sigls/v2'
TITLES_URL = 'https://displaycatalog.mp.microsoft.com/v7.0/products'
#: Our name for a list, and the one it has at the source.
LISTS = {
    'gamepass-pc': 'fdd9e2a7-0fee-49f6-ad69-4354098401ff',
    'gamepass-console': 'f6f1f99f-9b49-4ccd-b3bf-4d9767a77f5e',
    'eaplay-pc': '1d33fbb9-b895-4732-a8ca-a55c8b99fa2c',
    'eaplay-console': 'b8900d09-a491-44cc-916e-32b5acae621b',
    'leaving-pc': 'cc7fc951-d00f-410e-9e02-5e4628e04163',
    'leaving-console': '393f05bf-e596-4ef6-9487-6d4fa0eab987',
}
NAMES = {
    'gamepass-pc': 'Game Pass for PC', 'gamepass-console': 'Game Pass on Xbox',
    'eaplay-pc': 'EA Play on PC', 'eaplay-console': 'EA Play on Xbox',
}
BATCH = 20
MAX_TITLES = 3000
_PRODUCT = re.compile(r'[A-Z0-9]{8,16}\Z')
#: What a shop adds behind the name of the game itself.
_TAIL = re.compile(
    r'(\s*[-–—:(\[]\s*|\s+)((game\s+)?preview|(for\s+)?(windows|pc|xbox(\s+one|\s+series\s*x\s*[|/&]\s*s)?)'
    r'|(standard|console|pc|windows|xbox one)\s+edition|cross-?gen(\s+bundle)?)\s*[)\]]?\s*$', re.IGNORECASE)

_worker = PeriodicWorker('oneirodex-subscriptions')


def enabled() -> bool:
    return str(os.getenv('ENABLE_SUBSCRIPTION_CHECK', '')).strip().lower() in ('1', 'true', 'yes', 'on')


def _market() -> str:
    value = str(os.getenv('SUBSCRIPTION_MARKET', '')).strip().upper()
    return value if re.fullmatch(r'[A-Z]{2}', value) else 'US'


def title_key(title: str) -> str:
    title = re.sub(r'[™®©]', '', title or '')
    while True:
        shorter = _TAIL.sub('', title)
        if shorter == title or not shorter.strip():
            return normalize_title(title)[:255]
        title = shorter


def _get(url: str, params: dict):
    from oneirodex.utils.http_safe import safe_get
    from oneirodex.utils.security import validate_user_outbound_http_url

    response = safe_get(url, validator=validate_user_outbound_http_url, params=params, timeout=20)
    response.raise_for_status()
    return response.json()


def _titles(ids: list[str], market: str, get) -> dict[str, str]:
    found = {}
    for at in range(0, len(ids), BATCH):
        body = get(TITLES_URL, {'bigIds': ','.join(ids[at:at + BATCH]), 'market': market, 'languages': 'en-us'})
        for product in (body or {}).get('Products') or []:
            texts = product.get('LocalizedProperties') or [{}]
            title = str(texts[0].get('ProductTitle') or '').strip()
            if title:
                found[product.get('ProductId')] = title[:255]
    return found


def refresh(*, get=_get) -> dict[str, int]:
    """Read every list again. A list that cannot be read keeps what it had."""
    market, read = _market(), {}
    known = dict(db.session.execute(select(SubscriptionGame.product_id, SubscriptionGame.title)).all())
    # The connection goes back to the pool while the other server answers.
    db.session.commit()
    for service, list_id in LISTS.items():
        try:
            rows = get(LIST_URL, {'id': list_id, 'language': 'en-us', 'market': market})
            ids = list(dict.fromkeys(row['id'] for row in rows if isinstance(row, dict)
                                     and _PRODUCT.match(str(row.get('id') or ''))))[:MAX_TITLES]
            known.update(_titles([value for value in ids if value not in known], market, get))
        except Exception as exc:  # noqa: BLE001 - one list failing must not lose the others
            logger.warning('[SUBSCRIPTIONS] %s could not be read: %s', service, type(exc).__name__)
            continue
        # Nothing at all in a main list means it moved, not that every game left.
        if not ids and not service.startswith('leaving-'):
            continue
        now = datetime.now(timezone.utc)
        db.session.execute(delete(SubscriptionGame).where(SubscriptionGame.service == service))
        db.session.add_all(SubscriptionGame(service=service, product_id=value, title=known[value],
                                            title_key=title_key(known[value]), read_at=now)
                           for value in ids if value in known)
        db.session.commit()
        read[service] = len(ids)
    return read


def included(titles) -> dict[str, list[dict]]:
    """``{title: [{'service', 'name', 'leaving'}]}`` for the titles a subscription has."""
    keys = {title: title_key(title) for title in titles if title}
    wanted = {key for key in keys.values() if key}
    if not wanted:
        return {}
    by_key: dict[str, set[str]] = {}
    for key, service in db.session.execute(
            select(SubscriptionGame.title_key, SubscriptionGame.service).where(SubscriptionGame.title_key.in_(wanted))):
        by_key.setdefault(key, set()).add(service)
    out = {}
    for title, key in keys.items():
        services = by_key.get(key, set())
        found = [{'service': service, 'name': name, 'leaving': f"leaving-{service.split('-')[1]}" in services
                  and service.startswith('gamepass')} for service, name in NAMES.items() if service in services]
        if found:
            out[title] = found
    return out


def wished(user) -> dict:
    """This member's open wishes that a subscription includes, for the wishlist."""
    if not enabled():
        return {'enabled': False, 'read_at': None, 'included': {}}
    rows = db.session.execute(select(GameRequest.id, GameRequest.title).where(
        GameRequest.user_id == user.id, GameRequest.status.in_(('pending', 'approved')))).all()
    found = included(title for _, title in rows)
    read_at = db.session.execute(select(func.max(SubscriptionGame.read_at))).scalar()
    return {'enabled': True, 'read_at': read_at.isoformat() if read_at else None,
            'included': {str(request_id): found[title] for request_id, title in rows if title in found}}


def start_subscription_reader(app):
    if not enabled():
        return None

    def run_once():
        try:
            with app.app_context():
                read = refresh()
                logger.info('[SUBSCRIPTIONS] Read %s titles in %s lists', sum(read.values()), len(read))
        except Exception as exc:  # noqa: BLE001 - tomorrow is another try
            logger.warning('[SUBSCRIPTIONS] Could not refresh: %s', type(exc).__name__)

    return _worker.start(run_once, interval=24 * 3600, delay=60)
