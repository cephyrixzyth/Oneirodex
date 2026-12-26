"""Operator plugin hooks: config loading, safe execution, admin route."""

import json
import sys
import time
from uuid import uuid4

import pytest

from oneirodex.models import User
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import plugin_hooks as hooks
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

ECHO = (
    'import json, os, sys\n'
    'event = json.load(sys.stdin)\n'
    'print(event["type"], os.environ.get("ONEIRODEX_EVENT"), os.environ.get("SECRET_KEY", "no-secret"))\n'
)


def _hook(root, slug, **config):
    folder = root / slug
    folder.mkdir(parents=True)
    (folder / 'echo.py').write_text(ECHO)
    data = {'name': slug, 'events': ['scan', 'test'], 'command': [sys.executable, 'echo.py']}
    data.update(config)
    (folder / 'plugin.json').write_text(json.dumps(data))
    return folder


def test_load_hooks_flags_bad_configs(tmp_path):
    _hook(tmp_path, 'good')
    _hook(tmp_path, 'shell', command='rm -rf /')
    _hook(tmp_path, 'odd', events=['payday'])
    (tmp_path / 'broken').mkdir()
    (tmp_path / 'broken' / 'plugin.json').write_text('{nope')
    loaded = {h.slug: h for h in hooks.load_hooks(tmp_path)}
    assert loaded['good'].error is None and loaded['good'].wants('scan')
    assert not loaded['good'].wants('download')
    assert 'no shell' in loaded['shell'].error
    assert 'payday' in loaded['odd'].error
    assert 'unreadable' in loaded['broken'].error
    assert not loaded['broken'].wants('scan')


def test_run_hook_passes_event_and_strips_secrets(tmp_path, monkeypatch):
    monkeypatch.setenv('SECRET_KEY', 'super-secret')
    hook = hooks._load_one(_hook(tmp_path, 'echo'))
    run = hooks.run_hook(hook, {'type': 'scan', 'payload': {'status': 'Completed'}})
    assert run.status == 'ok', run.output
    assert run.output == 'scan scan no-secret'


def test_run_hook_times_out(tmp_path):
    folder = _hook(tmp_path, 'slow', timeout_s=1)
    (folder / 'echo.py').write_text('import time\ntime.sleep(5)\n')
    run = hooks.run_hook(hooks._load_one(folder), {'type': 'scan'})
    assert run.status == 'timeout'


def test_runner_dispatches_bus_events(tmp_path):
    from oneirodex.utils.event_bus import event_bus

    _hook(tmp_path, 'echo')
    runner = hooks.HookRunner(tmp_path)
    runner.start()
    try:
        time.sleep(0.1)
        event_bus.publish('scan', job_id=1, status='Completed')
        event_bus.publish('scan', job_id=2, status='Completed', visibility_user_id=7)
        deadline = time.time() + 10
        while time.time() < deadline and not runner.recent_runs():
            time.sleep(0.1)
    finally:
        runner.stop()
    runs = runner.recent_runs()
    assert len(runs) == 1, runs
    assert runs[0]['event'] == 'scan' and runs[0]['status'] == 'ok'


@pytest.fixture
def client(db_session, tmp_path, monkeypatch):
    def user(role):
        uid = str(uuid4())
        row = User(name=f'ph_{uid[:8]}', email=f'ph_{uid[:8]}@example.com', role=role,
                   user_id=uid, state=True)
        row.set_password('hook-test-password')
        db_session.add(row)
        return row

    admin, member = user('admin'), user('user')
    db_session.commit()
    _hook(tmp_path, 'echo')
    monkeypatch.setenv('PLUGIN_HOOKS_DIR', str(tmp_path))
    monkeypatch.setattr(hooks, '_runner', None)
    return JsonRoutesClient(build_harvest_member_routes, {'admin': admin, 'member': member})


def test_admin_route_lists_and_test_runs(client, monkeypatch):
    res = client.request('GET', '/api/admin/plugin_hooks', as_user='admin')
    assert res.status_code == 200, res.text
    body = res.json()
    assert body['enabled'] is False
    assert body['hooks'][0]['slug'] == 'echo'
    res = client.request('POST', '/api/admin/plugin_hooks', as_user='admin', json={'slug': 'echo'})
    assert res.status_code == 503
    monkeypatch.setenv('ENABLE_PLUGIN_HOOKS', 'true')
    res = client.request('POST', '/api/admin/plugin_hooks', as_user='admin', json={'slug': 'echo'})
    assert res.status_code == 200, res.text
    assert res.json()['run']['output'].startswith('test test')
    res = client.request('POST', '/api/admin/plugin_hooks', as_user='admin', json={'slug': 'nope'})
    assert res.status_code == 404
    res = client.request('GET', '/api/admin/plugin_hooks', as_user='member')
    assert res.status_code == 403


def test_a_script_in_the_hook_folder_wins_over_path(tmp_path):
    folder = _hook(tmp_path, 'local', command=['python3', 'echo.py'])
    (folder / 'python3').write_text('#!/bin/sh\necho local\n')
    hook = hooks.load_hooks(tmp_path)[0]
    assert hooks._resolve_program(hook) == str((folder / 'python3').resolve())


def test_a_running_hook_is_killed_when_the_server_stops(tmp_path):
    import threading

    folder = _hook(tmp_path, 'slow', command=[sys.executable, 'slow.py'], timeout_s=60)
    (folder / 'slow.py').write_text('import time\ntime.sleep(60)\n')
    stop = threading.Event()
    threading.Timer(0.3, stop.set).start()
    started = time.monotonic()
    run = hooks.run_hook(hooks.load_hooks(tmp_path)[0], {'type': 'test'}, stop)
    assert run.status == 'stopped'
    assert time.monotonic() - started < 10


def _webhook(root, **webhook):
    folder = _hook(root, 'web')
    (folder / 'plugin.json').write_text(json.dumps({'name': 'web', 'events': ['test'], 'webhook': webhook}))
    return hooks._load_one(folder)


def test_webhook_signs_and_hides_its_secret(tmp_path, monkeypatch):
    import hashlib
    import hmac
    from types import SimpleNamespace

    sent = {}

    def fake(method, url, **kwargs):
        sent.update(kwargs, method=method, url=url)
        return SimpleNamespace(status_code=204, close=lambda: None)

    monkeypatch.setattr('oneirodex.utils.http_safe.safe_request', fake)
    secret = 'a-long-enough-secret'
    hook = _webhook(tmp_path, url='https://automation.example/hook/private-part', secret=secret)
    assert hook.error is None
    shown = json.dumps(hook.to_dict()) + repr(hook)
    assert secret not in shown and 'private-part' not in shown
    assert hook.to_dict()['webhook'] == {'host': 'automation.example', 'signed': True}

    run = hooks.run_hook(hook, {'type': 'test', 'payload': {'a': 1}})
    assert (run.status, run.output) == ('ok', 'HTTP 204')
    assert sent['method'] == 'POST' and sent['max_redirects'] == 0
    signed = sent['headers']['X-Oneirodex-Timestamp'].encode() + b'.' + sent['data']
    assert sent['headers']['X-Oneirodex-Signature'] == (
        'sha256=' + hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest())


def test_webhook_failures_do_not_leak_the_address(tmp_path, monkeypatch):
    monkeypatch.setenv('ALLOW_PRIVATE_LAN_URLS', 'false')
    run = hooks.run_hook(_webhook(tmp_path, url='http://127.0.0.1:9/private-part'), {'type': 'test'})
    assert run.status == 'failed' and 'not allowed' in run.output
    assert 'private-part' not in run.output


@pytest.mark.parametrize('webhook', [
    {'url': 'ftp://x.example/'}, {'url': 'not a url'}, {'url': 'http://[bad'}, {},
    {'url': 'https://x.example/', 'secret': 'short'},
])
def test_webhook_bad_configs(tmp_path, webhook):
    assert _webhook(tmp_path, **webhook).error


def test_webhook_and_command_together_is_refused(tmp_path):
    folder = _hook(tmp_path, 'both', webhook={'url': 'https://x.example/'})
    assert 'not both' in hooks._load_one(folder).error
