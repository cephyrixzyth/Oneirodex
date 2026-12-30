"""Translation catalogs for the web apps.

`oneirodex/locales/<language>/*.json` map the American English text in the
sources to a translation. A regional file such as `es-MX.json` holds only what
differs from its language's file. `source.json` lists every English message and
the apps that show it, and is written by `scripts/i18n.py`.
"""

from __future__ import annotations

import json
import threading
from functools import lru_cache
from pathlib import Path

from .locale_core import DEFAULT_LOCALE, normalize_locale

LOCALES_DIR = Path(__file__).resolve().parents[1] / 'locales'
APPS = {'member': 'm', 'admin': 'a'}
_LOCK = threading.Lock()
_MASK = 0xFFFFFFFF


def message_key(text: str) -> str:
    """The same short key as `messageKey` in frontend/shared/src/i18n.ts."""
    a, b = 0xDEADBEEF, 0x41C6CE57
    units = text.encode('utf-16-le', 'surrogatepass')
    for i in range(0, len(units), 2):
        code = units[i] | units[i + 1] << 8
        a = (a ^ code) * 2654435761 & _MASK
        b = (b ^ code) * 1597334677 & _MASK
    a = ((a ^ a >> 16) * 2246822507 ^ (b ^ b >> 13) * 3266489909) & _MASK
    b = ((b ^ b >> 16) * 2246822507 ^ (a ^ a >> 13) * 3266489909) & _MASK
    number = 4294967296 * (2097151 & b) + a
    digits = ''
    while number:
        number, rest = divmod(number, 36)
        digits = '0123456789abcdefghijklmnopqrstuvwxyz'[rest] + digits
    return digits or '0'


@lru_cache(maxsize=64)
def _read(name: str) -> dict:
    found = {}
    for path in (LOCALES_DIR / f'{name}.json', *sorted((LOCALES_DIR / name).glob('*.json'))):
        if path.is_file():
            found.update(json.loads(path.read_text(encoding='utf-8')))
    return found


def catalog(locale: str) -> dict[str, str]:
    """Every translated message of one locale, by its English text."""
    locale = normalize_locale(locale)
    return {**_read(locale.split('-', 1)[0]), **_read(locale)}


def translate(locale: str, text: str) -> str:
    """One message for a page the server writes itself; English when it has none."""
    locale = normalize_locale(locale)
    return _read(locale).get(text) or _read(locale.split('-', 1)[0]).get(text) or text


@lru_cache(maxsize=32)
def _script(locale: str, app: str) -> bytes:
    lang = json.dumps(locale)
    head = f'document.documentElement.lang={lang};'
    messages = catalog(locale)
    if messages:
        wanted = _read('source')
        table = {
            message_key(text): messages[text]
            for text, apps in wanted.items()
            if APPS[app] in apps and text in messages
        }
        body = json.dumps(table, ensure_ascii=False, separators=(',', ':'))
        # A string inside JSON.parse loads faster than the same object literal.
        head += f'window.__OD_I18N__={{locale:{lang},messages:JSON.parse({json.dumps(body, ensure_ascii=False)})}};'
    return head.replace('\u2028', '\\u2028').replace('\u2029', '\\u2029').encode('utf-8')


def catalog_script(locale: str, app: str) -> bytes:
    """The script that puts one locale's messages on the page."""
    with _LOCK:  # build a cold catalog once, not once per waiting request
        return _script(normalize_locale(locale or DEFAULT_LOCALE), app if app in APPS else 'member')
