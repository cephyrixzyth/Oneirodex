"""Framework-independent locale values and normalization."""

from __future__ import annotations

SUPPORTED_LOCALES = ('en', 'es', 'fr', 'de', 'it', 'pt')
DEFAULT_LOCALE = 'en'


def normalize_locale(value: str | None) -> str:
    if not value:
        return DEFAULT_LOCALE
    code = str(value).strip().lower().replace('_', '-')
    if code in SUPPORTED_LOCALES:
        return code
    short = code.split('-', 1)[0]
    if short in SUPPORTED_LOCALES:
        return short
    return DEFAULT_LOCALE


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
        short = code.split('-', 1)[0]
        if short in SUPPORTED_LOCALES:
            return short
    return None
