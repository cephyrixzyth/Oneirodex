"""The public demo refuses changes so one visitor can't spoil it for the next."""
from oneirodex.runtime_native import demo_read_only


def test_only_on_a_public_demo(monkeypatch):
    monkeypatch.delenv('ONEIRODEX_PUBLIC_DEMO', raising=False)
    assert not demo_read_only.blocks('POST', '/api/me/password')
    monkeypatch.setenv('ONEIRODEX_PUBLIC_DEMO', 'true')
    assert demo_read_only.blocks('POST', '/api/me/password')
    assert demo_read_only.blocks('PUT', '/api/games/x/rating')
    assert demo_read_only.blocks('DELETE', '/api/tokens/1')
    monkeypatch.setenv('ONEIRODEX_DEMO_READ_ONLY', 'false')
    assert not demo_read_only.blocks('POST', '/api/me/password')


def test_reading_signing_in_and_playing_still_work(monkeypatch):
    monkeypatch.setenv('ONEIRODEX_PUBLIC_DEMO', 'true')
    assert not demo_read_only.blocks('GET', '/api/me/backlog')
    assert not demo_read_only.blocks('POST', '/logout')
    assert not demo_read_only.blocks('POST', '/api/playtime/sessions')
    assert not demo_read_only.blocks('POST', '/api/playtime/sessions/4/heartbeat')
    assert demo_read_only.blocks('PUT', '/api/playtime/sessions/4/note')


def test_demo_server_answers_403_with_a_reason(client, monkeypatch):
    monkeypatch.setenv('ONEIRODEX_PUBLIC_DEMO', 'true')
    resp = client.post('/api/me/feeds', json={})
    assert resp.status_code == 403
    assert resp.get_json()['code'] == 'demo_read_only'
