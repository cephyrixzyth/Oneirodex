"""DB-free guards for the Python-built React admin SPA shell."""

import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
TEMPLATES = ROOT / 'oneirodex' / 'templates'
ADMIN_TEMPLATES = TEMPLATES / 'admin'
ADMIN_SHELL = ROOT / 'oneirodex' / 'runtime_native' / 'admin_pilot.py'
ADMIN_APP_SRC = ROOT / 'frontend' / 'admin-app' / 'src'
SHARED_SRC = ROOT / 'frontend' / 'shared' / 'src'
BRAND_RENDER = re.compile(r'<RailBrandMark\b|\bod-brand-mark\b')

#: Admin shell chrome — the components making up the persistent nav frame.
#: Deliberately a *category* rather than a filename: the mark moving between
#: chrome components stays green, which is the whole point of counting, while
#: it leaking into an ordinary page or vanishing from the frame does not.
CHROME_STEM = re.compile(r'^App$|^Admin.*(Nav|Rail|Shell|Chrome)$')
SOURCE_PATTERNS = ('*.jsx', '*.js', '*.tsx', '*.ts')
TEST_SUFFIXES = ('.test.jsx', '.test.js', '.test.tsx', '.test.ts',
                 '.spec.jsx', '.spec.js', '.spec.tsx', '.spec.ts')


def test_the_admin_brand_mark_is_rendered_by_exactly_one_chrome_component():
    """Only the persistent admin shell should render the brand mark."""
    sources = sorted(
        path
        for pattern in SOURCE_PATTERNS
        for path in ADMIN_APP_SRC.rglob(pattern)
        if not path.name.endswith(TEST_SUFFIXES)
    )
    rendering = [
        path.relative_to(ADMIN_APP_SRC).as_posix()
        for path in sources
        for _ in BRAND_RENDER.finditer(path.read_text(encoding='utf-8'))
    ]
    chrome = [rel for rel in rendering if CHROME_STEM.match(Path(rel).stem)]
    assert len(chrome) == 1, f'expected one admin chrome brand mark, found {chrome}'
    assert rendering == chrome, f'brand mark rendered outside admin chrome: {rendering}'


def test_shared_rail_brand_mark_uses_the_theme_accent():
    svg = (SHARED_SRC / 'RailBrandMark.tsx').read_text(encoding='utf-8')
    assert 'od-rail-mascot' in svg
    assert 'fill="currentColor"' in svg
    css = (SHARED_SRC / 'railBrandMark.css').read_text(encoding='utf-8')
    assert re.search(r'\.od-rail-mascot\s*\{[^}]*color:\s*var\(--od-accent\)', css)


def test_no_hardcoded_default_theme_js_in_admin_templates():
    remaining = []
    for path in sorted(ADMIN_TEMPLATES.glob('*.html')):
        text = path.read_text(encoding='utf-8')
        if 'library/themes/default/js' in text or "library/themes/' + current_theme" in text:
            remaining.append(path.name)
        if "filename='library/themes/" in text or 'filename="library/themes/' in text:
            remaining.append(path.name)
    assert remaining == [], f'hardcoded theme paths remain in: {remaining}'


def test_admin_app_package_exists():
    pkg = ROOT / 'frontend' / 'admin-app' / 'package.json'
    assert pkg.is_file()
    assert 'admin-app' in pkg.read_text(encoding='utf-8')


def test_ops_dashboard_uses_main_as_page_scroll_under_thn():
    """Ops/Dashboard must not nest a board scrollport under a collapsed THN inset.

    A prior rule set ``padding-top: 0.35rem`` and ``overflow: hidden`` on
    ``.od-admin-main:has(.od-dash)`` with ``overflow: auto`` on ``.od-dash__board``,
    so the board painted past the thin top bar and scrolled as a page-within-a-page.
    Shell contract: main keeps the topbar inset and is the page scrollport.
    """
    css = (ADMIN_APP_SRC / 'ops.css').read_text(encoding='utf-8')
    body = re.sub(r'/\*.*?\*/', '', css, flags=re.DOTALL)

    main_has = re.search(
        r'\.od-admin-main:has\(\.od-dash\)\s*\{([^{}]*)\}',
        body,
    )
    assert main_has, 'missing .od-admin-main:has(.od-dash) rule'
    main_block = main_has.group(1)
    assert 'padding-top: 0.35rem' not in main_block
    assert 'overflow-y: hidden' not in main_block
    assert 'overflow: hidden' not in main_block
    assert 'overflow-y: auto' in main_block

    board = re.search(
        r'\.od-admin-page\s+\.od-dash__board\s*\{([^{}]*)\}',
        body,
    )
    assert board, 'missing .od-dash__board overflow rule'
    board_block = board.group(1)
    assert 'overflow: auto' not in board_block
    assert 'overflow: visible' in board_block
