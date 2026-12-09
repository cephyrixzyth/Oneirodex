"""Manual identify: look a game up by its Steam app ID or GOG product ID.

Store name searches only match titles, so an operator who knows the exact store
entry had no way to ask for it. These helpers run only from the admin metadata
search, never from scans, so a folder called "1942" is still searched by name.
"""
import re

from oneirodex.utils.http_retry import request_with_backoff

_STEAM_ID_RE = re.compile(
    r'^\s*(?:steam\s*:\s*|(?:https?://)?store\.steampowered\.com/app/)?(\d{1,10})(?:[/?#].*)?\s*$',
    re.IGNORECASE,
)
_GOG_ID_RE = re.compile(r'^\s*(?:gog\s*:\s*)?(\d{5,12})\s*$', re.IGNORECASE)
_GOG_URL_RE = re.compile(
    r'^\s*(?:https?://)?(?:www\.)?gog\.com/(?:[a-z]{2}/)?game/([a-z0-9_-]+)', re.IGNORECASE,
)


def steam_app_id_from_term(term: str | None) -> int | None:
    """A Steam app ID typed as 220, steam:220 or a store.steampowered.com/app/220 link."""
    match = _STEAM_ID_RE.match(term or '')
    if not match:
        return None
    value = int(match.group(1))
    return value if value > 0 else None


def gog_product_id_from_term(term: str | None) -> int | None:
    """A GOG product ID typed as 1207658924 or gog:1207658924."""
    match = _GOG_ID_RE.match(term or '')
    return int(match.group(1)) if match else None


def gog_search_term(term: str | None) -> str:
    """A gog.com/game/<slug> link becomes its slug's words; other terms are unchanged."""
    match = _GOG_URL_RE.match(term or '')
    if not match:
        return term or ''
    return match.group(1).replace('_', ' ').replace('-', ' ').strip()


def steam_hit_for_app_id(app_id: int) -> dict | None:
    """One manual-identify result for a Steam app ID, or None when Steam has no entry."""
    from oneirodex.utils.item_kind import infer_item_kind_from_steam_type, steam_type_is_software
    from oneirodex.utils.steam_lookup import fetch_steam_app_details

    details = fetch_steam_app_details(app_id, timeout=6.0)
    if not details:
        return None
    steam_type = details.get('steam_type')
    name = details.get('name')
    hit = {
        'source': 'steam',
        'id': app_id,
        'name': name,
        'url': f'https://store.steampowered.com/app/{app_id}/',
        'cover_url': details.get('header_image'),
        'summary': details.get('short_description'),
        'steam_app_id': app_id,
        'steam_type': steam_type,
        'item_kind': infer_item_kind_from_steam_type(steam_type, name=name),
        'is_software': steam_type_is_software(steam_type),
        'match_mode': 'app_id',
    }
    developers = details.get('developers') or []
    publishers = details.get('publishers') or []
    if developers:
        hit['developer'] = developers[0]
    if publishers:
        hit['publisher'] = publishers[0]
    if details.get('genres'):
        hit['genres'] = details['genres']
    if details.get('release_date'):
        hit['release_date'] = details['release_date']
    return hit


def gog_hit_for_product_id(product_id: int) -> dict | None:
    """One manual-identify result for a GOG product ID, or None when GOG has no entry."""
    resp = request_with_backoff(
        f'https://api.gog.com/products/{product_id}',
        host_key='gog',
        params={'expand': 'description'},
        timeout=6,
    )
    if resp is None or getattr(resp, 'status_code', 200) != 200:
        return None
    try:
        data = resp.json()
    except ValueError:
        return None
    if not isinstance(data, dict):
        return None
    title = data.get('title')
    if not isinstance(title, str) or not title.strip():
        return None
    slug = data.get('slug')
    links = data.get('links') if isinstance(data.get('links'), dict) else {}
    images = data.get('images') if isinstance(data.get('images'), dict) else {}
    description = data.get('description') if isinstance(data.get('description'), dict) else {}
    cover = images.get('logo2x') or images.get('logo') or None
    if isinstance(cover, str) and cover.startswith('//'):
        cover = f'https:{cover}'
    hit = {
        'source': 'gog',
        'id': product_id,
        'name': title.strip(),
        'url': links.get('product_card') or (f'https://www.gog.com/game/{slug}' if slug else None),
        'cover_url': cover,
        'summary': None,
        'gog_id': product_id,
        'slug': slug,
        'match_mode': 'product_id',
    }
    lead = description.get('lead')
    if isinstance(lead, str) and lead.strip():
        hit['summary'] = re.sub(r'<[^>]+>', ' ', lead).strip()
    release = data.get('release_date')
    if isinstance(release, str) and release[:4].isdigit():
        hit['release_date'] = release[:10]
    return hit
