"""How a member wants the pages drawn: accent, text size, spacing, motion, menu size, panel titles.

Stored as one JSON object on ``UserPreference.look`` holding only what differs
from the theme's own look, so an untouched account stores nothing.
"""
from __future__ import annotations

import re
from collections.abc import Mapping
from typing import Any

#: Choices per setting. The first is the default: the theme's own look.
LOOK_CHOICES: dict[str, tuple[tuple[str, str], ...]] = {
    'text_size': (
        ('standard', 'Standard'), ('large', 'Large'),
        ('larger', 'Larger'), ('largest', 'Largest'),
    ),
    'spacing': (('standard', 'Standard'), ('compact', 'Compact'), ('roomy', 'Roomy')),
    'motion': (('device', "Follow this device's setting"), ('reduced', 'Less motion')),
    'menu_size': (('standard', 'Standard'), ('small', 'Small'), ('large', 'Large')),
    'panel_titles': (
        ('shown', 'Shown'), ('hover', 'When I point at a panel'), ('hidden', 'Hidden'),
    ),
}
LOOK_FIELDS = ('accent', *LOOK_CHOICES)
ACCENT_PATTERN = r'(?:#[0-9a-fA-F]{6})?'


def member_look(prefs) -> dict[str, str]:
    """Every look setting for *prefs*, with anything unknown read as the default."""
    stored: Any = getattr(prefs, 'look', None)
    stored = stored if isinstance(stored, Mapping) else {}
    accent = str(stored.get('accent') or '')
    look = {'accent': accent.lower() if re.fullmatch(ACCENT_PATTERN, accent) else ''}
    for field, choices in LOOK_CHOICES.items():
        value = stored.get(field)
        look[field] = value if value in dict(choices) else choices[0][0]
    return look


def stored_look(values: Mapping[str, str]) -> dict[str, str] | None:
    """What to keep for *values*: the settings that differ from the default."""
    kept = {'accent': values['accent'].lower()} if values.get('accent') else {}
    for field, choices in LOOK_CHOICES.items():
        if (values.get(field) or choices[0][0]) != choices[0][0]:
            kept[field] = values[field]
    return kept or None


def accent_ink(accent: str) -> str:
    """The text colour that reads best on *accent*."""
    from oneirodex.utils.preset_themes import _relative_luminance

    luminance = _relative_luminance(accent)
    dark, light = _relative_luminance('#0b0d10'), _relative_luminance('#ffffff')
    on_dark = (luminance + 0.05) / (dark + 0.05)
    on_light = (light + 0.05) / (luminance + 0.05)
    return '#0b0d10' if on_dark >= on_light else '#ffffff'


def look_attributes(prefs) -> dict[str, str]:
    """Attributes for ``<html>``, so the first paint already has this look."""
    look = member_look(prefs)
    attributes = {
        f'data-{field.replace("_", "-")}': look[field]
        for field, choices in LOOK_CHOICES.items()
        if look[field] != choices[0][0]
    }
    if look['accent']:
        accent = look['accent']
        attributes['style'] = (
            f'--od-accent:{accent};--btn-primary:{accent};--od-accent-contrast:{accent_ink(accent)}'
        )
    return attributes
