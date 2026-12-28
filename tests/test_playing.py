"""Pictures of saved states, notes for a game, achievements next to friends, and play goals."""

from datetime import datetime, timedelta, timezone
from io import BytesIO
from uuid import uuid4

import pytest
from PIL import Image
from sqlalchemy import select
from werkzeug.datastructures import FileStorage

from oneirodex.models import (
    EmulatorSave, EmulatorSaveGeneration, Game, GameNotebook, Library, PlayGoal, PlaySession, User, UserFriendship,
    UserLibraryAccess, UserPreference, user_game_status,
)
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import emulator_saves, goals, retroachievements, save_gifts, year_review
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


@pytest.fixture
def world(db_session):
    users = {}
    for name, role in (('admin', 'admin'), ('sam', 'user'), ('jo', 'user'), ('kid', 'child')):
        uid = str(uuid4())
        row = User(name=f'{name}_{uid[:8]}', email=f'{uid[:8]}@example.com', role=role, user_id=uid, state=True)
        row.set_password('playing-test-password')
        db_session.add(row)
        users[name] = row
    db_session.commit()
    return JsonRoutesClient(build_harvest_member_routes, users), users


@pytest.fixture
def library(db_session):
    row = Library(name=f'PL_{uuid4().hex[:6]}', platform=LibraryPlatform.NES)
    db_session.add(row)
    db_session.commit()
    return row


def _game(db_session, library, name, **fields):
    row = Game(uuid=str(uuid4()), name=name, library_uuid=library.uuid, **fields)
    db_session.add(row)
    db_session.commit()
    return row


@pytest.fixture
def saves_dir(monkeypatch, tmp_path):
    monkeypatch.setattr(emulator_saves, '_saves_root', lambda: str(tmp_path))
    monkeypatch.setattr(emulator_saves, 'save_sync_enabled', lambda: True)
    return tmp_path


def _store(user, game, slot='auto', data=b'state', **extra):
    return emulator_saves.store_save(
        user_id=user.id, game_uuid=game.uuid, slot_name=slot, device_name='Browser',
        file_storage=FileStorage(stream=BytesIO(data), filename='cloud.state'), **extra)


def _png(size=(640, 480)):
    out = BytesIO()
    Image.new('RGB', size, (200, 30, 30)).save(out, 'PNG')
    return out.getvalue()


# -- saved states -------------------------------------------------------------

def test_a_state_keeps_a_small_picture_of_the_screen(world, db_session, library, saves_dir):
    client, users = world
    game = _game(db_session, library, 'Pictured')
    url = f'/api/games/{game.uuid}/saves/auto/picture'
    assert _store(users['sam'], game, picture=_png()).to_dict()['has_picture'] is True
    response = client.request('GET', url, as_user='sam')
    assert response.status_code == 200 and response.headers['content-type'] == 'image/webp'
    with Image.open(BytesIO(response.content)) as picture:
        assert picture.size == (320, 240)
    # Somebody else's save has no picture for you.
    assert client.request('GET', url, as_user='jo').status_code == 404
    # A newer save without a picture never shows the old screen.
    assert _store(users['sam'], game, data=b'newer').to_dict()['has_picture'] is False
    assert client.request('GET', url, as_user='sam').status_code == 404


@pytest.mark.parametrize('raw', [b'', b'<svg/>', b'\x89PNG broken', b'x' * (emulator_saves.MAX_PICTURE_BYTES + 1)])
def test_a_bad_picture_never_stops_a_save(db_session, world, library, saves_dir, raw):
    game = _game(db_session, library, 'Bad picture')
    assert _store(world[1]['sam'], game, picture=raw).to_dict()['has_picture'] is False


def test_automatic_saves_replace_each_other_but_keep_the_last_sitting(db_session, world, library, saves_dir):
    sam = world[1]['sam']
    game = _game(db_session, library, 'Autosaved')
    row = _store(sam, game, data=b'yesterday')
    row.updated_at = datetime.now(timezone.utc) - timedelta(hours=20)
    db_session.commit()

    def versions():
        return db_session.execute(select(EmulatorSaveGeneration).filter_by(save_id=row.id)).scalars().all()

    for number in range(5):
        _store(sam, game, data=b'today %d' % number, checkpoint=True)
    assert len(versions()) == 1
    assert row.revision == 6 and emulator_saves.read_save_bytes(row) == b'today 4'
    # The replaced files are gone: this one and yesterday's stay.
    assert len(list(saves_dir.rglob('*.save'))) == 2
    # A save made by hand keeps what it replaces.
    _store(sam, game, data=b'by hand')
    assert len(versions()) == 2


def test_each_player_resumes_only_its_own_states(db_session, world, library, saves_dir):
    sam, jo = world[1]['sam'], world[1]['jo']
    game = _game(db_session, library, 'Two players')
    _store(sam, game)
    other = _store(sam, game, slot='auto-emulatorjs')
    assert emulator_saves.is_state_slot(other)
    found = emulator_saves.latest_states_by_engine(sam.id, [game.uuid])[game.uuid]
    assert {engine: row['slot_name'] for engine, row in found.items()} == {
        'webretro': 'auto', 'emulatorjs': 'auto-emulatorjs'}
    assert emulator_saves.latest_state_by_game(sam.id, [game.uuid])[game.uuid]['slot_name'] == 'auto'
    db_session.add(UserFriendship(user_id=sam.id, friend_user_id=jo.id, status='accepted'))
    db_session.commit()
    with pytest.raises(save_gifts.GiftError, match='cannot be given'):
        save_gifts.give_save(sam, game, 'auto-emulatorjs', jo.id)


# -- notebook -----------------------------------------------------------------

def test_games_to_continue_are_yours_and_newest_first(world, db_session, library, saves_dir, monkeypatch):
    client, users = world
    engines = {}
    monkeypatch.setattr('oneirodex.utils.play_url.browse_play_fields', lambda game: {
        'play_url': f'/play/{game.uuid}', 'browser_player': engines[game.name]})
    older, newer = _game(db_session, library, 'Older'), _game(db_session, library, 'Newer')
    moved, battery = _game(db_session, library, 'Moved'), _game(db_session, library, 'Battery only')
    engines.update({'Older': 'webretro', 'Newer': 'emulatorjs', 'Moved': 'nostalgist', 'Battery only': 'webretro'})
    _store(users['sam'], older).updated_at = datetime.now(timezone.utc) - timedelta(hours=3)
    db_session.commit()
    _store(users['sam'], newer, slot='auto-emulatorjs', picture=_png())
    # This one opens in another player now, so its state would not load there.
    _store(users['sam'], moved)
    _store(users['sam'], battery, slot='cloud-sram')

    found = client.request('GET', '/api/me/continue', as_user='sam').json()['games']
    assert [row['name'] for row in found] == ['Newer', 'Older']
    assert found[0]['state']['has_picture'] is True and found[0]['play_url'] == f'/play/{newer.uuid}'
    assert client.request('GET', '/api/me/continue', as_user='jo').json()['games'] == []
    # A child without access to the library no longer sees it.
    _store(users['kid'], older)
    assert client.request('GET', '/api/me/continue', as_user='kid').json()['games'] == []


def test_a_notebook_changes_only_what_is_named(world, db_session, library):
    client, users = world
    game = _game(db_session, library, 'Noted')
    url = f'/api/games/{game.uuid}/notebook'
    assert client.request('GET', url, as_user='sam').json()['text'] == ''
    client.request('PUT', url, as_user='sam', json={'text': ' The key is under the bed. '})
    client.request('PUT', url, as_user='sam', json={'items': [{'text': ' Find  the key ', 'done': True},
                                                             {'text': 'Open the door'}]})
    body = client.request('PUT', url, as_user='sam', json={'pins': [7, 7, 9]}).json()
    assert body['text'] == 'The key is under the bed.'
    assert body['items'] == [{'text': 'Find the key', 'done': True}, {'text': 'Open the door', 'done': False}]
    assert body['pins'] == [7, 9] and body['shared'] is False
    # Private until it is shared, and then without the pins.
    assert client.request('GET', url, as_user='jo').json()['others'] == []
    client.request('PUT', url, as_user='sam', json={'shared': True})
    other = client.request('GET', url, as_user='jo').json()
    assert other['text'] == '' and other['others'] == [
        {'name': users['sam'].name, 'text': body['text'], 'items': body['items']}]
    assert len(db_session.execute(select(GameNotebook)).scalars().all()) == 1


@pytest.mark.parametrize('body', [
    {'text': 5}, {'text': 'x' * 20_001}, {'items': 'no'}, {'items': [{'text': ' '}]}, {'items': ['line']},
    {'items': [{'text': 'x' * 301}]}, {'items': [{'text': 'x'}] * 201}, {'pins': ['7']}, {'pins': [True]},
    {'pins': list(range(1, 12))},
])
def test_a_notebook_refuses_what_it_cannot_keep(world, db_session, library, body):
    game = _game(db_session, library, 'Refused')
    response = world[0].request('PUT', f'/api/games/{game.uuid}/notebook', as_user='sam', json=body)
    assert response.status_code == 400, response.text


def test_a_child_reads_notes_only_of_games_it_may_open(world, db_session, library):
    client, users = world
    game = _game(db_session, library, 'Locked away')
    url = f'/api/games/{game.uuid}/notebook'
    assert client.request('GET', url, as_user='kid').status_code in (403, 404)
    db_session.add(UserLibraryAccess(user_id=users['kid'].id, library_uuid=library.uuid))
    db_session.commit()
    assert client.request('GET', url, as_user='kid').status_code == 200


# -- achievements -------------------------------------------------------------

def test_achievements_next_to_friends_who_share(world, db_session, library, monkeypatch):
    client, users = world
    game = _game(db_session, library, 'Compared', ra_game_id=11, ra_achievements=2)
    for name, share in (('jo', True), ('admin', False)):
        db_session.add(UserFriendship(user_id=users['sam'].id, friend_user_id=users[name].id, status='accepted'))
        db_session.add(UserPreference(user_id=users[name].id, ra_username=f'ra_{name}', share_activity=share))
    db_session.commit()
    asked = []

    def progress(name, set_id):
        asked.append((name, set_id))
        return {'earned': 1, 'total': 2, 'achievements': [{'id': 1, 'earned': True}, {'id': 2, 'earned': False}]}

    monkeypatch.setattr(retroachievements, 'fetch_member_progress', progress)
    monkeypatch.setattr(retroachievements, 'configured', lambda: True)
    url = f'/api/games/{game.uuid}/achievements/friends'
    body = client.request('GET', url, as_user='sam').json()
    assert body['friends'] == [
        {'id': users['jo'].id, 'name': users['jo'].name, 'earned': 1, 'total': 2, 'earned_ids': [1]}]
    assert asked == [('ra_jo', 11)]
    # No set for this game: nobody is asked.
    other = _game(db_session, library, 'No set')
    assert client.request('GET', f'/api/games/{other.uuid}/achievements/friends', as_user='sam').json()['friends'] == []
    assert len(asked) == 1


def test_missable_achievements_are_marked(monkeypatch):
    retroachievements.clear_progress_cache()
    monkeypatch.setattr(retroachievements, 'configured', lambda: True)
    monkeypatch.setattr(retroachievements, '_api_get', lambda *_: {'NumDistinctPlayers': 10, 'Achievements': {
        '1': {'ID': 1, 'type': 'missable', 'NumAwarded': 2}, '2': {'ID': 2, 'type': 'progression'}, '3': {'ID': 3}}})
    rows = retroachievements.fetch_member_progress('somebody', 5)['achievements']
    retroachievements.clear_progress_cache()
    assert [row['missable'] for row in rows] == [True, False, False]


# -- goals --------------------------------------------------------------------

def _played(db_session, user, game, when, seconds):
    db_session.add(PlaySession(user_id=user.id, game_uuid=game.uuid, started_at=when, last_heartbeat_at=when,
                               ended_at=when, duration_seconds=seconds, status='ended'))
    db_session.commit()


def test_goals_count_play_in_their_period(db_session, world, library):
    sam = world[1]['sam']
    first, second = _game(db_session, library, 'One'), _game(db_session, library, 'Two')
    now = datetime(2026, 3, 4, 12, tzinfo=timezone.utc)  # a Wednesday
    _played(db_session, sam, first, datetime(2026, 3, 1, 22, 30), 7200)  # Sunday, but Monday at UTC+2
    _played(db_session, sam, first, datetime(2026, 3, 3, 20), 5400)
    _played(db_session, sam, second, datetime(2026, 2, 10, 20), 3600)
    db_session.execute(user_game_status.insert().values(
        user_id=sam.id, game_uuid=second.uuid, status='completed', updated_at=datetime(2026, 2, 11)))
    db_session.commit()
    for body in ({'kind': 'hours', 'target': 3, 'period': 'week'}, {'kind': 'games', 'target': 2, 'period': 'month'},
                 {'kind': 'finish', 'target': 1, 'period': 'year'}, {'kind': 'game', 'game_uuid': second.uuid},
                 {'kind': 'game', 'game_uuid': first.uuid, 'due_on': '2026-03-01'}):
        goals.add(sam, body)
    here = goals.view(sam, 120, now=now)
    assert [(row['progress'], row['reached']) for row in here] == [(3, True), (1, False), (1, True), (1, True),
                                                                   (0, False)]
    assert here[0]['ends_on'] == '2026-03-08' and here[0]['days_left'] == 4
    assert here[1]['ends_on'] == '2026-03-31' and here[2]['ends_on'] == '2026-12-31'
    assert here[4]['late'] is True and here[4]['game']['name'] == 'One'
    assert goals.view(sam, 0, now=now)[0]['progress'] == 1


def test_goals_belong_to_one_member(world, db_session, library):
    client, users = world
    created = client.request('POST', '/api/me/goals', as_user='sam',
                             json={'kind': 'hours', 'target': 5, 'period': 'week'}).json()['goals']
    assert len(created) == 1 and client.request('GET', '/api/me/goals', as_user='jo').json()['goals'] == []
    assert client.request('DELETE', f"/api/me/goals/{created[0]['id']}", as_user='jo').status_code == 404
    assert client.request('DELETE', f"/api/me/goals/{created[0]['id']}", as_user='sam').json()['goals'] == []
    game = _game(db_session, library, 'Not for the kid')
    for body in ({}, {'kind': 'hours', 'target': 0, 'period': 'week'}, {'kind': 'hours', 'target': True, 'period': 'week'},
                 {'kind': 'games', 'target': 2, 'period': 'day'}, {'kind': 'game', 'game_uuid': game.uuid, 'due_on': 'x'}):
        assert client.request('POST', '/api/me/goals', as_user='sam', json=body).status_code == 400, body
    assert client.request('POST', '/api/me/goals', as_user='kid',
                          json={'kind': 'game', 'game_uuid': game.uuid}).status_code == 404
    for _ in range(goals.MAX_GOALS):
        goals.add(users['sam'], {'kind': 'hours', 'target': 1, 'period': 'week'})
    with pytest.raises(ValueError, match='at a time'):
        goals.add(users['sam'], {'kind': 'hours', 'target': 1, 'period': 'week'})
    assert db_session.execute(select(PlayGoal)).scalars().first() is not None
    assert db_session.execute(select(EmulatorSave)).scalars().first() is None


def test_a_month_has_its_own_picture(world, db_session, library):
    client, users = world
    game = _game(db_session, library, 'March game')
    _played(db_session, users['sam'], game, datetime(2026, 3, 14, 20), 7200)
    _played(db_session, users['sam'], game, datetime(2026, 4, 1, 20), 3600)
    review = year_review.build(users['sam'], 2026, month=3)
    assert review['total_seconds'] == 7200 and review['month'] == 'March'
    picture = client.request('GET', '/api/me/year-review/2026.svg?month=3', as_user='sam').text
    assert 'March 2026' in picture and 'Biggest day: March 14' in picture and '2 h' in picture
    assert client.request('GET', '/api/me/year-review/2026.svg?month=13', as_user='sam').status_code == 400
    assert year_review.build(users['sam'], 2026, month=12)['total_seconds'] == 0
