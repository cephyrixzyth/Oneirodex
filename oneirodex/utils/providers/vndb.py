"""VNDB (the Visual Novel Database) as a keyless enrichment source.

Visual novels are thin on the general catalogues: Steam pages exist for some,
IGDB misses many, and fan translations have no store page at all. VNDB's public
Kana API needs no key for reads, so an exact-title visual novel can still get a
description, release date, developer and content tags.

Rules
-----
* Exact titles only: the hit's ``name`` is whichever VNDB title (main, original
  or any listed language title) equals the query, so the cascade's exact-title
  filter does the rest.
* Covers only when VNDB's own image flags rate them safe (no sexual or violent
  content votes above the lowest level). Anything else is left to other
  sources rather than shown on a household library page.
* Only non-spoiler content tags become genres.
"""

from __future__ import annotations

import logging
import os
import re

logger = logging.getLogger(__name__)

VNDB_VN_URL = 'https://api.vndb.org/kana/vn'
VNDB_ITEM_URL = 'https://vndb.org/{id}'
USER_AGENT = 'Oneirodex/1.0 (self-hosted game library; metadata lookups)'
FIELDS = (
    'id, title, alttitle, titles.title, description, released, '
    'developers.name, image.url, image.sexual, image.violence, '
    'tags.name, tags.rating, tags.spoiler, tags.category'
)
_MAX_NAME = 200
_BBCODE = re.compile(r'\[/?(?:url(?:=[^\]]*)?|spoiler|b|i|u|s|raw|code|quote)\]', re.I)


def clean_description(value: str | None) -> str | None:
    """Strip VNDB's BBCode-style markup and spoiler blocks."""
    if not value:
        return None
    text = re.sub(r'\[spoiler\].*?\[/spoiler\]', '', value, flags=re.I | re.S)
    text = _BBCODE.sub('', text)
    text = re.sub(r'\n{3,}', '\n\n', text).strip()
    return text or None


def _titles(item: dict) -> list[str]:
    out = []
    for value in (item.get('title'), item.get('alttitle')):
        if isinstance(value, str) and value.strip():
            out.append(value.strip())
    for entry in item.get('titles') or []:
        if isinstance(entry, dict) and isinstance(entry.get('title'), str) and entry['title'].strip():
            out.append(entry['title'].strip())
    return out


def _safe_cover(image) -> str | None:
    if not isinstance(image, dict):
        return None
    url = image.get('url')
    try:
        sexual = float(image.get('sexual') or 0)
        violence = float(image.get('violence') or 0)
    except (TypeError, ValueError):
        return None
    if not isinstance(url, str) or not url.startswith('https://'):
        return None
    if sexual >= 0.5 or violence >= 0.5:
        return None
    return url


def _genres(tags) -> list[str]:
    picked = []
    for tag in tags or []:
        if not isinstance(tag, dict):
            continue
        try:
            rating = float(tag.get('rating') or 0)
            spoiler = int(tag.get('spoiler') or 0)
        except (TypeError, ValueError):
            continue
        name = tag.get('name')
        if tag.get('category') != 'cont' or spoiler or rating < 2 or not isinstance(name, str):
            continue
        picked.append((rating, name))
    picked.sort(key=lambda pair: -pair[0])
    return [name for _rating, name in picked[:6]]


def parse_results(name: str, results: list, limit: int) -> list[dict]:
    needle = name.casefold()
    hits = []
    for item in results or []:
        if not isinstance(item, dict):
            continue
        vn_id = str(item.get('id') or '')
        if not re.fullmatch(r'v\d+', vn_id):
            continue
        if needle not in {title.casefold() for title in _titles(item)}:
            continue
        hit = {
            'source': 'vndb',
            'id': vn_id,
            'vndb_id': vn_id,
            'name': name,
            'url': VNDB_ITEM_URL.format(id=vn_id),
        }
        summary = clean_description(item.get('description'))
        if summary:
            hit['summary'] = summary
        released = item.get('released')
        if isinstance(released, str) and re.fullmatch(r'\d{4}(-\d{2}(-\d{2})?)?', released):
            hit['release_date'] = released
        devs = [d.get('name') for d in item.get('developers') or [] if isinstance(d, dict) and d.get('name')]
        if devs:
            hit['developer'] = devs[0]
        genres = _genres(item.get('tags'))
        if genres:
            hit['genres'] = genres
        cover = _safe_cover(item.get('image'))
        if cover:
            hit['cover_url'] = cover
        hits.append(hit)
        if len(hits) >= limit:
            break
    return hits


def _live_lookups_allowed() -> bool:
    return not os.environ.get('PYTEST_CURRENT_TEST')


def search_vndb_games(game_name, limit=5):
    """Exact-title VNDB hits for ``game_name``; [] on any miss. Never raises."""
    from oneirodex.utils.http_retry import throttle
    from oneirodex.utils.http_safe import safe_request
    from oneirodex.utils.security import validate_user_outbound_http_url

    name = re.sub(r'\s+', ' ', str(game_name or '')).strip()
    if not name or len(name) > _MAX_NAME or not _live_lookups_allowed():
        return []
    try:
        limit = max(1, min(int(limit or 5), 10))
    except (TypeError, ValueError):
        limit = 5
    try:
        throttle('vndb')
        resp = safe_request(
            'POST',
            VNDB_VN_URL,
            validator=validate_user_outbound_http_url,
            json={'filters': ['search', '=', name], 'fields': FIELDS, 'results': 10},
            timeout=12,
            headers={'User-Agent': USER_AGENT},
        )
        if resp.status_code != 200:
            return []
        payload = resp.json() if resp.content else {}
    except Exception as exc:  # noqa: BLE001
        logger.warning('VNDB search error for %r: %s', name, exc)
        return []
    results = payload.get('results') if isinstance(payload, dict) else None
    if not isinstance(results, list):
        return []
    return parse_results(name, results, limit)
