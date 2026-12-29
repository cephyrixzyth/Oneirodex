"""Themes made in the theme editor: a name, a built-in room and five colours.

The recipe is kept in the theme's own ``theme.json``, so a made theme can be
edited, copied as text, and rebuilt when an update changes the shared theme
files. Everything a recipe does not say comes from the room it starts from.
"""
from __future__ import annotations

import os
import re
import shutil
import tempfile
from datetime import date

from oneirodex.product import PRODUCT_NAME
from oneirodex.utils.json_file_store import write_json_atomic
from oneirodex.utils.preset_themes import (
    DEFAULT_ERA,
    GENERATOR_VERSION,
    PRESET_BY_SLUG,
    PRESET_THEMES,
    _hex_to_rgb,
    _lighten,
    _read_theme_json,
    _relative_luminance,
    _rgba_to_hex,
    build_preset,
    is_light_preset,
    preset_icon_pack,
)

RECIPE_KEY = 'oneirodex_recipe'
COLOURS = ('background', 'surface', 'text', 'muted', 'accent')
MAX_NAME = 40
MAX_CUSTOM_THEMES = 50
_HEX = re.compile(r'^#[0-9a-f]{6}$')
# Halfway between a black and a white page, as the eye sees it.
_LIGHT_FROM = 0.18

DEFAULT_ROOM = {
    'slug': 'default',
    'name': 'Default',
    'description': 'A dream room at night: aurora sky, crescent moon and green glass.',
    'group': 'cabinet',
    'era': DEFAULT_ERA,
    'btn_primary': '#2fd67b',
    'btn_primary_hover': '#27b768',
    'bg_dark_40': 'rgba(20, 24, 32, 0.96)',
    'bg_dark_30': 'rgba(11, 13, 16, 0.98)',
    'icon_pack': 'outline',
    'tokens': {'od-text': '#f2f4f8', 'od-text-muted': '#c4ccd8'},
}


def _room(slug: str) -> dict | None:
    return DEFAULT_ROOM if slug == 'default' else PRESET_BY_SLUG.get(slug)


def rooms() -> list[dict]:
    """The rooms a theme can start from, each with the five colours it has now."""
    return [
        {
            'slug': room['slug'],
            'name': room['name'],
            'light': is_light_preset(room),
            'colours': {
                'background': _rgba_to_hex(room['bg_dark_30']),
                'surface': _rgba_to_hex(room['bg_dark_40']),
                'text': room['tokens']['od-text'].lower(),
                'muted': room['tokens']['od-text-muted'].lower(),
                'accent': room['btn_primary'].lower(),
            },
        }
        for room in (DEFAULT_ROOM, *PRESET_THEMES)
    ]


def clean_recipe(raw) -> dict:
    """A checked recipe, or ValueError with a sentence for the person making it."""
    from oneirodex.utils.theme_validation import is_valid_theme_name

    if not isinstance(raw, dict):
        raise ValueError('That is not a theme.')
    name = raw.get('name')
    name = ' '.join(name.split()) if isinstance(name, str) else ''
    valid, reason = is_valid_theme_name(name)
    if not valid:
        raise ValueError(reason or 'Invalid theme name')
    if len(name) > MAX_NAME:
        raise ValueError(f'Keep the name to {MAX_NAME} characters.')
    room = _room(raw.get('base')) if isinstance(raw.get('base'), str) else None
    if room is None:
        raise ValueError('Pick one of the built-in rooms to start from.')
    colours = {}
    for key in COLOURS:
        value = raw.get(key)
        value = value.strip().lower() if isinstance(value, str) else ''
        if not _HEX.match(value):
            raise ValueError(f'The {key} colour must look like #1a2b3c.')
        colours[key] = value
    light = _relative_luminance(colours['background']) > _LIGHT_FROM
    if light != is_light_preset(room):
        kind = 'light' if is_light_preset(room) else 'dark'
        raise ValueError(f'{room["name"]} is a {kind} room and needs a {kind} background.')
    return {'name': name, 'base': room['slug'], **colours}


def _mix(colour: str, other: str, amount: float) -> str:
    pairs = zip(_hex_to_rgb(colour), _hex_to_rgb(other))
    return '#{:02x}{:02x}{:02x}'.format(*(round(a + (b - a) * amount) for a, b in pairs))


def _alpha(colour: str, alpha: float) -> str:
    return 'rgba({}, {}, {}, {})'.format(*_hex_to_rgb(colour), alpha)


def _contrast(a: str, b: str) -> float:
    high, low = sorted((_relative_luminance(a), _relative_luminance(b)), reverse=True)
    return (high + 0.05) / (low + 0.05)


def recipe_preset(recipe: dict) -> dict:
    """The generator's own input for a recipe: its room, wearing its colours."""
    room = _room(recipe['base'])
    light = is_light_preset(room)
    surface, text, accent = recipe['surface'], recipe['text'], recipe['accent']
    return {
        **room,
        'btn_primary': accent,
        'btn_primary_hover': _mix(accent, '#000000', 0.18),
        'bg_dark_40': _alpha(surface, 0.96),
        'bg_dark_30': _alpha(recipe['background'], 0.98),
        'tokens': {
            **room['tokens'],
            'od-surface-2': _mix(surface, '#ffffff', 0.5) if light else _lighten(surface, 0.10),
            'od-text': text,
            'od-text-muted': recipe['muted'],
            'od-border': _alpha(text, 0.2),
            'od-accent-2': _mix(accent, text, 0.35),
            'od-accent-contrast': max(('#0b0d10', '#f2f4f8'), key=lambda ink: _contrast(ink, accent)),
            'od-glass-bg': _alpha(surface, 0.86 if light else 0.5),
            'od-glass-border': _alpha(accent, 0.26),
        },
    }


def _write(source: str, target: str, recipe: dict, fingerprint: str, released: str | None = None):
    """Build the theme beside its folder, then swap it in."""
    folder = os.path.basename(target)
    preset = recipe_preset(recipe)
    # Listing skips a folder with no theme.json, and this one has none until the end.
    staging = tempfile.mkdtemp(prefix='.building-', dir=os.path.dirname(target))
    built = os.path.join(staging, folder)
    try:
        build_preset(source, built, preset, fingerprint)
        _wear_room(os.path.join(built, 'css'), preset, folder, recipe['surface'])
        write_json_atomic(os.path.join(built, 'theme.json'), {
            'name': recipe['name'],
            'author': PRODUCT_NAME + ' theme editor',
            'description': f'Made here, in the {preset["name"]} room.',
            'version': '1.0.0',
            'release_date': released or date.today().isoformat(),
            'default_icon_pack': preset_icon_pack(preset),
            RECIPE_KEY: {**recipe, 'generator': GENERATOR_VERSION, 'source': fingerprint},
        }, trailing_newline=True)
        if os.path.isdir(target):
            os.rename(target, os.path.join(staging, 'old'))
        os.rename(built, target)
    finally:
        shutil.rmtree(staging, ignore_errors=True)


def _wear_room(css_dir: str, preset: dict, folder: str, surface: str) -> None:
    """The room's painting and backdrop are keyed on its slug; key them on this theme."""
    era = os.path.join(css_dir, 'od-era.css')
    if os.path.isfile(era):
        with open(era, encoding='utf-8') as fh:
            css = fh.read()
        with open(era, 'w', encoding='utf-8') as fh:
            fh.write(css.replace(f"[data-theme='{preset['slug']}']", f"[data-theme='{folder}']"))
    base = os.path.join(css_dir, 'base.css')
    if is_light_preset(preset) and os.path.isfile(base):
        # The light panels are washes of the room's own paper colour.
        paper = ', '.join(str(channel) for channel in _hex_to_rgb(surface))
        with open(base, encoding='utf-8') as fh:
            css = fh.read()
        with open(base, 'w', encoding='utf-8') as fh:
            fh.write(css.replace('rgba(251, 249, 243,', f'rgba({paper},'))


def read_recipe(theme_dir: str) -> dict | None:
    """The recipe of a theme made here; None for uploads and built-ins."""
    data = _read_theme_json(os.path.join(theme_dir, 'theme.json'))
    stored = data.get(RECIPE_KEY) if data else None
    if not isinstance(stored, dict):
        return None
    try:
        return clean_recipe(stored)
    except ValueError:
        return None


def custom_theme_recipe(folder: str) -> dict | None:
    """The recipe of an installed theme made here."""
    from oneirodex.utils.library_paths import library_dir

    if not folder or folder != os.path.basename(folder):
        return None
    return read_recipe(os.path.join(library_dir(), 'themes', folder))


def custom_theme_room(folder: str) -> str | None:
    """The built-in room a made theme sits in."""
    recipe = custom_theme_recipe(folder)
    return recipe['base'] if recipe else None


def list_recipes(themes_path: str) -> dict[str, dict]:
    if not os.path.isdir(themes_path):
        return {}
    found = ((folder, read_recipe(os.path.join(themes_path, folder)))
             for folder in sorted(os.listdir(themes_path)) if not folder.startswith('.'))
    return {folder: recipe for folder, recipe in found if recipe}


def save_custom_theme(themes_path: str, source: str, raw, *, replace: str | None = None) -> str:
    """Build a recipe into an installed theme and return its folder.

    *replace* is the folder of the made theme being edited. A new name never
    lands on a theme that is already there.
    """
    from werkzeug.utils import secure_filename

    from oneirodex.utils.preset_themes import RETIRED_PRESET_ALIASES, source_fingerprint

    recipe = clean_recipe(raw)
    made = list_recipes(themes_path)
    if replace is not None:
        if replace not in made:
            raise ValueError('That theme can no longer be edited here.')
        folder = replace
    else:
        folder = secure_filename(recipe['name']).lower()
        taken = {name.lower() for name in os.listdir(themes_path)} if os.path.isdir(themes_path) else set()
        if not folder:
            raise ValueError('Use some letters or numbers in the name.')
        if folder in taken or folder == 'default' or folder in PRESET_BY_SLUG or folder in RETIRED_PRESET_ALIASES:
            raise ValueError(f'There is already a theme called {recipe["name"]}. Pick another name.')
        if len(made) >= MAX_CUSTOM_THEMES:
            raise ValueError(f'{MAX_CUSTOM_THEMES} made themes is the limit. Delete one first.')
    os.makedirs(themes_path, exist_ok=True)
    _write(source, os.path.join(themes_path, folder), recipe, source_fingerprint(source))
    return folder


def refresh_custom_themes(themes_path: str, source: str, fingerprint: str) -> int:
    """Rebuild made themes whose shared files are from an earlier version."""
    rebuilt = 0
    for folder, recipe in list_recipes(themes_path).items():
        target = os.path.join(themes_path, folder)
        data = _read_theme_json(os.path.join(target, 'theme.json')) or {}
        stored = data[RECIPE_KEY]
        if stored.get('generator') == GENERATOR_VERSION and stored.get('source') == fingerprint:
            continue
        _write(source, target, recipe, fingerprint, data.get('release_date'))
        rebuilt += 1
    return rebuilt
