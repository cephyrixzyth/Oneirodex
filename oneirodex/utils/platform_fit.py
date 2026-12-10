"""Does a matched game's catalogue entry belong to its library's system?

A game keeps the IGDB platform names it was identified with (``Game.platforms``).
When none of them is the library's system but some are another system we know,
the match is probably for the wrong system: a Game Boy Advance title in a Super
Nintendo library, or a Master System folder matched to a TurboGrafx-16 game.

Names are matched leniently (IGDB has renamed several platforms, e.g. "Nintendo
Entertainment System (NES)" became "Nintendo Entertainment System"). A name we
do not recognize never flags a game: only a positively recognized other system
does.
"""
from __future__ import annotations

import re

# (pattern over the casefolded IGDB platform name, family). First match wins,
# so more specific names come before the names they contain.
_IGDB_NAME_RULES: tuple[tuple[re.Pattern[str], str], ...] = tuple(
    (re.compile(pattern), family) for pattern, family in (
        (r'^(?:new )?nintendo 3ds', 'N3DS'),
        (r'^nintendo dsi?\b', 'NDS'),
        (r'^nintendo 64|^64dd', 'N64'),
        (r'^super nintendo|^super famicom|^satellaview', 'SNES'),
        (r'^nintendo entertainment system|^family computer', 'NES'),
        (r'^game boy advance', 'GBA'),
        (r'^game boy colou?r', 'GBC'),
        (r'^game boy\b', 'GB'),
        (r'gamecube', 'NGC'),
        (r'^wii u\b', 'WII_U'),
        (r'^wii\b', 'WII'),
        (r'^nintendo switch', 'SWITCH'),
        (r'^virtual boy', 'VB'),
        (r'^pok[eé]mon mini', 'POKE_MINI'),
        (r'^sega 32x', 'SEGA_32X'),
        (r'^sega cd|mega-cd', 'SEGA_CD'),
        (r'mega drive|genesis', 'SEGA_MD'),
        (r'master system', 'SEGA_MS'),
        (r'game gear', 'SEGA_GG'),
        (r'^sega saturn', 'SEGA_SATURN'),
        (r'^dreamcast', 'SEGA_DC'),
        (r'^sg-1000', 'SEGA_SG1000'),
        (r'^sega pico', 'SEGA_PICO'),
        (r'^playstation vita', 'PSVITA'),
        (r'^playstation portable', 'PSP'),
        (r'^playstation 5', 'PS5'),
        (r'^playstation 4', 'PS4'),
        (r'^playstation 3', 'PS3'),
        (r'^playstation 2', 'PS2'),
        (r'^playstation$', 'PSX'),
        (r'^xbox series', 'XSX'),
        (r'^xbox one', 'XONE'),
        (r'^xbox 360', 'X360'),
        (r'^xbox$', 'XBOX'),
        (r'pc engine cd|turbografx-cd', 'PCE_CD'),
        (r'supergrafx', 'SUPERGRAFX'),
        (r'turbografx|pc engine', 'PCE'),
        (r'^pc-fx', 'PCFX'),
        (r'^neo geo cd', 'NEOGEO_CD'),
        (r'^neo geo pocket colou?r', 'NGPC'),
        (r'^neo geo pocket', 'NGP'),
        (r'^neo geo', 'NEOGEO'),
        (r'^arcade$', 'ARCADE'),
        (r'^atari 2600', 'ATARI_2600'),
        (r'^atari 5200', 'ATARI_5200'),
        (r'^atari 7800', 'ATARI_7800'),
        (r'^atari lynx', 'LYNX'),
        (r'^atari jaguar cd', 'JAGUAR_CD'),
        (r'^atari jaguar', 'JAGUAR'),
        (r'^wonderswan', 'WS'),
        (r'^colecovision', 'COLECO'),
        (r'^vectrex', 'VECTREX'),
        (r'^intellivision', 'INTV'),
        (r'^3do', 'THREEDO'),
        (r'^philips cd-i', 'CD_I'),
        (
            r'^pc \(microsoft windows\)|^dos$|^linux$|^mac$|^steamvr|^oculus|^meta quest'
            r'|^windows mixed reality|^web browser',
            'PC',
        ),
    )
)

# Library systems that also accept games listed only on a sibling system.
_ACCEPTS: dict[str, frozenset[str]] = {
    'PCWIN': frozenset({'PC'}),
    'PCDOS': frozenset({'PC'}),
    'MAC': frozenset({'PC'}),
    'GB': frozenset({'GB', 'GBC'}),
    'GBC': frozenset({'GBC', 'GB'}),
    'N3DS': frozenset({'N3DS', 'NDS'}),
    'SEGA_CD': frozenset({'SEGA_CD', 'SEGA_MD'}),
    'SEGA_32X': frozenset({'SEGA_32X', 'SEGA_MD'}),
    'SEGA_SG1000': frozenset({'SEGA_SG1000', 'SEGA_MS'}),
    'PCE': frozenset({'PCE', 'SUPERGRAFX'}),
    'SUPERGRAFX': frozenset({'SUPERGRAFX', 'PCE'}),
    'PCE_CD': frozenset({'PCE_CD', 'PCE'}),
    'NGP': frozenset({'NGP', 'NGPC'}),
    'NGPC': frozenset({'NGPC', 'NGP'}),
    'NEOGEO': frozenset({'NEOGEO', 'ARCADE'}),
    'NEOGEO_CD': frozenset({'NEOGEO_CD', 'NEOGEO'}),
    'ARCADE': frozenset({'ARCADE', 'NEOGEO'}),
    'JAGUAR_CD': frozenset({'JAGUAR_CD', 'JAGUAR'}),
}
_KNOWN_FAMILIES = frozenset(family for _pattern, family in _IGDB_NAME_RULES)


def igdb_platform_family(name: str | None) -> str | None:
    """Our family key for an IGDB platform name, or None when we do not know it."""
    folded = (name or '').strip().casefold()
    if not folded:
        return None
    for pattern, family in _IGDB_NAME_RULES:
        if pattern.search(folded):
            return family
    return None


def accepted_families(platform) -> frozenset[str]:
    """Families a library of ``platform`` holds; empty when we cannot judge it."""
    key = str(getattr(platform, 'name', None) or platform or '').strip().upper()
    if key in _ACCEPTS:
        return _ACCEPTS[key]
    return frozenset({key}) if key in _KNOWN_FAMILIES else frozenset()


def other_system_names(platform_names, library_platform) -> list[str] | None:
    """IGDB platform names that place a game on another system, or None when it fits.

    None also means "cannot tell": an unjudgeable library, no platform names,
    or names we do not recognize.
    """
    accepted = accepted_families(library_platform)
    names = [str(name).strip() for name in (platform_names or ()) if str(name or '').strip()]
    if not accepted or not names:
        return None
    recognized = [(name, igdb_platform_family(name)) for name in names]
    recognized = [(name, family) for name, family in recognized if family]
    if not recognized or any(family in accepted for _name, family in recognized):
        return None
    return sorted({name for name, _family in recognized}, key=str.casefold)


def game_other_system_names(game, library_platform) -> list[str] | None:
    return other_system_names(
        [getattr(platform, 'name', None) for platform in (getattr(game, 'platforms', None) or ())],
        library_platform,
    )


__all__ = [
    'accepted_families',
    'game_other_system_names',
    'igdb_platform_family',
    'other_system_names',
]
