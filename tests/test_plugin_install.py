"""Plugins installed from the admin page: looked at first, off at first, plain files only."""
import io
import json
import stat
import sys
import zipfile

import pytest

from oneirodex.utils import plugin_hooks as hooks
from oneirodex.utils import plugin_install as install
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse
from tests.test_plugin_hooks import ECHO, _hook, client  # noqa: F401 -- the fixture


def package(files=None, top='', **manifest):
    data = {'name': 'Scan ping', 'events': ['scan', 'test'], 'command': [sys.executable, 'echo.py'], **manifest}
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w') as archive:
        archive.writestr(f'{top}plugin.json', json.dumps(data))
        for name, body in (files or {'echo.py': ECHO}).items():
            archive.writestr(name if isinstance(name, zipfile.ZipInfo) else f'{top}{name}', body)
    return out.getvalue()


@pytest.fixture
def on(tmp_path, monkeypatch):
    monkeypatch.setenv('ENABLE_PLUGIN_HOOKS', 'true')
    monkeypatch.setenv('ENABLE_PLUGIN_INSTALL', 'true')
    monkeypatch.setenv('PLUGIN_HOOKS_DIR', str(tmp_path))
    monkeypatch.setattr(hooks, '_runner', None)
    return tmp_path


def put(data):
    return install.open_package(data, confirm=install.open_package(data)['sha256'], source='x.zip', by='me')


def names(folder):
    return sorted(item.name for item in folder.iterdir())


def test_looking_writes_nothing_and_installing_starts_switched_off(on):
    data = package(top='ping-main/')
    found = install.open_package(data)
    assert found['slug'] == 'scan-ping' and found['replaces'] is False
    assert [item['path'] for item in found['files']] == ['echo.py', 'plugin.json']
    assert names(on) == []
    install.open_package(data, confirm=found['sha256'])
    assert names(on) == ['scan-ping']
    assert not hooks.load_hooks(on)[0].wants('scan')
    install.switch('scan-ping', True)
    hook = hooks.load_hooks(on)[0]
    assert hook.wants('scan') and hooks.run_hook(hook, {'type': 'scan'}).status == 'ok'
    install.remove('scan-ping')
    assert names(on) == []


def test_only_the_package_that_was_looked_at_is_installed(on):
    seen = install.open_package(package())['sha256']
    with pytest.raises(install.PluginError, match='changed'):
        install.open_package(package(name='Other'), confirm=seen)
    assert names(on) == []


def test_an_update_is_off_again_and_keeps_its_data(on):
    put(package(id='ping'))
    install.switch('ping', True)
    (on / 'ping' / 'data').mkdir()
    (on / 'ping' / 'data' / 'seen.txt').write_text('7')
    put(package({'echo.py': ECHO, 'data/seen.txt': '0'}, id='ping'))
    assert (on / 'ping' / 'data' / 'seen.txt').read_text() == '7'
    assert hooks.load_hooks(on)[0].on is False
    assert names(on) == ['ping']


def test_plugins_put_there_by_hand_are_never_replaced_or_removed(on):
    _hook(on, 'mine')
    with pytest.raises(install.PluginError, match='by hand'):
        put(package(id='mine'))
    with pytest.raises(install.PluginError, match='by hand'):
        install.remove('mine')
    assert hooks.load_hooks(on)[0].on and names(on) == ['mine']


def _link():
    item = zipfile.ZipInfo('link')
    item.external_attr = (stat.S_IFLNK | 0o777) << 16
    return item


@pytest.mark.parametrize('data', [
    b'not a zip', package({'../out.py': 'x'}), package({'/etc/x': 'x'}), package({'a\\b': 'x'}),
    package({'C:x': 'x'}), package({_link(): '/etc/passwd'}), package({'A.py': 'x', 'a.py': 'y'}),
    package({f'{n}.txt': 'x' for n in range(install.MAX_FILES)}), package(id='../up'), package(id='.hid'),
    package(command='rm -rf /'), package(events=['payday']), package({'nul.txt': 'x'}),
])
def test_unsafe_or_broken_packages_are_refused(on, data):
    with pytest.raises(install.PluginError):
        install.open_package(data)
    assert names(on) == [] and not (on.parent / 'out.py').exists()


def test_a_package_that_unpacks_too_large_is_refused(on, monkeypatch):
    monkeypatch.setattr(install, 'MAX_UNPACKED', 1000)
    with pytest.raises(install.PluginError, match='64 MB'):
        install.open_package(package({'big': 'x' * 2000}))


def test_a_link_must_be_https(on):
    with pytest.raises(install.PluginError, match='https'):
        install.fetch_package('http://example.com/a.zip')


def test_admin_routes(client, monkeypatch, tmp_path):  # noqa: F811
    url, data = '/api/admin/plugin_package', package()
    assert client.request('POST', url, content=data, as_user='admin').status_code == 503
    monkeypatch.setenv('ENABLE_PLUGIN_HOOKS', 'true')
    assert client.request('POST', url, content=data, as_user='admin').status_code == 503
    monkeypatch.setenv('ENABLE_PLUGIN_INSTALL', 'true')
    assert client.request('POST', url, content=data, as_user='member').status_code == 403
    seen = client.request('POST', url, content=data, as_user='admin')
    assert seen.status_code == 200 and seen.json()['installed'] is False, seen.text
    done = client.request('POST', f"{url}?install={seen.json()['package']['sha256']}&name=a.zip",
                          content=data, as_user='admin')
    assert done.json()['installed'] is True, done.text
    one = '/api/admin/plugin_hooks/scan-ping'
    assert client.request('PUT', one, json={'on': 'yes'}, as_user='admin').status_code == 400
    assert client.request('PUT', one, json={'on': True}, as_user='member').status_code == 403
    test = {'slug': 'scan-ping'}
    assert client.request('POST', '/api/admin/plugin_hooks', json=test, as_user='admin').status_code == 409
    assert client.request('PUT', one, json={'on': True}, as_user='admin').status_code == 200
    ran = client.request('POST', '/api/admin/plugin_hooks', json=test, as_user='admin').json()
    assert ran['run']['status'] == 'ok'
    body = client.request('GET', '/api/admin/plugin_hooks', as_user='admin').json()
    assert body['installed']['scan-ping']['source'] == 'a.zip' and body['install_enabled'] is True
    assert {hook['slug']: hook['on'] for hook in body['hooks']} == {'echo': True, 'scan-ping': True}
    assert client.request('DELETE', '/api/admin/plugin_hooks/echo', as_user='admin').status_code == 409
    assert client.request('DELETE', one, as_user='admin').status_code == 200
    assert client.request('DELETE', one, as_user='admin').status_code == 404
