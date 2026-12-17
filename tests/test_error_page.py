"""Server error pages are Onei story slides that say what happened and why."""
from __future__ import annotations

import pytest

from oneirodex.utils.error_page import ERROR_COPY, branded_error_html


@pytest.mark.parametrize('status', sorted(ERROR_COPY))
def test_error_page_draws_the_onei_slide_with_a_reason(status):
    page = branded_error_html(status).decode('utf-8')
    label, title, why, _next = ERROR_COPY[status]
    assert page.startswith('<!doctype html>')
    assert 'class="od-onei ' in page and '<svg viewBox="0 0 320 150"' in page
    assert f'<title>{status} ' in page
    assert 'Why: ' in page
    assert 'Go to Library' in page
    # No inline script: the CSP is script-src 'self'.
    assert '<script' not in page and 'onclick' not in page


def test_missing_pages_offer_the_library_and_faults_offer_a_reload():
    assert 'href="">Reload' not in branded_error_html(404).decode()
    assert 'href="">Reload' in branded_error_html(500).decode()
    assert 'href="">Reload' in branded_error_html(503).decode()
