"""More member languages, and the browser's language when none is saved."""
from types import SimpleNamespace

from oneirodex.runtime_native.member_shell import _shell_locale
from oneirodex.utils.locale_core import SUPPORTED_LOCALES, best_from_accept_language, normalize_locale


def test_supported_languages():
    assert SUPPORTED_LOCALES == ('en', 'es', 'fr', 'de', 'it', 'pt')
    assert normalize_locale('pt-BR') == 'pt'
    assert normalize_locale('de_AT') == 'de'
    assert normalize_locale('ja') == 'en'


def test_accept_language_picks_best_supported():
    assert best_from_accept_language('fr-CA,fr;q=0.9,en;q=0.8') == 'fr'
    assert best_from_accept_language('ja,de;q=0.5,en;q=0.7') == 'en'
    assert best_from_accept_language('ja,zh;q=0.9') is None
    assert best_from_accept_language('it;q=0,pt;q=0.4') == 'pt'
    assert best_from_accept_language(None) is None


def test_shell_uses_saved_language_first():
    assert _shell_locale(SimpleNamespace(locale='es'), 'de') == 'es'
    assert _shell_locale(None, 'de-DE,en;q=0.5') == 'de'
    assert _shell_locale(SimpleNamespace(locale=None), None) == 'en'
