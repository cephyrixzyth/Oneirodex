"""Wikidata as a keyless, last-resort metadata source (INSP-7b).

Wikidata is a public, CC0 knowledge base with no API key, so it fills the gap
for operators who never configured GiantBomb, MobyGames or TheGamesDB keys: a
title every keyed source missed can still get a one-line description, a
release date, a developer, a publisher and genres.

What it is not
--------------
* Not an identity source. A Wikidata hit never sets store ids or renames a
  game; the cascade's exact-title rule applies, and ambiguous titles (two items
  with the same English label) are skipped by the caller.
* Not a cover source. Wikidata images are mostly logos or screenshots of
  uncertain licence, so this returns no ``cover_url``.

One SPARQL request per lookup, matched on the exact English label of items that
are an instance of *video game* (Q7889). The public endpoint asks clients to
send a descriptive User-Agent and to keep request rates low; the ``wikidata``
host key in ``http_retry`` spaces calls out.
"""

from __future__ import annotations

import logging
import os
import re

logger = logging.getLogger(__name__)

WIKIDATA_SPARQL_URL = 'https://query.wikidata.org/sparql'
WIKIDATA_ITEM_URL = 'https://www.wikidata.org/wiki/{qid}'
USER_AGENT = 'Oneirodex/1.0 (self-hosted game library; metadata lookups)'

_QID = re.compile(r'Q\d+$')
_MAX_NAME = 200


def _sparql_literal(value: str) -> str:
    """Quote ``value`` as a SPARQL string literal."""
    escaped = (
        value.replace('\\', '\\\\')
        .replace('"', '\\"')
        .replace('\n', ' ')
        .replace('\r', ' ')
    )
    return f'"{escaped}"'


def build_query(name: str, limit: int) -> str:
    """SPARQL for video games whose English label is exactly ``name``."""
    return f"""
SELECT ?item ?itemDescription ?date ?devLabel ?pubLabel ?genreLabel WHERE {{
  ?item rdfs:label {_sparql_literal(name)}@en ;
        wdt:P31 wd:Q7889 .
  OPTIONAL {{ ?item wdt:P577 ?date . }}
  OPTIONAL {{ ?item wdt:P178 ?dev . }}
  OPTIONAL {{ ?item wdt:P123 ?pub . }}
  OPTIONAL {{ ?item wdt:P136 ?genre . }}
  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en". }}
}}
LIMIT {max(1, int(limit)) * 40}
""".strip()


def _value(binding: dict, key: str) -> str | None:
    cell = binding.get(key)
    if not isinstance(cell, dict):
        return None
    value = cell.get('value')
    if not isinstance(value, str):
        return None
    value = value.strip()
    # The label service echoes the bare QID when an item has no English label.
    if not value or _QID.fullmatch(value):
        return None
    return value


def _qid(binding: dict) -> str | None:
    cell = binding.get('item')
    if not isinstance(cell, dict):
        return None
    tail = str(cell.get('value') or '').rsplit('/', 1)[-1]
    return tail if _QID.fullmatch(tail) else None


def _date_only(value: str | None) -> str | None:
    if not value:
        return None
    match = re.match(r'^\+?(\d{4}-\d{2}-\d{2})', value)
    return match.group(1) if match else None


def parse_bindings(name: str, bindings: list, limit: int) -> list[dict]:
    """Group SPARQL rows (one per date/developer/publisher/genre combination) by item."""
    items: dict[str, dict] = {}
    for binding in bindings or []:
        if not isinstance(binding, dict):
            continue
        qid = _qid(binding)
        if not qid:
            continue
        item = items.get(qid)
        if item is None:
            if len(items) >= limit:
                continue
            item = items[qid] = {
                'qid': qid,
                'summary': None,
                'dates': [],
                'developers': [],
                'publishers': [],
                'genres': [],
            }
        if not item['summary']:
            item['summary'] = _value(binding, 'itemDescription')
        for key, bucket in (
            ('devLabel', 'developers'),
            ('pubLabel', 'publishers'),
            ('genreLabel', 'genres'),
        ):
            value = _value(binding, key)
            if value and value not in item[bucket]:
                item[bucket].append(value)
        date = _date_only(_value(binding, 'date'))
        if date and date not in item['dates']:
            item['dates'].append(date)

    hits = []
    for item in items.values():
        hit = {
            'source': 'wikidata',
            'id': item['qid'],
            'wikidata_id': item['qid'],
            'name': name,
            'url': WIKIDATA_ITEM_URL.format(qid=item['qid']),
        }
        if item['summary']:
            hit['summary'] = item['summary']
        if item['dates']:
            # Earliest publication date is the original release.
            hit['release_date'] = min(item['dates'])
        if item['developers']:
            hit['developer'] = item['developers'][0]
        if item['publishers']:
            hit['publisher'] = item['publishers'][0]
        if item['genres']:
            hit['genres'] = item['genres'][:6]
        hits.append(hit)
    return hits


def _live_lookups_allowed() -> bool:
    """No live calls from the test suite: scans there use real-looking titles."""
    return not os.environ.get('PYTEST_CURRENT_TEST')


def search_wikidata_games(game_name, limit=5):
    """Exact-label Wikidata video-game hits for ``game_name``; [] on any miss.

    Never raises: the cascade treats an exception as an errored source, but a
    network blip on a keyless fallback is simply a miss.
    """
    from oneirodex.utils.http_retry import request_with_backoff

    name = re.sub(r'\s+', ' ', str(game_name or '')).strip()
    if not name or len(name) > _MAX_NAME or not _live_lookups_allowed():
        return []
    try:
        limit = max(1, min(int(limit or 5), 10))
    except (TypeError, ValueError):
        limit = 5
    try:
        resp = request_with_backoff(
            WIKIDATA_SPARQL_URL,
            host_key='wikidata',
            params={'query': build_query(name, limit), 'format': 'json'},
            timeout=15,
            headers={
                'User-Agent': USER_AGENT,
                'Accept': 'application/sparql-results+json',
            },
        )
        if resp is None:
            return []
        payload = resp.json() if resp.content else {}
    except Exception as exc:  # noqa: BLE001
        logger.warning('Wikidata search error for %r: %s', name, exc)
        return []
    results = payload.get('results') if isinstance(payload, dict) else None
    bindings = results.get('bindings') if isinstance(results, dict) else None
    if not isinstance(bindings, list):
        return []
    return parse_bindings(name, bindings, limit)
