"""Framework-independent locale values and normalization.

A choice is always one regional version ("es-MX"). `LANGUAGES` lists them the
way people pick them: the language first, then the version of it. A regional
catalog holds only what differs from its base (see `translations.py`).
"""

from __future__ import annotations

# (language, its own name, ((region code, its own name), ...)). The first region
# is what a bare language code means.
LANGUAGES = (
    ('en', 'English', (('en-US', 'United States'), ('en-GB', 'United Kingdom'))),
    ('es', 'Español', (('es-ES', 'España'), ('es-MX', 'México'))),
    ('fr', 'Français', (('fr-FR', 'France'), ('fr-CA', 'Canada'))),
    ('de', 'Deutsch', (('de-DE', 'Deutschland'), ('de-CH', 'Schweiz'))),
    ('it', 'Italiano', (('it-IT', 'Italia'),)),
    ('pt', 'Português', (('pt-BR', 'Brasil'), ('pt-PT', 'Portugal'))),
    ('nl', 'Nederlands', (('nl-NL', 'Nederland'),)),
    ('pl', 'Polski', (('pl-PL', 'Polska'),)),
    ('ru', 'Русский', (('ru-RU', 'Россия'),)),
    ('ja', '日本語', (('ja-JP', '日本'),)),
    ('ko', '한국어', (('ko-KR', '대한민국'),)),
    ('zh', '中文', (('zh-CN', '简体中文'), ('zh-TW', '繁體中文'))),
)
SUPPORTED_LOCALES = tuple(code for _l, _n, regions in LANGUAGES for code, _name in regions)
DEFAULT_LOCALE = 'en-US'
#: What the database holds for somebody who never picked a language.
UNPICKED = 'en'
#: Server default that follows each browser.
MATCH_BROWSER = 'auto'

_BY_LOWER = {code.lower(): code for code in SUPPORTED_LOCALES}
_FIRST = {language: regions[0][0] for language, _name, regions in LANGUAGES}
# Regions without a version of their own, sent to the closest one.
_NEAREST = {
    **{f'en-{r}': 'en-GB' for r in ('au', 'nz', 'ie', 'za', 'in')},
    **{f'es-{r}': 'es-MX' for r in (
        '419', 'us', 'ar', 'bo', 'cl', 'co', 'cr', 'cu', 'do', 'ec', 'gt', 'hn',
        'ni', 'pa', 'pe', 'pr', 'py', 'sv', 'uy', 've',
    )},
    **{f'pt-{r}': 'pt-PT' for r in ('ao', 'mz', 'cv')},
    'de-li': 'de-CH',
    **{f'zh-{r}': 'zh-TW' for r in ('hk', 'mo')},
}


def match_locale(value: str | None) -> str | None:
    """The supported locale closest to a language code, or None."""
    code = str(value or '').strip().lower().replace('_', '-')
    if not code:
        return None
    if code in _BY_LOWER:
        return _BY_LOWER[code]
    parts = code.split('-')
    if parts[0] == 'zh' and 'hant' in parts:
        return 'zh-TW'
    return _NEAREST.get('-'.join(parts[:2])) or _FIRST.get(parts[0])


def normalize_locale(value: str | None) -> str:
    return match_locale(value) or DEFAULT_LOCALE


def best_from_accept_language(header: str | None) -> str | None:
    """The first supported language in an Accept-Language header, by q order."""
    choices = []
    for index, part in enumerate(str(header or '').split(',')[:20]):
        bits = part.strip().split(';')
        code = bits[0].strip().lower().replace('_', '-')
        weight = 1.0
        for bit in bits[1:]:
            name, _, value = bit.strip().partition('=')
            if name == 'q':
                try:
                    weight = float(value)
                except ValueError:
                    weight = 0.0
        if code and code != '*' and weight > 0:
            choices.append((-weight, index, code))
    for _w, _i, code in sorted(choices):
        found = match_locale(code)
        if found:
            return found
    return None


def resolve_locale(saved: str | None, *, server_default: str | None = None,
                   accept_language: str | None = None) -> str:
    """The language for one page: the person's own pick, else the server's.

    The database gives every account "en" until somebody picks, so that value
    means "no pick yet". The server's language is American English until an
    admin chooses another one, or chooses to follow each browser.
    """
    picked = str(saved or '').strip()
    if picked and picked != UNPICKED:
        return normalize_locale(picked)
    if server_default == MATCH_BROWSER:
        return best_from_accept_language(accept_language) or DEFAULT_LOCALE
    return normalize_locale(server_default)


def language_choices() -> list[dict]:
    """The languages and their versions, for the settings pages."""
    return [
        {
            'code': language, 'name': name,
            'regions': [{'code': code, 'name': region} for code, region in regions],
        }
        for language, name, regions in LANGUAGES
    ]
