"""Real Chromium: an upgrade must not strand an installed app on the old build.

Release 1.7.7 shipped while installed browsers held the previous
`member-app.js` in the service worker's cache. The entry file keeps one name
across releases, the worker served it cache-first forever, and the stale entry
asked for route chunks the upgrade had deleted: every lazily loaded page
(Wishlist, Calendar, Help, News, Welcome...) failed. This plays that upgrade.
"""
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading
from urllib.parse import urlsplit

import pytest

pytestmark = pytest.mark.integration
ROOT = Path(__file__).resolve().parents[1]
HASH = {'A': 'AAAAaaaa', 'B': 'BBBBbbbb'}


@pytest.fixture(autouse=True)
def browser_tooling():
    pytest.importorskip('playwright.sync_api', reason='Browser integration fixture requires Playwright')


@contextmanager
def release_site(worker: bytes):
    state = {'build': 'A'}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            path, build = urlsplit(self.path).path, state['build']
            headers = {'Cache-Control': 'no-cache'}
            if path == '/sw.js':
                body, kind = worker, 'application/javascript'
                headers['Service-Worker-Allowed'] = '/'
            elif path == '/offline':
                body, kind = b'<!doctype html><title>Offline</title>', 'text/html'
            elif path == '/':
                body, kind = (
                    b'<!doctype html><title>Library</title><script type="module">'
                    b"navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'});"
                    b"const open=location.hash.slice(1)||'openWishlist';"
                    b"window.page=import('/static/dist/member-app/member-app.js')"
                    b'.then((m)=>m[open]()).catch((e)=>"failed: "+e.message);'
                    b'</script>'
                ), 'text/html'
            elif path == '/static/dist/member-app/member-app.js':
                body = ''.join(
                    f"export const open{name} = () => import('./chunks/{name}Page-{HASH[build]}.js')"
                    '.then((m) => m.page);'
                    for name in ('Wishlist', 'Help')
                ).encode()
                kind = 'application/javascript'
            elif path in {f'/static/dist/member-app/chunks/{name}Page-{HASH[build]}.js'
                          for name in ('Wishlist', 'Help')}:
                name = path.rsplit('/', 1)[1].split('Page-')[0].lower()
                body, kind = f"export const page = '{name} from build {build}';".encode(), 'application/javascript'
                headers['Cache-Control'] = 'public, max-age=3600'
            else:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header('Content-Type', kind)
            self.send_header('Content-Length', str(len(body)))
            for key, value in headers.items():
                self.send_header(key, value)
            self.end_headers()
            self.wfile.write(body)

    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f'http://127.0.0.1:{server.server_port}', state
    finally:
        server.shutdown()
        server.server_close()


def play_upgrade(worker: bytes) -> str:
    from playwright.sync_api import sync_playwright

    with release_site(worker) as (origin, state), sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            page = browser.new_page()
            page.goto(origin + '/')
            page.wait_for_function('navigator.serviceWorker.controller !== null || '
                                   'navigator.serviceWorker.ready.then(() => true)')
            page.evaluate('navigator.serviceWorker.ready')
            # Load again under the worker's control so it caches build A.
            page.reload()
            assert page.evaluate('navigator.serviceWorker.controller !== null')
            assert page.evaluate('window.page') == 'wishlist from build A'
            # The upgrade: new entry, old route chunks deleted. The member then
            # opens a page they had not opened before the upgrade.
            state['build'] = 'B'
            page.goto(origin + '/#openHelp')
            page.reload()
            return page.evaluate('window.page')
        finally:
            browser.close()


def test_an_upgrade_reaches_installed_browsers_and_lazy_pages_still_load():
    worker = (ROOT / 'oneirodex' / 'static' / 'app-sw.js').read_bytes()
    assert play_upgrade(worker) == 'help from build B'
