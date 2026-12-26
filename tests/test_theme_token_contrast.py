"""WCAG contrast guarantees for the --od-* semantic status tokens.

The admin stylesheets render status text (scan failed, log level error, server
resource warnings) directly in --od-success/--od-danger/--od-warning/--od-info.
The dark themes inherit those tokens unchanged from the source od-tokens.css and
the light ones share a second set, so each theme is checked on its own surfaces. These tests pin that down: nudging a
token or adding a preset with a lighter surface fails here rather than in a
user's browser.

Filesystem-only — reads the tracked source theme, never the runtime output.
"""

import itertools
import math
import os
import re
from pathlib import Path

import pytest

from oneirodex.utils.preset_themes import (
    LIGHT_BASE_VARS,
    LIGHT_SCHEME_TOKENS,
    PRESET_THEMES,
    build_preset,
    is_light_preset,
    preset_tokens,
)

SOURCE_TOKENS_CSS = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    'oneirodex', 'setup', 'default_theme', 'css', 'od-tokens.css',
)

# WCAG 2.1 minimums.
AA_BODY = 4.5
AA_LARGE_AND_UI = 3.0

SEMANTIC_TOKENS = ('od-success', 'od-danger', 'od-warning', 'od-info')


def _srgb_to_linear(channel):
    c = channel / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _rgb(hex_colour):
    h = hex_colour.lstrip('#')
    if len(h) == 3:
        h = ''.join(ch * 2 for ch in h)
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def relative_luminance(hex_colour):
    r, g, b = (_srgb_to_linear(c) for c in _rgb(hex_colour))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast_ratio(foreground, background):
    a, b = relative_luminance(foreground), relative_luminance(background)
    lighter, darker = max(a, b), min(a, b)
    return (lighter + 0.05) / (darker + 0.05)


def read_source_tokens():
    """The --od-* values as declared in the tracked default theme.

    The pattern matched `--gt-*` until the legacy-naming rename moved every
    token to `--od-*`. Nothing matched after that, so this returned an empty
    dict and every assertion below failed on a missing token rather than on a
    real contrast result — the ratchet was loud and inert at the same time.
    """
    with open(SOURCE_TOKENS_CSS, 'r', encoding='utf-8') as fh:
        css = fh.read()
    return dict(re.findall(r'--(od-[a-z0-9-]+)\s*:\s*([^;]+);', css))


def theme_palettes():
    """Every shipped theme's own tokens: the defaults, then each preset over them."""
    source = read_source_tokens()
    return {'default': source} | {
        preset['slug']: source | preset_tokens(preset) for preset in PRESET_THEMES
    }


SURFACES = ('od-bg', 'od-surface', 'od-surface-2')
TEXT_TOKENS = ('od-text', 'od-text-muted', 'od-accent', *SEMANTIC_TOKENS)


class TestContrastHelpers:
    """Guard the maths itself, so a failing assertion below means a real regression."""

    def test_black_on_white_is_maximum_contrast(self):
        assert contrast_ratio('#000000', '#ffffff') == pytest.approx(21.0, abs=0.01)

    def test_identical_colours_have_no_contrast(self):
        assert contrast_ratio('#141820', '#141820') == pytest.approx(1.0, abs=0.001)

    def test_ratio_is_symmetric(self):
        assert contrast_ratio('#5ac8fa', '#141820') == pytest.approx(
            contrast_ratio('#141820', '#5ac8fa')
        )

    def test_shorthand_hex_expands(self):
        assert relative_luminance('#fff') == pytest.approx(relative_luminance('#ffffff'))


class TestSemanticTokensExist:

    @pytest.mark.parametrize('token', SEMANTIC_TOKENS)
    def test_token_is_declared(self, token):
        assert token in read_source_tokens(), (
            f'--{token} is missing from od-tokens.css; the admin stylesheets '
            f'fall back to Bootstrap literals without it.'
        )

    @pytest.mark.parametrize('token', SEMANTIC_TOKENS)
    def test_token_is_a_plain_hex_value(self, token):
        value = read_source_tokens()[token].strip()
        assert re.fullmatch(r'#[0-9a-fA-F]{3,6}', value), (
            f'--{token} is {value!r}; keep it a literal hex so contrast is '
            f'statically checkable.'
        )

    def test_status_colours_come_in_shared_sets(self):
        """Red must stay red: one set for the dark themes, one for the light ones.

        Beacon is the exception on purpose: red and green are what it avoids.
        """
        for preset in PRESET_THEMES:
            tokens = preset_tokens(preset)
            if preset['slug'] == 'beacon':
                continue
            own = {name: tokens[name] for name in SEMANTIC_TOKENS if name in tokens}
            light = {name: LIGHT_SCHEME_TOKENS[name] for name in SEMANTIC_TOKENS}
            assert own == (light if is_light_preset(preset) else {}), preset['slug']


# Machado, Oliveira and Fernandes (2009), full severity, applied to linear RGB.
COLOUR_BLINDNESS = {
    'normal': ((1, 0, 0), (0, 1, 0), (0, 0, 1)),
    'protanopia': ((0.152286, 1.052583, -0.204868), (0.114503, 0.786281, 0.099216), (-0.003882, -0.048116, 1.051998)),
    'deuteranopia': ((0.367322, 0.860646, -0.227968), (0.280085, 0.672501, 0.047413), (-0.011820, 0.042940, 0.968881)),
    'tritanopia': ((1.255528, -0.076749, -0.178779), (-0.078411, 0.930809, 0.147602), (0.004733, 0.691367, 0.303900)),
}


def _lab_as_seen(hex_colour, matrix):
    linear = [_srgb_to_linear(c) for c in _rgb(hex_colour)]
    r, g, b = (min(1, max(0, sum(m * c for m, c in zip(row, linear)))) for row in matrix)
    xyz = (
        (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505,
        0.2126 * r + 0.7152 * g + 0.0722 * b,
        (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089,
    )
    x, y, z = (v ** (1 / 3) if v > 0.008856 else 7.787 * v + 16 / 116 for v in xyz)
    return 116 * y - 16, 500 * (x - y), 200 * (y - z)


@pytest.mark.parametrize('sight', COLOUR_BLINDNESS)
def test_beacon_status_colours_stay_apart(sight):
    """The point of the theme: no two statuses look alike to any kind of sight."""
    tokens = theme_palettes()['beacon']
    seen = {name: _lab_as_seen(tokens[name], COLOUR_BLINDNESS[sight]) for name in SEMANTIC_TOKENS}
    for first, second in itertools.combinations(SEMANTIC_TOKENS, 2):
        distance = math.dist(seen[first], seen[second])
        assert distance >= 20, (sight, first, second, round(distance, 1))


@pytest.mark.parametrize('slug', theme_palettes())
class TestThemeContrast:
    """Every theme, light and dark, on each of its own three grounds."""

    def test_text_accent_and_status_read_as_body_text(self, slug):
        tokens = theme_palettes()[slug]
        failures = [
            (text, surface, round(contrast_ratio(tokens[text], tokens[surface]), 2))
            for text in TEXT_TOKENS
            for surface in SURFACES
            if contrast_ratio(tokens[text], tokens[surface]) < AA_BODY
        ]
        assert not failures

    def test_text_on_the_accent_reads(self, slug):
        tokens = theme_palettes()[slug]
        assert contrast_ratio(tokens['od-accent-contrast'], tokens['od-accent']) >= AA_BODY


def test_a_light_theme_is_light_all_the_way_down(tmp_path):
    """Its browser widgets and the older base.css palette must follow it too."""
    source = os.path.dirname(os.path.dirname(SOURCE_TOKENS_CSS))
    light = [preset for preset in PRESET_THEMES if is_light_preset(preset)]
    assert light, 'no light theme ships'
    base_vars = Path(source, 'css', 'base.css').read_text(encoding='utf-8')
    for name in LIGHT_BASE_VARS:
        assert f'--{name}:' in base_vars, f'--{name} no longer exists in base.css'
    for preset in light:
        build_preset(source, str(tmp_path / preset['slug']), preset, 'fp')
        css = tmp_path / preset['slug'] / 'css'
        assert 'color-scheme: light;' in (css / 'od-tokens.css').read_text(encoding='utf-8')
        assert '--text-white: var(--od-text);' in (css / 'base.css').read_text(encoding='utf-8')


def test_every_theme_has_its_own_room_art():
    static = Path(source_root := os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(SOURCE_TOKENS_CSS)))), 'static', 'newstyle')
    era_css = Path(os.path.dirname(SOURCE_TOKENS_CSS), 'od-era.css').read_text(encoding='utf-8')
    for preset in PRESET_THEMES:
        slug = preset['slug']
        assert (static / 'rooms' / f'{slug}.webp').is_file(), slug
        assert (static / 'covers' / f'{slug}.jpg').is_file(), slug
        assert Path(source_root, 'setup', 'theme_art', slug, 'avatars', 'fox.svg').is_file(), slug
        assert f"rooms/{slug}.webp" in era_css, slug
        # Painted-room rules list the themes by name; one list missing a theme
        # leaves its pages on a solid sheet over the room.
        assert era_css.count(f"[data-theme='{slug}']") >= 6, slug
