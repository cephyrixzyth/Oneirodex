"""What the code on a box stands for.

The household's own answers come first. Asking UPCitemdb, a public product
list, is off unless ``ENABLE_BARCODE_LOOKUP`` is true: it sends the code, and
nothing else, to them. Their free service needs no account and answers 100
codes a day.
"""
from __future__ import annotations

import logging
import os
import re

from sqlalchemy import select

from oneirodex.models import Game, KnownBarcode, Library, UserGameCopy
from oneirodex.platform import LibraryPlatform as Platform
from oneirodex.runtime_native.db_session import native_db as db

LOOKUP_URL = 'https://api.upcitemdb.com/prod/trial/lookup'

logger = logging.getLogger(__name__)

#: What shops write for a system. The longer names come first.
_SYSTEMS = (
    ('nintendo switch', Platform.SWITCH), ('switch', Platform.SWITCH),
    ('playstation 5', Platform.PS5), ('ps5', Platform.PS5), ('playstation 4', Platform.PS4), ('ps4', Platform.PS4),
    ('playstation 3', Platform.PS3), ('ps3', Platform.PS3), ('playstation 2', Platform.PS2), ('ps2', Platform.PS2),
    ('playstation vita', Platform.PSVITA), ('ps vita', Platform.PSVITA), ('psp', Platform.PSP),
    ('playstation', Platform.PSX), ('ps1', Platform.PSX), ('psx', Platform.PSX),
    ('xbox series x', Platform.XSX), ('xbox one', Platform.XONE), ('xbox 360', Platform.X360), ('xbox', Platform.XBOX),
    ('nintendo wii u', Platform.WII_U), ('wii u', Platform.WII_U), ('nintendo wii', Platform.WII),
    ('wii', Platform.WII), ('nintendo gamecube', Platform.NGC), ('gamecube', Platform.NGC),
    ('nintendo 64', Platform.N64), ('n64', Platform.N64), ('super nintendo', Platform.SNES), ('snes', Platform.SNES),
    ('nintendo 3ds', Platform.N3DS), ('3ds', Platform.N3DS), ('nintendo ds', Platform.NDS),
    ('game boy advance', Platform.GBA), ('gameboy advance', Platform.GBA), ('gba', Platform.GBA),
    ('game boy color', Platform.GBC), ('gameboy color', Platform.GBC), ('game boy', Platform.GB),
    ('gameboy', Platform.GB), ('dreamcast', Platform.SEGA_DC), ('sega saturn', Platform.SEGA_SATURN),
    ('sega genesis', Platform.SEGA_MD), ('mega drive', Platform.SEGA_MD), ('nes', Platform.NES),
)
_SHOP_WORDS = ('video game', 'video games', 'pre-owned', 'preowned', 'used', 'brand new', 'new', 'refurbished',
               'physical edition', 'for', 'sony', 'microsoft', 'sega', 'nintendo')
#: A name part that is only a system or shop talk, at the end of what a shop calls the game.
_TAIL = re.compile(r'[\s\-–—:|,/(\[]+(' + '|'.join(
    re.escape(word) for word in sorted([name for name, _platform in _SYSTEMS] + list(_SHOP_WORDS), key=len, reverse=True)
) + r')[\s)\]]*$', re.IGNORECASE)


def lookup_enabled() -> bool:
    return str(os.getenv('ENABLE_BARCODE_LOOKUP', '')).strip().lower() in ('1', 'true', 'yes', 'on')


def clean(value) -> str:
    """The code as 13 or 14 digits, or ValueError when it was misread."""
    code = re.sub(r'[\s-]', '', str(value or ''))
    if not re.fullmatch(r'[0-9]{8}|[0-9]{12,14}', code):
        raise ValueError('A barcode has 8, 12, 13 or 14 digits')
    digits = [int(digit) for digit in reversed(code)]
    if (sum(digits[0::2]) + 3 * sum(digits[1::2])) % 10:
        raise ValueError('That is not a whole barcode. Check the digits and try again.')
    # An American 12-digit code is the same code as 13 digits with a zero in front.
    return code if len(code) == 14 or len(code) == 8 else code.zfill(13)


def read_title(text: str) -> tuple[str, str | None]:
    """(the game, its system) out of what a shop calls it."""
    title, system = ' '.join(str(text or '').split())[:255], None
    names = dict(_SYSTEMS)
    while (tail := _TAIL.search(title)) and tail.start() > 0:
        system = system or names.get(tail.group(1).lower())
        title = title[:tail.start()].rstrip(' -–—:|,/([')
    return title, system.value if system else None


def _ask_outside(code: str) -> str | None:
    from oneirodex.utils.http_retry import request_with_backoff
    from oneirodex.utils.store_deals import USER_AGENT

    response = request_with_backoff(LOOKUP_URL, host_key='upcitemdb', params={'upc': code}, max_retries=1,
                                    headers={'User-Agent': USER_AGENT, 'Accept': 'application/json'})
    if response is None:
        raise ValueError('The barcode list cannot be reached right now. Type the name instead.')
    if response.status_code == 429:
        raise ValueError('The barcode list has answered enough for today. Type the name instead.')
    try:
        items = response.json().get('items') if response.status_code == 200 else None
    except (ValueError, AttributeError):
        items = None
    title = items[0].get('title') if isinstance(items, list) and items and isinstance(items[0], dict) else None
    return title if isinstance(title, str) else None


def find(user, value) -> dict:
    """What is known about a code: a game of the library, a name, or nothing yet."""
    from oneirodex.utils.library_acl import user_can_access_game

    code = clean(value)
    found = {'code': code, 'title': None, 'system': None, 'game': None, 'source': None, 'mine': 0,
             'online': lookup_enabled()}
    known = db.session.get(KnownBarcode, code)
    if known is not None:
        game = db.session.execute(select(Game).filter_by(uuid=known.game_uuid)).scalars().first() \
            if known.game_uuid else None
        if game is None:
            found.update(title=known.title, system=known.system, source='household')
        elif user_can_access_game(user, game):
            library = db.session.execute(select(Library).filter_by(uuid=game.library_uuid)).scalars().first()
            found.update(title=game.name, source='household', game={'uuid': game.uuid, 'name': game.name},
                         system=library.platform.value if library and library.platform else None)
        else:
            # Somebody else's game. Its name is not this member's to know.
            return found
    elif found['online']:
        title = _ask_outside(code)
        if title:
            found['title'], found['system'] = read_title(title)
            found['source'] = 'upcitemdb'
    found['mine'] = len(db.session.execute(select(UserGameCopy.id).filter_by(
        user_id=user.id, barcode=code)).scalars().all())
    return found


def remember(copy: UserGameCopy) -> None:
    """Keep what a member said a code is. A game of the library beats a bare name."""
    known = db.session.get(KnownBarcode, copy.barcode)
    if known is None:
        db.session.add(KnownBarcode(code=copy.barcode, title=copy.title or '', system=copy.system,
                                    game_uuid=copy.game_uuid))
    elif copy.game_uuid and not known.game_uuid:
        known.title, known.system, known.game_uuid = copy.title or known.title, copy.system, copy.game_uuid
