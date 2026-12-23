"""Source-scan guards for classic theme JS and the member library grid.

Theme JS only reaches the browser after Reset Themes copies
``setup/default_theme`` into ``static/library/themes``. These tests read the
*source* so a regression is caught in CI even when the served copy is stale.

See docs/admin/themes-reset.md.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
THEME_JS = ROOT / 'oneirodex' / 'setup' / 'default_theme' / 'js'
MEMBER_SRC = ROOT / 'frontend' / 'member-app' / 'src'


def test_library_game_grid_stays_auto_fill():
    src = (MEMBER_SRC / 'components' / 'GameGrid.css').read_text(encoding='utf-8')
    assert re.search(r'repeat\(\s*auto-fill', src), (
        'library grid must keep CSS auto-fill (multiline repeat() still counts)'
    )
    assert 'do NOT change this to auto-fit' in src


