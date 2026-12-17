"""Installable member app — TC-2b thin seats and Quest headsets.

The pieces that have to be true together, or the app is not installable and
nothing says why:

* a manifest is *served* and *linked* from the shells,
* a service worker is served at the origin root with a root scope header,
* the worker caches nothing that belongs to a member,
* an installed window with no network lands on a page that holds no library
  data (the worker precaches it, and a precached shelf would be readable by
  whoever opens the browser next on a shared machine).
"""

from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / 'oneirodex' / 'static'
SW = (STATIC / 'app-sw.js').read_text(encoding='utf-8')


def test_manifest_is_served_without_a_login(client, configured_install):
    """The browser asks for this before anyone has signed in."""
    response = client.get('/manifest.webmanifest')
    assert response.status_code == 200
    assert response.mimetype == 'application/manifest+json'
    body = json.loads(response.get_data(as_text=True))
    # Installed windows should open on the shelf, not the marketing root.
    assert body['start_url'] == '/library'
    # Site-wide scope, or details and play kick out to the browser.
    assert body['scope'] == '/'
    assert body['display'] == 'standalone'
    assert body['name']
    assert len(body['short_name']) <= 12
    sizes = {icon['sizes'] for icon in body['icons']}
    assert {'192x192', '512x512'} <= sizes
    assert any(icon.get('purpose') == 'maskable' for icon in body['icons'])
    for icon in body['icons']:
        assert (ROOT / 'oneirodex' / icon['src'].lstrip('/')).is_file(), icon['src']


def test_service_worker_is_served_at_the_root_with_root_scope(client, configured_install):
    response = client.get('/sw.js')
    assert response.status_code == 200
    assert 'javascript' in response.mimetype
    # Without this header the browser refuses a scope wider than the file's path.
    assert response.headers['Service-Worker-Allowed'] == '/'
    assert response.headers['Cache-Control'] == 'no-cache'


def test_offline_page_carries_no_member_data(client, configured_install):
    response = client.get('/offline')
    assert response.status_code == 200
    assert response.headers['Cache-Control'] == 'no-cache'
    html = response.get_data(as_text=True)
    assert 'No route to your library' in html
    assert 'id="od-offline-retry"' in html
    assert '/static/js/od_offline_retry.js?v=' in html
    assert '{{' not in html and '{%' not in html
    # Not a shelf: nothing member-specific may be precached with this page.
    assert 'game-card' not in html
    assert 'browse_games' not in html


def test_worker_never_caches_member_data():
    """The cache is per-origin, not per-session: it outlives a sign-out."""
    assert "'/api/'" in SW
    assert "'/static/library/images/'" in SW  # cover art is member-visible content
    assert "'/login'" in SW and "'/logout'" in SW
    # Navigations are network-only with a data-free fallback.
    assert "request.mode === 'navigate'" in SW
    assert 'OFFLINE_URL' in SW
    # and a sign-out can drop the lot
    assert 'od-clear-caches' in SW


def test_install_helper_clears_pwa_cache_for_link_or_button_logout():
    install_helper = (STATIC / 'js' / 'od_pwa_install.js').read_text(encoding='utf-8')
    assert 'a[href$="/logout"]' in install_helper
    assert 'button[data-action="logout"]' in install_helper
    assert "postMessage({ type: 'od-clear-caches' })" in install_helper
    assert "removeItem('od.palette.recent')" in install_helper


def test_worker_only_caches_versioned_static_assets():
    assert "'/static/dist/'" in SW
    assert "'/static/vendor/'" in SW
    assert "/static/library/themes/" in SW
    # Same-origin, 200, basic responses only.
    assert "response.status === 200" in SW
    assert "response.type === 'basic'" in SW
    assert "url.origin !== self.location.origin" in SW


def test_installer_refuses_insecure_origins_and_says_where_the_control_is():
    js = (STATIC / 'js' / 'od_pwa_install.js').read_text(encoding='utf-8')
    # Service workers need HTTPS; an install button that cannot install is
    # worse than no button.
    assert 'isSecureContext' in js
    assert 'beforeinstallprompt' in js
    assert 'display-mode: standalone' in js
    # Browsers with no prompt event get a hint, not a dead control.
    assert 'data-od-install-hint' in js
    assert 'od-clear-caches' in js


def test_preferences_offers_the_install_hidden_by_default():
    component = (ROOT / 'frontend' / 'shared' / 'src' / 'PreferencesModal.tsx').read_text(encoding='utf-8')
    assert 'window.isSecureContext' in component
    assert 'installPrompt ?' in component
    assert 'Install this library' in component
    assert 'Add to Home Screen' in component


def test_worker_only_caches_urls_that_change_when_their_bytes_change():
    """Cache-first is a promise that a URL identifies its content.

    `/static/vendor/` also holds the EmulatorJS release, whose loader and cores
    are fetched with no version query at all (`EJS_pathtodata + 'loader.js'`).
    Caching those by prefix meant an installed app kept booting the old cores
    after an operator upgraded EmulatorJS — unreachable short of uninstalling.
    """
    # The rule is enforced, not merely described.
    assert "url.searchParams.has('v')" in SW
    assert 'CONTENT_HASHED_PREFIX' in SW
    # A bare prefix match is no longer sufficient on its own.
    assert 'CACHEABLE_PREFIXES.some' in SW
    assert 'if (url.pathname.startsWith(THEME_PREFIX)) return true;' not in SW
    # v4: the SPA entry bundles are no longer pinned (see app-sw.js); bumped so
    # installs holding a stale member-app.js drop it on activate.
    assert "const VERSION = 'v4'" in SW
    assert 'CONTENT_HASHED_FILE.test(url.pathname)' in SW


def test_worker_drops_superseded_caches_on_activate():
    """Otherwise a fixed rule never reaches the browsers that need it."""
    assert 'caches.delete(name)' in SW
    assert "name.startsWith('oneirodex-')" in SW
    assert '!name.endsWith(VERSION)' in SW


def test_vr_worker_retires_authenticated_cache_without_caching_requests():
    worker = (STATIC / 'vr-sw.js').read_text(encoding='utf-8')
    assert "caches.delete(RETIRED_CACHE)" in worker
    assert "'oneirodex-vr-v1'" in worker
    assert 'self.registration.unregister()' in worker
    assert "event.data?.type === 'od-clear-caches'" in worker
    # The retired worker must not intercept navigations or VR API reads.
    assert "addEventListener('fetch'" not in worker
    assert 'cache.put(' not in worker
    assert 'caches.match(' not in worker
