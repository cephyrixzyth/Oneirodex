"""Server-rendered error pages drawn as an Onei story slide.

A page that fails before any script runs (an address that does not exist, a
server fault on a direct load) used to answer with Werkzeug's bare
"Not Found" text. These pages carry the same slide as the member app's own
error screen: tonight's city, what went wrong, and why, in plain words.

The scene is pre-rendered from the app's renderer (see
frontend/member-app/src/onei/errorScene.test.tsx) and colored by the theme
stylesheets the page links, so it follows the same palette.
"""
from __future__ import annotations

from functools import lru_cache
from html import escape
from pathlib import Path

_SCENE = Path(__file__).with_name('error_page_scene.svg')

# status -> (label, title, why, next)
ERROR_COPY: dict[int, tuple[str, str, str, str]] = {
    403: (
        'Not allowed',
        'This page isn’t open to your account',
        'The page exists, but your account’s role doesn’t include it. Pages like '
        'this are usually for the library’s administrators.',
        'Head back to your library, or ask an administrator for access.',
    ),
    404: (
        'Page not found',
        'There’s no page at this address',
        'The address doesn’t match any page in Oneirodex. It may be an old '
        'bookmark, a link to something that was removed, or a typo.',
        'Head back to your library, or pick a page from the menu.',
    ),
    500: (
        'Server error',
        'The server hit a problem with this page',
        'Something failed on the Oneirodex server while it was building this '
        'page. The error was written to the server log. Your games, saves and '
        'settings are not affected.',
        'Reload to try again. If it keeps happening, an administrator can find '
        'the details in the server log.',
    ),
    502: (
        'Server unreachable',
        'Oneirodex isn’t answering right now',
        'The server in front of Oneirodex could not reach it. This is usually a '
        'restart in progress, for example right after an update.',
        'Wait a moment and reload.',
    ),
    503: (
        'Server busy',
        'Oneirodex is starting up or busy',
        'The server is restarting or is too busy to answer this request right '
        'now, for example while an update finishes.',
        'Wait a moment and reload.',
    ),
}


def has_branded_page(status_code: int) -> bool:
    return status_code in ERROR_COPY


@lru_cache(maxsize=1)
def _scene() -> str:
    try:
        return _SCENE.read_text(encoding='utf-8').strip()
    except OSError:
        return ''


def _stylesheets(static_url_path: str) -> str:
    from oneirodex.utils.asset_urls import dist_asset_url, theme_asset_url

    links = [
        theme_asset_url(f'css/{name}', theme='default', static_url_path=static_url_path)
        for name in ('od-tokens.css', 'od-primitives.css', 'base.css', 'components.css')
    ]
    links.append(dist_asset_url('member-app/member-app.css', static_url_path=static_url_path))
    return ''.join(f'<link rel="stylesheet" href="{escape(href)}">' for href in links)


def branded_error_html(status_code: int, *, static_url_path: str = '/static') -> bytes:
    """The full HTML document for ``status_code`` (one of ``ERROR_COPY``)."""
    label, title, why, next_step = ERROR_COPY[status_code]
    try:
        styles = _stylesheets(static_url_path)
    except Exception:  # A missing theme must not turn an error page into a crash.
        styles = ''
    reload_button = (
        '' if status_code in (403, 404) else
        # A link to the same address: the CSP forbids inline script, and a reload
        # needs none.
        '<a class="od-btn od-btn--primary" href="">Reload</a>'
    )
    library_class = 'od-btn od-btn--primary' if not reload_button else 'od-btn'
    body = (
        '<!doctype html>\n'
        '<html lang="en" data-chrome="v2">\n'
        '<head>\n'
        '<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        f'<title>{status_code} {escape(label)} · Oneirodex</title>\n'
        f'{styles}\n'
        '</head>\n'
        '<body>\n'
        f'<main class="od-error-slide od-error-slide--full" role="alert" '
        f'aria-labelledby="od-error-slide-title" data-error-status="{status_code}">\n'
        f'{_scene()}\n'
        '<div class="od-error-slide__text">\n'
        f'<p class="od-error-slide__label">{status_code} · {escape(label)}</p>\n'
        f'<h1 id="od-error-slide-title">{escape(title)}</h1>\n'
        f'<p class="od-error-slide__why"><strong>Why: </strong>{escape(why)}</p>\n'
        f'<p class="od-error-slide__next">{escape(next_step)}</p>\n'
        '<div class="od-error-slide__actions">'
        f'{reload_button}<a class="{library_class}" href="/library">Go to Library</a>'
        '</div>\n'
        '</div>\n'
        '</main>\n'
        '</body>\n'
        '</html>\n'
    )
    return body.encode('utf-8')
