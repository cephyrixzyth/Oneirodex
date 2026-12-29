"""Member languages, their regional versions and the page's translation script."""
import json
import re
from types import SimpleNamespace

import pytest

from oneirodex.runtime_native.member_shell import _shell_locale
from oneirodex.utils import translations
from oneirodex.utils.locale_core import (
    LANGUAGES, SUPPORTED_LOCALES, best_from_accept_language, normalize_locale, resolve_locale,
)
from oneirodex.utils.server_settings import validate_server_settings


def test_at_least_ten_languages_not_counting_versions():
    assert len(LANGUAGES) >= 10
    assert {'en-US', 'en-GB', 'es-MX', 'es-ES'} <= set(SUPPORTED_LOCALES)
    assert all(len(code) <= 10 for code in SUPPORTED_LOCALES)  # the column's width


@pytest.mark.parametrize('given, expected', [
    ('pt-BR', 'pt-BR'), ('pt', 'pt-BR'), ('pt_PT', 'pt-PT'), ('de_AT', 'de-DE'), ('es', 'es-ES'),
    ('es-419', 'es-MX'), ('es-AR', 'es-MX'), ('en-AU', 'en-GB'), ('zh-Hant-HK', 'zh-TW'),
    ('zh-Hans', 'zh-CN'), ('ja', 'ja-JP'), ('sv', 'en-US'), (None, 'en-US'), ('', 'en-US'),
])
def test_closest_supported_locale(given, expected):
    assert normalize_locale(given) == expected


def test_accept_language_picks_best_supported():
    assert best_from_accept_language('fr-CA,fr;q=0.9,en;q=0.8') == 'fr-CA'
    assert best_from_accept_language('sv,de;q=0.5,en;q=0.7') == 'en-US'
    assert best_from_accept_language('sv,fi;q=0.9') is None
    assert best_from_accept_language('it;q=0,pt;q=0.4') == 'pt-BR'
    assert best_from_accept_language(None) is None


def test_own_pick_then_server_default_then_american_english():
    assert _shell_locale(SimpleNamespace(locale='es-MX'), 'de', 'fr-FR') == 'es-MX'
    assert _shell_locale(SimpleNamespace(locale='en'), 'de', 'fr-FR') == 'fr-FR'
    assert _shell_locale(None, 'de-DE,en;q=0.5') == 'en-US'
    assert resolve_locale('en', server_default='auto', accept_language='de-DE') == 'de-DE'
    assert resolve_locale(None, server_default='auto', accept_language='sv') == 'en-US'


def test_default_language_setting_takes_only_listed_languages():
    assert validate_server_settings({'defaultLanguage': 'pl-PL'}) == {'defaultLanguage': 'pl-PL'}
    assert validate_server_settings({'defaultLanguage': 'auto'}) == {'defaultLanguage': 'auto'}
    with pytest.raises(ValueError):
        validate_server_settings({'defaultLanguage': 'xx'})


def test_message_key_matches_the_browser():
    # Same values as frontend/shared/src/i18n.test.ts.
    assert translations.message_key('Save') == '1zsap8x3yrr'
    assert translations.message_key('Loading… 日本 🎮') == '4qe17oy9os'


def _marks(text):
    return sorted(re.findall(r'\{\d+\}|</?\d+>', text))


@pytest.mark.parametrize('locale', [code for code in SUPPORTED_LOCALES if code != 'en-US'])
def test_catalogs_keep_every_value_and_element(locale):
    messages = translations.catalog(locale)
    assert messages
    wrong = [text for text, words in messages.items() if _marks(text) != _marks(words) or not words.strip()]
    assert not wrong


@pytest.mark.parametrize('language', [code for code, _n, _r in LANGUAGES if code != 'en'])
def test_everyday_words_are_translated(language):
    messages = translations._read(language)
    for text in ('Save', 'Cancel', 'Library', 'Preferences', 'Sign in', 'Search', 'Settings', 'Language'):
        if text in translations._read('source'):
            assert messages.get(text) and messages[text] != text


def test_regions_differ_from_each_other():
    assert translations.catalog('en-GB')['Favorites'] == 'Favourites'
    for one, other in (('es-ES', 'es-MX'), ('pt-BR', 'pt-PT'), ('zh-CN', 'zh-TW'), ('fr-FR', 'fr-CA')):
        assert translations.catalog(one) != translations.catalog(other)


def test_script_holds_only_what_the_app_shows():
    body = translations.catalog_script('de', 'member').decode('utf-8')
    assert 'document.documentElement.lang="de-DE"' in body
    packed = re.search(r'JSON\.parse\((".*")\)};$', body).group(1)
    table = json.loads(json.loads(packed))
    assert table[translations.message_key('Save')] == 'Speichern'
    admin = translations.catalog_script('de', 'admin')
    assert admin != body.encode('utf-8')
    assert b'__OD_I18N__' not in translations.catalog_script('en-US', 'member')
