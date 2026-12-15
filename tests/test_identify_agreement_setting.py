"""H1d agreement minimum is an admin setting; the env var still wins."""

import pytest

from oneirodex.utils.scan_match_settings import (
    resolve_scan_match_policy,
    save_scan_match_config,
)
from oneirodex.utils.software_identify import agreement_satisfied, identify_agreement_min


def test_default_is_one_and_dicts_clamp():
    assert resolve_scan_match_policy({'identify_agreement_min': 9})['identify_agreement_min'] == 4
    assert resolve_scan_match_policy({'identifyAgreementMin': 0})['identify_agreement_min'] == 1
    assert resolve_scan_match_policy({'identify_agreement_min': 'x'})['identify_agreement_min'] == 1


def test_saved_setting_drives_the_gate(db_session, monkeypatch):
    monkeypatch.delenv('IDENTIFY_AGREEMENT_MIN', raising=False)
    saved = save_scan_match_config({'identify_agreement_min': 2})
    assert saved['identify_agreement_min'] == 2
    assert identify_agreement_min() == 2
    assert not agreement_satisfied({'agreed': []})
    assert agreement_satisfied({'agreed': [{'source': 'steam'}]})

    monkeypatch.setenv('IDENTIFY_AGREEMENT_MIN', '1')
    assert identify_agreement_min() == 1
    monkeypatch.delenv('IDENTIFY_AGREEMENT_MIN')
    save_scan_match_config({'identify_agreement_min': 1})
    assert identify_agreement_min() == 1


@pytest.mark.parametrize('bad', [0, 5, 'two', True])
def test_bad_values_are_refused(db_session, bad):
    with pytest.raises(ValueError):
        save_scan_match_config({'identify_agreement_min': bad})
