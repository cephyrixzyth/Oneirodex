"""Browser-play achievements panel (INSP-2)."""

import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
WEBRETRO = ROOT / 'oneirodex' / 'static' / 'vendor' / 'webretro'


def test_shell_loads_the_achievements_panel():
    html = (WEBRETRO / 'webretro.html').read_text(encoding='utf-8')
    assert 'src="./od-achievements.js"' in html
    assert 'id="od-ach-panel"' in html
    assert 'cannot unlock achievements' in html


def test_achievements_panel_behaviour():
    node = shutil.which('node')
    if node is None:
        pytest.skip('Needs Node')
    subprocess.run([node, str(ROOT / 'tests/js/od_achievements.test.mjs')], check=True, timeout=20)
