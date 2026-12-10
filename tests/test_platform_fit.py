"""platform_fit: is a matched game's catalogue entry for its library's system?"""
import pytest

from oneirodex.platform import LibraryPlatform as P
from oneirodex.utils.platform_fit import accepted_families, igdb_platform_family, other_system_names


@pytest.mark.parametrize('name, family', [
    ('Super Nintendo Entertainment System (SNES)', 'SNES'),
    ('Super Nintendo Entertainment System', 'SNES'),
    ('Super Famicom', 'SNES'),
    ('Nintendo Entertainment System (NES)', 'NES'),
    ('Family Computer (FAMICOM)', 'NES'),
    ('Family Computer Disk System', 'NES'),
    ('Nintendo 64', 'N64'),
    ('Nintendo DS', 'NDS'),
    ('Nintendo 3DS', 'N3DS'),
    ('New Nintendo 3DS', 'N3DS'),
    ('Game Boy', 'GB'),
    ('Game Boy Color', 'GBC'),
    ('Game Boy Advance', 'GBA'),
    ('Wii', 'WII'),
    ('Wii U', 'WII_U'),
    ('Nintendo GameCube', 'NGC'),
    ('Sega Mega Drive/Genesis', 'SEGA_MD'),
    ('Sega Master System/Mark III', 'SEGA_MS'),
    ('Sega Master System', 'SEGA_MS'),
    ('Sega 32X', 'SEGA_32X'),
    ('Sega CD', 'SEGA_CD'),
    ('PlayStation', 'PSX'),
    ('PlayStation 2', 'PS2'),
    ('PlayStation Portable', 'PSP'),
    ('PlayStation Vita', 'PSVITA'),
    ('TurboGrafx-16/PC Engine', 'PCE'),
    ('Turbografx-16/PC Engine CD', 'PCE_CD'),
    ('PC Engine SuperGrafx', 'SUPERGRAFX'),
    ('Neo Geo MVS', 'NEOGEO'),
    ('Neo Geo AES', 'NEOGEO'),
    ('Neo Geo CD', 'NEOGEO_CD'),
    ('Neo Geo Pocket Color', 'NGPC'),
    ('Xbox', 'XBOX'),
    ('Xbox Series X|S', 'XSX'),
    ('PC (Microsoft Windows)', 'PC'),
    ('DOS', 'PC'),
    ('Android', None),
    ('', None),
])
def test_igdb_platform_family(name, family):
    assert igdb_platform_family(name) == family


def test_other_system_names():
    assert other_system_names(['Game Boy Advance'], P.SNES) == ['Game Boy Advance']
    assert other_system_names(['Super Famicom', 'Game Boy Advance'], P.SNES) is None
    assert other_system_names(['TurboGrafx-16/PC Engine'], P.SEGA_MS) == ['TurboGrafx-16/PC Engine']
    assert other_system_names(['Nintendo Switch', 'Android'], P.PCWIN) == ['Nintendo Switch']
    # Siblings a library also holds.
    assert other_system_names(['Game Boy'], P.GBC) is None
    assert other_system_names(['Arcade'], P.NEOGEO) is None
    assert other_system_names(['Mac'], P.PCWIN) is None
    # Cannot tell: unknown names, no names, or a library we cannot judge.
    assert other_system_names(['Android', 'iOS'], P.PCWIN) is None
    assert other_system_names([], P.SNES) is None
    assert other_system_names(['Game Boy Advance'], P.OTHER) is None
    assert accepted_families(P.OTHER) == frozenset()
