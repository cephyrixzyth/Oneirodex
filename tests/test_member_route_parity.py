"""Every page the member app routes to must be served by the server on a direct load.

The SPA's router and the server's shell list are two separate lists. A route
present only in App.tsx works when reached by clicking, then fails on a
refresh, a bookmark or a link from outside, which is the hardest kind of
broken page to notice.
"""
from __future__ import annotations

import re
from pathlib import Path

from oneirodex.runtime_native.member_shell import member_shell_route

ROOT = Path(__file__).resolve().parents[1]
APP = (ROOT / 'frontend' / 'member-app' / 'src' / 'App.tsx').read_text(encoding='utf-8-sig')


def _route_paths() -> list[str]:
    # Most pages are [path, Page] pairs in LAZY_ROUTES; the rest have their own <Route>.
    listed = re.search(r'const LAZY_ROUTES.*?\n\]', APP, re.S).group()
    paths = re.findall(r'path="([^"]+)"', APP) + re.findall(r"\['([^']+)', \w+\]", listed)
    return sorted(set(paths) - {'*'})


def _sample(path: str) -> str:
    path = re.sub(r':[A-Za-z]+', 'sample-1', path)
    return re.sub(r'^(/members|/shelf/series|/game-nights|/together|/tournaments|/play-alongs)/sample-1$', r'\1/7', path)


def test_found_the_member_routes():
    paths = _route_paths()
    assert len(paths) > 35
    for expected in ('/wishlist', '/acquire', '/calendar', '/trailers', '/ways-to-play',
                     '/big-picture', '/playtime', '/servers', '/vr', '/help', '/news',
                     '/welcome', '/discover/:identifier'):
        assert expected in paths


def test_every_member_route_is_served_on_a_direct_load():
    missing = [path for path in _route_paths() if not member_shell_route(_sample(path))]
    assert missing == []
