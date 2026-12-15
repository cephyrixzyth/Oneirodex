"""Theme icon artwork should not add detached edge decorations."""

import xml.etree.ElementTree as ET
from pathlib import Path

from scripts.theme_art.icons import GLYPHS, render_pack


def test_theme_glyphs_have_no_detached_edge_ornaments():
    for style in ('sprout', 'hairline', 'badge', 'orbit'):
        for name, svg in render_pack(style).items():
            root = ET.fromstring(svg)
            # One group holds the glyph itself; no leaf, corner marks, dial,
            # orbital ring, or other shapes are painted beside it.
            assert len(root) == 1, (style, name)
            assert root[0].tag.endswith('g'), (style, name)
            assert len(root[0]) == len(GLYPHS[name]), (style, name)


def test_shipped_theme_icons_match_the_ornament_free_drawings():
    base = Path(__file__).resolve().parents[1] / 'oneirodex/setup/icon_themes'
    for pack, style in (('sprout', 'sprout'), ('hairline', 'hairline'),
                        ('dial', 'badge'), ('orbit', 'orbit')):
        for name, svg in render_pack(style).items():
            assert (base / pack / 'icons' / f'{name}.svg').read_text(encoding='utf-8') == svg


def test_hand_drawn_packs_keep_distinct_whole_glyphs():
    base = Path(__file__).resolve().parents[1] / 'oneirodex/setup/icon_themes'
    for pack in ('filled', 'duotone', 'mono'):
        icons = base / pack / 'icons'
        # Discover and Wishlist must not share a drawing.
        assert (icons / 'discover.svg').read_text() != (icons / 'wishlist.svg').read_text(), pack
        for name in ('ownership', 'updates'):
            root = ET.fromstring((icons / f'{name}.svg').read_text(encoding='utf-8'))
            # The key's shaft and the refresh arc are stroked so they join the
            # head and arrowhead instead of floating beside them.
            assert any(child.get('stroke') == '#000' for child in root), (pack, name)
