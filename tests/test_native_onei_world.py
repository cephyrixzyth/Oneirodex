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


def _world(monkeypatch, started, record=None):
    saved = []
    _fake_settings(monkeypatch)
    monkeypatch.setattr(onei_world, '_started_on', lambda _today: started)
    monkeypatch.setattr(onei_world, '_chapter_record', lambda: dict(record or {}))
    monkeypatch.setattr(onei_world, '_save_chapter_record',
                        lambda *args: saved.append(args))
    return saved


def test_night_counts_days_plus_reached_milestones(monkeypatch):
    _world(monkeypatch, date(2026, 12, 10))
    state = onei_world.world_state(
        today=date(2026, 12, 14), counts={'games': 12, 'plays': 0, 'members': 1},
    )
    reached = [item['id'] for item in state['milestones'] if item['reached']]
    assert reached == ['first_game', 'ten_games']
    assert state['night'] == 4 + 2
    assert state['started_on'] == '2026-12-10'


def test_finished_chapter_opens_the_next_one_today_at_its_first_night(monkeypatch):
    saved = _world(monkeypatch, date(2026, 1, 1))
    counts = {'games': 1000, 'plays': 500, 'members': 3}
    state = onei_world.world_state(today=date(2026, 12, 14), counts=counts)
    assert all(item['reached'] for item in state['milestones'])
    assert (state['chapter'], state['night']) == (2, 0)
    reached = len(onei_world.MILESTONES)
    assert saved == [(2, date(2026, 12, 14), reached)]


def test_later_chapters_count_days_and_new_milestones_since_they_opened(monkeypatch):
    record = {'started_on': '2026-01-01', 'chapter': 2,
              'chapter_started_on': '2026-12-10', 'chapter_milestones': 2}
    saved = _world(monkeypatch, date(2026, 1, 1), record)
    # Four days in, and one more milestone (fifty games) since the chapter opened.
    state = onei_world.world_state(
        today=date(2026, 12, 14), counts={'games': 60, 'plays': 0, 'members': 1},
    )
    assert (state['chapter'], state['night']) == (2, 4 + 1)
    assert saved == []


def test_the_last_written_chapter_holds_its_last_night(monkeypatch):
    record = {'chapter': onei_world.CHAPTERS_WRITTEN, 'chapter_started_on': '2026-01-01',
              'chapter_milestones': 0}
    saved = _world(monkeypatch, date(2025, 1, 1), record)
    state = onei_world.world_state(
        today=date(2026, 12, 14), counts={'games': 0, 'plays': 0, 'members': 1},
    )
    assert state['chapter'] == onei_world.CHAPTERS_WRITTEN
    assert state['night'] == onei_world.NIGHTS_PER_CHAPTER - 1
    assert state['chapters_written'] == onei_world.CHAPTERS_WRITTEN
    assert saved == []


def test_one_chapter_opens_per_read_and_bad_records_fall_back(monkeypatch):
    progress = onei_world.chapter_progress
    today = date(2026, 12, 14)
    # Waited a year at the end of chapter one: chapter two starts tonight, not later.
    assert progress({}, today=today, started=date(2025, 1, 1), reached=0, written=5) == (2, 0, True)
    # A stored chapter beyond what is written is held at the last written one.
    record = {'chapter': 9, 'chapter_started_on': '2026-12-13', 'chapter_milestones': 0}
    assert progress(record, today=today, started=today, reached=0, written=3) == (3, 1, False)
    # A broken record counts as chapter one.
    assert progress({'chapter': 'x'}, today=today, started=date(2026, 12, 12),
                    reached=0, written=3) == (1, 2, False)


def test_saving_a_chapter_keeps_the_first_day(monkeypatch):
    from oneirodex.utils import global_settings

    row = SimpleNamespace(settings={'onei_world': {'started_on': '2026-12-01'}, 'x': 1})
    monkeypatch.setattr(global_settings, 'global_settings_row', lambda: row)
    monkeypatch.setattr(onei_world, '_commit', lambda: None)
    onei_world._save_chapter_record(2, date(2026, 12, 26), 4)
    assert row.settings == {'x': 1, 'onei_world': {
        'started_on': '2026-12-01', 'chapter': 2,
        'chapter_started_on': '2026-12-26', 'chapter_milestones': 4, 'best_night': 0}}
    assert onei_world._chapter_record()['chapter'] == 2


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


def test_opening_a_chapter_starts_its_furthest_night_again(monkeypatch):
    row = _fake_settings(monkeypatch, {'onei_world': {'started_on': '2026-01-01', 'best_night': 24}})
    state = onei_world.world_state(
        today=date(2026, 12, 14), counts={'games': 0, 'plays': 0, 'members': 1},
    )
    assert (state['chapter'], state['night']) == (2, 0)
    assert row.settings['onei_world']['best_night'] == 0
    nxt = onei_world.world_state(
        today=date(2026, 12, 16), counts={'games': 0, 'plays': 0, 'members': 1},
    )
    assert (nxt['chapter'], nxt['night']) == (2, 2)
