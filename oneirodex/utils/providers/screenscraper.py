"""ScreenScraper as a ROM checksum identify source for console libraries.

ScreenScraper (screenscraper.fr) is the retro scraping database most frontends
use. Its ``jeuInfos`` call takes a ROM's CRC / MD5 / SHA-1 plus its file name,
size and system, and answers with the game: names per region, synopsis per
language, dates, developer, publisher, genres and media (box art, screenshots).

Identity rule: a ScreenScraper answer only counts when one of the dumps it
lists under ``jeu.roms`` carries one of *our* checksums. ``jeuInfos`` also
answers on a bare file name, which is a name guess, not an identity, and a
``notgame`` entry is never a game. Anything else is a miss.

Credentials: ScreenScraper requires an application (developer) id and password
on every call, issued by ScreenScraper to each program, plus an optional member
account that raises the daily quota and speed.

* ``SCREENSCRAPER_DEV_ID`` / ``SCREENSCRAPER_DEV_PASSWORD`` (required)
* ``SCREENSCRAPER_USER`` / ``SCREENSCRAPER_PASSWORD`` (optional, recommended)

With no developer credentials the source is off and every call is a miss.
Off under pytest unless a test patches the transport.
"""

from __future__ import annotations

import logging
import os
from typing import Any

logger = logging.getLogger(__name__)

SOURCE_ID = 'screenscraper'
API_BASE = 'https://api.screenscraper.fr/api2'
GAME_PAGE = 'https://www.screenscraper.fr/gameinfos.php?gameid={id}'
SOFTNAME = 'oneirodex'
TIMEOUT_SECONDS = 15

# Oneirodex platform keys to ScreenScraper ``systemeid`` values.
SYSTEM_IDS: dict[str, int] = {
    'NES': 3, 'SNES': 4, 'N64': 14, 'NGC': 13, 'WII': 16, 'WII_U': 18, 'SWITCH': 225,
    'GB': 9, 'GBC': 10, 'GBA': 12, 'NDS': 15, 'N3DS': 17, 'VB': 11,
    'POKE_MINI': 211, 'GAME_WATCH': 52,
    'SEGA_MD': 1, 'SEGA_MS': 2, 'SEGA_CD': 20, 'SEGA_32X': 19, 'SEGA_GG': 21,
    'SEGA_SATURN': 22, 'SEGA_DC': 23, 'SEGA_SG1000': 109,
    'ATARI_2600': 26, 'ATARI_5200': 40, 'ATARI_7800': 41, 'LYNX': 28, 'JAGUAR': 27,
    'JAGUAR_CD': 171, 'ATARI_ST': 42, 'ATARI_8BIT': 43,
    'PCE': 31, 'PCE_CD': 114, 'PCFX': 72, 'PC_98': 208,
    'NGP': 25, 'NGPC': 82, 'NEOGEO': 142, 'NEOGEO_CD': 70,
    'WS': 45, 'COLECO': 48, 'THREEDO': 29, 'VECTREX': 102, 'INTV': 115, 'CHAF': 80,
    'O2EM': 104, 'VICE_X64SC': 66, 'VICE_XVIC': 73, 'VICE_XPLUS4': 99, 'AMIGA': 64,
    'AMIGA_CD32': 130, 'XBOX': 32, 'X360': 33, 'PSX': 57, 'PS2': 58, 'PS3': 59, 'PSP': 61,
    'PSVITA': 62, 'ARCADE': 75, 'CD_I': 133, 'SUPERVISION': 207, 'MSX': 113,
    'ZX_SPECTRUM': 76, 'CPC': 65, 'APPLE_II': 86, 'X68000': 79, 'BBC_MICRO': 37,
    'ASTROCADE': 44, 'ARCADIA': 94, 'CREATIVISION': 241, 'ACTIONMAX': 81, 'DAPHNE': 49,
}

# Region / language preference when ScreenScraper lists several.
_REGIONS = ('us', 'wor', 'ss', 'eu', 'uk', 'jp')
_LANGUAGES = ('en', 'fr', 'de', 'es', 'it', 'pt')
_COVER_TYPES = ('box-2D', 'box-2D-front', 'mixrbv1', 'ss')


def _env(name: str) -> str:
    return (os.getenv(name) or '').strip()


def _testing() -> bool:
    from oneirodex.utils.runtime_config import get_runtime_config

    return bool((get_runtime_config() or {}).get('TESTING'))


def is_configured() -> bool:
    return bool(_env('SCREENSCRAPER_DEV_ID') and _env('SCREENSCRAPER_DEV_PASSWORD'))


def is_enabled() -> bool:
    if not is_configured():
        return False
    if (_env('ENABLE_SCREENSCRAPER') or '1').lower() in ('0', 'false', 'no', 'off'):
        return False
    if _testing() and _env('SCREENSCRAPER_IN_TESTS').lower() not in ('1', 'true', 'yes'):
        return False
    return True


def system_id_for(platform: str | None) -> int | None:
    return SYSTEM_IDS.get((platform or '').strip().upper())


def _auth_params() -> dict[str, str]:
    params = {
        'devid': _env('SCREENSCRAPER_DEV_ID'),
        'devpassword': _env('SCREENSCRAPER_DEV_PASSWORD'),
        'softname': SOFTNAME,
        'output': 'json',
    }
    user, password = _env('SCREENSCRAPER_USER'), _env('SCREENSCRAPER_PASSWORD')
    if user and password:
        params['ssid'] = user
        params['sspassword'] = password
    return params


def _pick(rows: Any, key: str, prefs: tuple[str, ...]) -> str | None:
    """Text of the row whose ``key`` (region / langue) ranks best."""
    if not isinstance(rows, list):
        return None
    best, best_rank = None, len(prefs) + 1
    for row in rows:
        if not isinstance(row, dict):
            continue
        text = row.get('text')
        if not isinstance(text, str) or not text.strip():
            continue
        tag = str(row.get(key) or '').strip().lower()
        rank = prefs.index(tag) if tag in prefs else len(prefs)
        if rank < best_rank:
            best, best_rank = text.strip(), rank
    return best


def _pick_media(medias: Any) -> str | None:
    if not isinstance(medias, list):
        return None
    best, best_rank = None, (len(_COVER_TYPES), len(_REGIONS) + 1)
    for media in medias:
        if not isinstance(media, dict) or media.get('type') not in _COVER_TYPES:
            continue
        url = media.get('url')
        if not isinstance(url, str) or not url.startswith('https://'):
            continue
        region = str(media.get('region') or '').lower()
        rank = (
            _COVER_TYPES.index(media['type']),
            _REGIONS.index(region) if region in _REGIONS else len(_REGIONS),
        )
        if rank < best_rank:
            best, best_rank = url, rank
    return best


def _strip_credentials(url: str | None) -> str | None:
    """Media URLs echo the account; never store them with credentials."""
    if not url:
        return url
    from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

    parts = urlparse(url)
    query = [
        (key, value) for key, value in parse_qsl(parts.query, keep_blank_values=True)
        if key not in ('devid', 'devpassword', 'ssid', 'sspassword', 'softname')
    ]
    return urlunparse(parts._replace(query=urlencode(query)))


def dump_matches(game: dict, hashes: dict) -> bool:
    """True when a dump listed for ``game`` carries one of our checksums."""
    wanted = {
        'romcrc': (hashes.get('crc') or '').strip().lower(),
        'rommd5': (hashes.get('md5') or '').strip().lower(),
        'romsha1': (hashes.get('sha1') or '').strip().lower(),
    }
    wanted = {key: value for key, value in wanted.items() if value}
    if not wanted:
        return False
    for dump in game.get('roms') or ():
        if not isinstance(dump, dict):
            continue
        if any(str(dump.get(key) or '').strip().lower() == value for key, value in wanted.items()):
            return True
    return False


def parse_game(game: Any, hashes: dict, *, identified: bool = False) -> dict | None:
    """Reduce a ``jeu`` object to an identify hit, or None when it is not ours.

    ``identified`` says the caller already tied a listed dump to our file some
    other way (its disc serial), so the checksum test is skipped.
    """
    if not isinstance(game, dict):
        return None
    if str(game.get('notgame') or '').lower() == 'true':
        return None
    if not identified and not dump_matches(game, hashes):
        return None
    name = _pick(game.get('noms'), 'region', _REGIONS)
    if not name:
        return None
    genres = []
    for genre in game.get('genres') or ():
        label = _pick((genre or {}).get('noms'), 'langue', _LANGUAGES) if isinstance(genre, dict) else None
        if label and label not in genres:
            genres.append(label)
    developer = (game.get('developpeur') or {}).get('text') if isinstance(game.get('developpeur'), dict) else None
    publisher = (game.get('editeur') or {}).get('text') if isinstance(game.get('editeur'), dict) else None
    game_id = game.get('id')
    return {
        'source': SOURCE_ID,
        'screenscraper_id': str(game_id) if game_id else None,
        'name': name,
        'summary': _pick(game.get('synopsis'), 'langue', _LANGUAGES),
        'release_date': _pick(game.get('dates'), 'region', _REGIONS),
        'developer': developer,
        'publisher': publisher,
        'genres': genres[:6],
        'cover_url': _strip_credentials(_pick_media(game.get('medias'))),
        'url': GAME_PAGE.format(id=game_id) if game_id else None,
    }


def serial_matches(game: dict, serial: str) -> bool:
    """True when a dump listed for ``game`` carries our disc serial."""
    from oneirodex.utils.disc_serial import normalize_serial

    wanted = normalize_serial(serial)
    if not wanted:
        return False
    for dump in game.get('roms') or ():
        if not isinstance(dump, dict):
            continue
        listed = str(dump.get('romserial') or '')
        if any(normalize_serial(part) == wanted for part in listed.replace(';', ',').split(',')):
            return True
    return False


def _fetch_game(params: dict[str, str]) -> dict | None:
    """One ``jeuInfos`` call. None on any miss, refusal, quota or error."""
    from oneirodex.utils.http_safe import safe_request
    from oneirodex.utils.security import validate_user_outbound_http_url

    try:
        response = safe_request(
            'GET',
            f'{API_BASE}/jeuInfos.php',
            params=params,
            validator=validate_user_outbound_http_url,
            timeout=TIMEOUT_SECONDS,
            headers={'Accept': 'application/json', 'User-Agent': 'Oneirodex'},
        )
    except Exception as exc:  # noqa: BLE001 -- blocked URL, DNS, timeout: a miss
        logger.info('ScreenScraper lookup failed: %s', type(exc).__name__)
        return None
    if response.status_code != 200:
        # 404 = unknown ROM; 401/403/423/426/429/430/431 = credentials, closed
        # API, outdated client or quota. All are a miss for this scan.
        if response.status_code != 404:
            logger.info('ScreenScraper answered HTTP %s', response.status_code)
        return None
    try:
        body = response.json()
    except ValueError:
        return None
    game = ((body or {}).get('response') or {}).get('jeu') if isinstance(body, dict) else None
    return game if isinstance(game, dict) else None


def lookup_by_hashes(
    hashes: dict | None,
    *,
    platform: str | None,
    rom_name: str | None = None,
    size: int | None = None,
) -> dict | None:
    """Identify a ROM by checksum. None on any miss, refusal, quota or error."""
    if not hashes or not is_enabled():
        return None
    system_id = system_id_for(platform)
    if system_id is None:
        return None
    params = _auth_params()
    params['systemeid'] = str(system_id)
    for key in ('crc', 'md5', 'sha1'):
        value = (hashes.get(key) or '').strip()
        if value:
            params[key] = value
    if not any(key in params for key in ('crc', 'md5', 'sha1')):
        return None
    if rom_name:
        params['romnom'] = rom_name
    if size:
        params['romtaille'] = str(int(size))
    params['romtype'] = 'rom'
    return parse_game(_fetch_game(params), hashes)


def lookup_by_serial(serial: str | None, *, platform: str | None) -> dict | None:
    """Identify a disc by its serial. None on any miss, refusal, quota or error.

    Counts only when ScreenScraper lists a dump carrying that serial, the same
    rule as a checksum.
    """
    if not serial or not is_enabled():
        return None
    system_id = system_id_for(platform)
    if system_id is None:
        return None
    params = _auth_params()
    params['systemeid'] = str(system_id)
    params['serialnum'] = serial
    params['romtype'] = 'iso'
    game = _fetch_game(params)
    if game is None or not serial_matches(game, serial):
        return None
    return parse_game(game, {}, identified=True)
