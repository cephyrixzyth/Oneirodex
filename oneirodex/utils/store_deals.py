"""Deep store discounts for Discover (CheapShark + IsThereAnyDeal, read-only).

CheapShark is keyless and always on. IsThereAnyDeal joins when the operator
sets ``ITAD_API_KEY``; it adds historical-low flags and wider store coverage.

Never checkout, never DRM download queues, never Game.store_specs prices.
Articles only: HTTPS redirect to the store product page. Ownership register
filters titles the household already owns (INSP-8).
"""

from __future__ import annotations

import logging
import os
import threading
import time
from typing import Any
from decimal import Decimal, InvalidOperation

from sqlalchemy import select

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.models import UserOwnedTitle
from oneirodex.utils.http_retry import request_with_backoff

CHEAPSHARK_DEALS_URL = 'https://www.cheapshark.com/api/1.0/deals'
# Steam, GOG, Humble Store, Epic Games Store
CHEAPSHARK_STORE_IDS = '1,7,11,25'
MIN_SAVINGS_PERCENT = 75.0
CACHE_TTL_SEC = 900
# After a failed pull, answer from the cache this long before asking again, so
# Discover does not wait on a store that is down for every member.
RETRY_AFTER_FAILURE_SEC = 120
# CheapShark 400s python-requests / curl default UAs. Same house string as
# Giant Bomb / secondary scrapers.
USER_AGENT = 'Oneirodex/1.0 (self-hosted library)'
# Their Savings sort treats desc=0 as steepest-first. desc=1 returns 0% off.

ITAD_DEALS_URL = 'https://api.isthereanydeal.com/deals/v2'
# IsThereAnyDeal shop ids: Steam, GOG, Humble Store, Epic Games Store.
ITAD_SHOP_IDS = '61,35,37,16'
_ITAD_STORE_BY_ID = {61: 'steam', 35: 'gog', 37: 'humble', 16: 'epic'}

logger = logging.getLogger(__name__)

_STORE_BY_ID = {
    '1': 'steam',
    '7': 'gog',
    '11': 'humble',
    '25': 'epic',
}

_cache_lock = threading.Lock()
# next_fetch is a time.monotonic() value; None means nothing was pulled yet.
_cache: dict[str, Any] = {'next_fetch': None, 'rows': []}


def _normalize_title(value: str) -> str:
    return ' '.join(''.join(ch.lower() if ch.isalnum() else ' ' for ch in (value or '')).split())


def fetch_cheapshark_deals(
    *,
    min_savings: float = MIN_SAVINGS_PERCENT,
    page_size: int = 60,
) -> list[dict[str, Any]] | None:
    """Live CheapShark deals at or above ``min_savings`` percent off.

    ``None`` is a transport or parse failure. An empty list is an honest
    pull with no qualifying deals.
    """
    response = request_with_backoff(
        CHEAPSHARK_DEALS_URL,
        host_key='cheapshark',
        params={
            'storeID': CHEAPSHARK_STORE_IDS,
            'pageSize': str(page_size),
            'sortBy': 'Savings',
            'desc': '0',
        },
        timeout=8,
        max_retries=2,
        headers={'User-Agent': USER_AGENT},
    )
    if response is None:
        return None
    try:
        payload = response.json()
    except ValueError:
        return None
    if not isinstance(payload, list):
        return None

    out: list[dict[str, Any]] = []
    for row in payload:
        if not isinstance(row, dict):
            continue
        try:
            savings = float(row.get('savings') or 0)
        except (TypeError, ValueError):
            continue
        if savings < min_savings:
            continue
        try:
            sale_price = Decimal(str(row.get('salePrice')))
        except (InvalidOperation, TypeError, ValueError):
            continue
        # Free promotions have their own Discover shelf. CheapShark can return
        # them alongside deep discounts, which otherwise duplicates the same
        # offer in both rows.
        if not sale_price.is_finite() or sale_price <= 0:
            continue
        deal_id = str(row.get('dealID') or '').strip()
        title = str(row.get('title') or '').strip()
        if not deal_id or not title:
            continue
        store_id = str(row.get('storeID') or '')
        store = _STORE_BY_ID.get(store_id, 'other')
        steam_app = str(row.get('steamAppID') or '').strip() or None
        thumb = str(row.get('thumb') or '').strip() or None
        # CheapShark's ``thumb`` is the short Steam capsule (roughly 460x215),
        # which reads as a banner inside Discover's 2:3 poster tile. Steam's
        # public library capsule is the matching portrait asset. Keep the
        # CheapShark image as a fallback for apps without that artwork.
        portrait = (
            f'https://cdn.cloudflare.steamstatic.com/steam/apps/{steam_app}/library_600x900_2x.jpg'
            if steam_app and steam_app.isdigit()
            else None
        )
        out.append({
            'deal_id': deal_id,
            'title': title,
            'store': store,
            'savings': round(savings),
            'sale_price': str(sale_price),
            'normal_price': str(row.get('normalPrice') or ''),
            'steam_app_id': steam_app,
            'image_url': portrait or thumb,
            'image_fallback_url': thumb if portrait else None,
            'href': f'https://www.cheapshark.com/redirect?dealID={deal_id}',
        })
    return out


def itad_api_key() -> str:
    return (os.getenv('ITAD_API_KEY') or '').strip()


def itad_country() -> str:
    value = (os.getenv('ITAD_COUNTRY') or 'US').strip().upper()
    return value if len(value) == 2 and value.isalpha() else 'US'


def _money(value: Any) -> Decimal | None:
    if not isinstance(value, dict):
        return None
    try:
        amount = Decimal(str(value.get('amount')))
    except (InvalidOperation, TypeError, ValueError):
        return None
    return amount if amount.is_finite() else None


def fetch_itad_deals(
    *,
    min_savings: float = MIN_SAVINGS_PERCENT,
    limit: int = 60,
) -> list[dict[str, Any]] | None:
    """IsThereAnyDeal deals at or above ``min_savings`` percent off.

    Returns ``[]`` without a network call when no API key is set. ``None``
    is a transport or parse failure, same contract as CheapShark.
    """
    key = itad_api_key()
    if not key:
        return []
    response = request_with_backoff(
        ITAD_DEALS_URL,
        host_key='isthereanydeal',
        params={
            'key': key,
            'country': itad_country(),
            'shops': ITAD_SHOP_IDS,
            'sort': '-cut',
            'limit': str(limit),
            'mature': 'false',
        },
        timeout=8,
        max_retries=2,
        headers={'User-Agent': USER_AGENT},
    )
    if response is None:
        return None
    try:
        payload = response.json()
    except ValueError:
        return None
    rows = payload.get('list') if isinstance(payload, dict) else None
    if not isinstance(rows, list):
        logger.info('IsThereAnyDeal returned an unexpected deals payload')
        return None

    out: list[dict[str, Any]] = []
    for row in rows:
        if not isinstance(row, dict) or row.get('type') not in (None, 'game'):
            continue
        deal = row.get('deal')
        if not isinstance(deal, dict):
            continue
        try:
            cut = float(deal.get('cut') or 0)
        except (TypeError, ValueError):
            continue
        if cut < min_savings:
            continue
        price = _money(deal.get('price'))
        if price is None or price <= 0:
            continue
        regular = _money(deal.get('regular'))
        title = str(row.get('title') or '').strip()
        game_id = str(row.get('id') or '').strip()
        url = str(deal.get('url') or '').strip()
        if not title or not game_id or not url.startswith('https://'):
            continue
        shop = deal.get('shop') if isinstance(deal.get('shop'), dict) else {}
        try:
            shop_id = int(shop.get('id'))
        except (TypeError, ValueError):
            shop_id = -1
        history_low = _money(deal.get('historyLow'))
        assets = row.get('assets') if isinstance(row.get('assets'), dict) else {}
        image = None
        for asset_key in ('boxart', 'banner600', 'banner400', 'banner300'):
            candidate = str(assets.get(asset_key) or '').strip()
            if candidate.startswith('https://'):
                image = candidate
                break
        out.append({
            'deal_id': f'itad-{game_id}-{shop_id}',
            'title': title,
            'store': _ITAD_STORE_BY_ID.get(shop_id, 'other'),
            'savings': round(cut),
            'sale_price': str(price),
            'normal_price': str(regular) if regular is not None else '',
            'steam_app_id': None,
            'image_url': image,
            'image_fallback_url': None,
            'href': url,
            'source': 'itad',
            'historical_low': history_low is not None and price <= history_low,
        })
    return out


def merge_deal_rows(*sources: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    """One row per (title, store), steepest cut first.

    Earlier sources win ties, so pass CheapShark first: it carries the Steam
    app id the ownership filter keys on. A later row still lends its
    historical-low flag to the kept row.
    """
    merged: dict[tuple[str, str], dict[str, Any]] = {}
    order: list[tuple[str, str]] = []
    for rows in sources:
        for row in rows or []:
            key = (_normalize_title(row.get('title') or ''), row.get('store') or '')
            if not key[0]:
                continue
            kept = merged.get(key)
            if kept is None:
                merged[key] = dict(row)
                order.append(key)
                continue
            if row.get('historical_low'):
                kept['historical_low'] = True
    rows_out = [merged[key] for key in order]
    rows_out.sort(key=lambda r: -int(r.get('savings') or 0))
    return rows_out


def resolve_deal_portraits(rows: list[dict[str, Any]] | None) -> None:
    """Point Steam deals at their real 2×3 capsule, in place.

    The guessed ``library_600x900_2x.jpg`` path 404s for most newer apps, so
    the tile fell back to CheapShark's short banner and letterboxed. One
    batched store call gives the real path; an app with no tall capsule goes
    straight to the banner. A failed call keeps the guess and its fallback.
    """
    from oneirodex.utils.steam_lookup import steam_portraits_for_apps

    steam_rows = [r for r in rows or [] if str(r.get('steam_app_id') or '').isdigit()]
    if not steam_rows:
        return
    found = steam_portraits_for_apps([r['steam_app_id'] for r in steam_rows])
    for row in steam_rows:
        appid = row['steam_app_id']
        if appid not in found:
            continue
        if found[appid]:
            row['image_url'] = found[appid]
        elif row.get('image_fallback_url'):
            row['image_url'] = row['image_fallback_url']
            row['image_fallback_url'] = None


def _fetch_all_deals() -> list[dict[str, Any]] | None:
    cheapshark = fetch_cheapshark_deals()
    resolve_deal_portraits(cheapshark)
    itad = fetch_itad_deals()
    # A CheapShark failure with nothing from ITAD (no key, or no rows) is
    # still a failure: keep the last good snapshot.
    if cheapshark is None and not itad:
        return None
    return merge_deal_rows(cheapshark, itad)


def cached_deep_discounts(*, force: bool = False) -> list[dict[str, Any]]:
    now = time.monotonic()
    with _cache_lock:
        next_fetch = _cache['next_fetch']
        if not force and next_fetch is not None and now < next_fetch:
            return list(_cache['rows'])
    fetched = _fetch_all_deals()
    with _cache_lock:
        if fetched is None:
            # CheapShark 400/timeout must not wipe a good snapshot, or
            # Discover hides the shelf until the next successful poll.
            _cache['next_fetch'] = time.monotonic() + RETRY_AFTER_FAILURE_SEC
            return list(_cache['rows'])
        _cache['next_fetch'] = time.monotonic() + CACHE_TTL_SEC
        _cache['rows'] = list(fetched)
        return list(fetched)


def refresh_deep_discounts() -> int:
    """Force a CheapShark pull. Used by the boot poller."""
    return len(cached_deep_discounts(force=True))


def _owned_keys(user) -> tuple[set[tuple[str, str]], set[str]]:
    """(store, external_app_id) pairs and normalised titles the user owns."""
    if user is None or getattr(user, 'id', None) is None:
        return set(), set()
    rows = db.session.execute(
        select(UserOwnedTitle.store, UserOwnedTitle.external_app_id, UserOwnedTitle.name)
        .where(UserOwnedTitle.user_id == user.id)
    ).all()
    pairs: set[tuple[str, str]] = set()
    titles: set[str] = set()
    for store, app_id, name in rows:
        store_key = (store or '').strip().lower()
        app_key = (app_id or '').strip()
        if store_key and app_key:
            pairs.add((store_key, app_key))
        norm = _normalize_title(name or '')
        if norm:
            titles.add(norm)
    return pairs, titles


def list_deep_discount_articles(user, *, limit: int = 20) -> list[dict[str, Any]]:
    """Article payloads for the Discover ``store_deals`` shelf."""
    owned_pairs, owned_titles = _owned_keys(user)
    articles: list[dict[str, Any]] = []
    for deal in cached_deep_discounts():
        store = deal['store']
        steam_app = deal.get('steam_app_id')
        if store == 'steam' and steam_app and (store, steam_app) in owned_pairs:
            continue
        if _normalize_title(deal['title']) in owned_titles:
            continue
        savings = int(deal['savings'])
        summary = f"{savings}% off · was {deal['normal_price']} · now {deal['sale_price']}"
        if not deal['normal_price']:
            summary = f"{savings}% off · now {deal['sale_price']}"
        if deal.get('historical_low'):
            summary += ' · lowest price yet'
        articles.append({
            'kind': 'deal',
            'id': f"deal-{deal['deal_id']}",
            'title': deal['title'],
            'summary': summary,
            'image_url': deal.get('image_url'),
            'image_fallback_url': deal.get('image_fallback_url'),
            'href': deal['href'],
            'store': store,
            'savings': savings,
            'published_at': None,
        })
        if len(articles) >= limit:
            break
    return articles
