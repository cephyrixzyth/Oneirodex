"""Loaders keep animating under prefers-reduced-motion.

With OS animations switched off (Windows "Animation effects", macOS "Reduce
motion", most RDP/VM sessions) every loading motif and spinner used to freeze:
od-tokens.css clamps every animation to one 0.01ms pass, and the motif files
added `animation: none` on top. A still loader is indistinguishable from a hung
page, so loaders are treated as essential motion and restore their own cycle.
"""
from __future__ import annotations

import re
from pathlib import Path

from oneirodex.utils.preset_themes import GENERATOR_VERSION

ROOT = Path(__file__).resolve().parents[1]
THEME_CSS = ROOT / 'oneirodex' / 'setup' / 'default_theme' / 'css'
MOTIF_FILES = (
    THEME_CSS / 'od-loading-motifs.css',
    ROOT / 'frontend' / 'shared' / 'src' / 'loadingMotifs' / 'LoadingMotif.css',
)


def _reduced_motion_blocks(css: str) -> list[str]:
    blocks = []
    for match in re.finditer(r'@media\s*\(prefers-reduced-motion:\s*reduce\)\s*{', css):
        depth, i = 1, match.end()
        while depth:
            depth += {'{': 1, '}': -1}.get(css[i], 0)
            i += 1
        blocks.append(css[match.end():i - 1])
    return blocks


def test_motifs_do_not_freeze_under_reduced_motion():
    for path in MOTIF_FILES:
        css = path.read_text(encoding='utf-8')
        blocks = _reduced_motion_blocks(css)
        assert blocks, path
        for block in blocks:
            assert 'animation: none' not in block, path
            assert 'transform: none' not in block, path
        joined = '\n'.join(blocks)
        # Out-ranks od-tokens.css's bare `*` guard (both are !important).
        assert '.od-loading-motif svg *' in joined, path
        assert 'animation-duration: var(--od-motif-dur, 0s) !important' in joined, path
        assert 'animation-iteration-count: infinite !important' in joined, path


def test_every_motif_animation_names_its_cycle():
    """The reduced-motion rule restores `--od-motif-dur`; an animation that
    hard-codes its duration instead would be clamped to 0s there."""
    for path in MOTIF_FILES:
        css = path.read_text(encoding='utf-8')
        for decl in re.findall(r'animation:\s*od-(?:sys)?motif-[^;]+;', css):
            assert 'var(--od-motif-dur)' in decl, (path, decl)


def test_spinners_keep_turning_under_reduced_motion():
    for name, selector in (
        ('components.css', '.od-spinner'),
        ('od-primitives.css', '.od-page-status__spinner'),
    ):
        css = (THEME_CSS / name).read_text(encoding='utf-8')
        for block in _reduced_motion_blocks(css):
            if selector in block:
                assert 'animation: none' not in block, name
                assert 'animation-iteration-count: infinite !important' in block, name


def test_generator_version_moved_for_motion_fix():
    assert GENERATOR_VERSION >= 48, 'loader CSS ships on the volume; bump so presets rebuild'
