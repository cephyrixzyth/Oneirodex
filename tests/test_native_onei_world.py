from __future__ import annotations

from contextlib import nullcontext
from datetime import date
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient
from flask import Flask

from oneirodex.runtime_native.onei_world import create_onei_world_router
from oneirodex.runtime_native.session_compat import dump_session_cookie
from oneirodex.utils import onei_world

SECRET = 'native-onei-world-secret'


class FakeWorld:
    def __init__(self):
        self.calls = 0

    def state(self):
        self.calls += 1
        return {'chapter': 1, 'night': 3, 'nights_in_chapter': 25,
                'started_on': '2026-12-12', 'milestones': []}


def make_client(data):
    flask_app = Flask(__name__)
    flask_app.config.update(SECRET_KEY=SECRET, TESTING=True)
    flask_app.add_url_rule('/login', endpoint='login.login', view_func=lambda: 'login')
    actor = SimpleNamespace(id=167, user_id='member-167', name='member-one', role='user',
                            is_active=True, state=True, is_authenticated=True)
    manager = SimpleNamespace(
        login_view='login.login', blueprint_login_views={},
        login_message='Please log in to access this page.', login_message_category='message',
        localize_callback=None, session_protection='basic',
    )
    router = create_onei_world_router(
        flask_app,
        find_user=lambda user_id: actor if user_id == 167 else None,
        find_token=lambda _prefix: None,
        commit_token_touch=lambda _token: None,
        load_user_id=lambda value: actor if value.split(':', 1)[0] == '167' else None,
        login_manager=manager,
        data_access=data,
        database_scope=lambda _app: nullcontext(),
    )
    app = FastAPI()
    app.include_router(router)
    return TestClient(app)


def test_signed_in_member_reads_household_world_without_caching():
    data = FakeWorld()
    client = make_client(data)
    client.cookies.set('session', dump_session_cookie({'_user_id': '167:fp'}, SECRET))
    response = client.get('/api/onei/world')
    assert response.status_code == 200
    body = response.json()
    assert body['ok'] is True and body['night'] == 3 and body['chapter'] == 1
    assert response.headers['Cache-Control'] == 'private, no-store'
    assert data.calls == 1
    head = client.head('/api/onei/world')
    assert head.status_code == 200 and head.content == b''


def test_signed_out_request_does_not_read_world():
    data = FakeWorld()
    response = make_client(data).get('/api/onei/world', headers={'Accept': 'application/json'},
                                      follow_redirects=False)
    assert response.status_code in {302, 401}
    assert data.calls == 0


def _fake_settings(monkeypatch, settings=None):
    from oneirodex.utils import global_settings

    row = SimpleNamespace(settings=settings if settings is not None else {})
    monkeypatch.setattr(global_settings, 'global_settings_row', lambda: row)
    monkeypatch.setattr(onei_world, '_commit', lambda: None)
    return row


def test_night_counts_days_plus_reached_milestones(monkeypatch):
    _fake_settings(monkeypatch)
    monkeypatch.setattr(onei_world, '_started_on', lambda _today: date(2026, 12, 10))
    state = onei_world.world_state(
        today=date(2026, 12, 14), counts={'games': 12, 'plays': 0, 'members': 1},
    )
    reached = [item['id'] for item in state['milestones'] if item['reached']]
    assert reached == ['first_game', 'ten_games']
    assert state['night'] == 4 + 2
    assert state['started_on'] == '2026-12-10'


def test_night_stops_at_the_last_night_of_chapter_one(monkeypatch):
    _fake_settings(monkeypatch)
    monkeypatch.setattr(onei_world, '_started_on', lambda _today: date(2026, 1, 1))
    state = onei_world.world_state(
        today=date(2026, 12, 14), counts={'games': 500, 'plays': 50, 'members': 3},
    )
    assert state['night'] == onei_world.CHAPTER_ONE_NIGHTS - 1
    assert all(item['reached'] for item in state['milestones'])


def test_first_read_records_start_day_and_keeps_other_settings(monkeypatch):
    from oneirodex.utils import global_settings

    row = SimpleNamespace(settings={'showSystemLogo': True})
    commits = []
    monkeypatch.setattr(global_settings, 'global_settings_row', lambda: row)
    monkeypatch.setattr(onei_world, '_commit', lambda: commits.append(1))
    assert onei_world._started_on(date(2026, 12, 14)) == date(2026, 12, 14)
    assert row.settings == {'showSystemLogo': True,
                            'onei_world': {'started_on': '2026-12-14'}}
    assert commits == [1]
    # Later reads keep the first day, so the story never restarts.
    assert onei_world._started_on(date(2026, 12, 20)) == date(2026, 12, 14)
    assert commits == [1]


def test_future_start_day_is_reset_to_today(monkeypatch):
    from oneirodex.utils import global_settings

    row = SimpleNamespace(settings={'onei_world': {'started_on': '2030-01-01'}})
    monkeypatch.setattr(global_settings, 'global_settings_row', lambda: row)
    monkeypatch.setattr(onei_world, '_commit', lambda: None)
    assert onei_world._started_on(date(2026, 12, 14)) == date(2026, 12, 14)
    assert row.settings['onei_world']['started_on'] == '2026-12-14'


def test_night_never_goes_back_when_a_milestone_is_lost(monkeypatch):
    row = _fake_settings(monkeypatch)
    monkeypatch.setattr(onei_world, '_started_on', lambda _today: date(2026, 12, 10))
    first = onei_world.world_state(
        today=date(2026, 12, 14), counts={'games': 12, 'plays': 1, 'members': 2},
    )
    assert first['night'] == 4 + 4
    assert row.settings['onei_world']['best_night'] == 8
    # Games removed and a member deleted: the lamps already lit stay lit.
    later = onei_world.world_state(
        today=date(2026, 12, 14), counts={'games': 3, 'plays': 1, 'members': 1},
    )
    assert later['night'] == 8


def test_clock_moving_back_keeps_the_furthest_night(monkeypatch):
    row = _fake_settings(monkeypatch, {'onei_world': {'started_on': '2026-12-01', 'best_night': 12}})
    state = onei_world.world_state(
        today=date(2026, 11, 20), counts={'games': 0, 'plays': 0, 'members': 1},
    )
    assert state['night'] == 12
    assert row.settings['onei_world'] == {'started_on': '2026-11-20', 'best_night': 12}


def test_unreadable_best_night_is_ignored(monkeypatch):
    row = _fake_settings(monkeypatch, {'onei_world': {'started_on': '2026-12-10', 'best_night': 'x'}})
    state = onei_world.world_state(
        today=date(2026, 12, 12), counts={'games': 0, 'plays': 0, 'members': 1},
    )
    assert state['night'] == 2
    assert row.settings['onei_world']['best_night'] == 2
