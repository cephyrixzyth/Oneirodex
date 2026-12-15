"""Onei story phase 4: the night city painted behind "no cover" covers."""
from PIL import Image

from oneirodex.utils import onei_cover_backdrop as backdrop


def test_place_is_stable_per_title_and_spreads_across_the_route():
    assert backdrop.place_for('Celeste') == backdrop.place_for('  celeste ')
    places = {backdrop.place_for(f'Game {i}') for i in range(30)}
    assert places == set(backdrop.PLACES)


def test_city_only_touches_the_foot_of_the_cover_and_lights_lamps_in_the_accent():
    base = Image.new('RGB', (600, 900), (10, 12, 20))
    accent = (255, 80, 150)
    out = backdrop.paint_city(base, accent, 'Celeste')
    assert out.size == base.size
    # The top two thirds (Onei's mark and the title) are untouched.
    assert out.crop((0, 0, 600, 600)).getextrema() == base.crop((0, 0, 600, 600)).getextrema()
    # Lamp glow pulls the lower band toward the accent's red.
    reds = [out.getpixel((x, y))[0] for x in range(0, 600, 10) for y in range(700, 900, 10)]
    assert max(reds) > 120
