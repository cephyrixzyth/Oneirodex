"""Details history and locks, content topics, accessibility options, clean-up and automation rules."""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import insert, select

from oneirodex.models import (
    AutomationRule, CleanupRule, Developer, Game, GameCollection, GameCollectionItem, GameFieldChange, Genre,
    LeavingGame, Library, User, UserGameProgress, UserLibraryAccess, UserNotification, user_favorites,
    user_game_status,
)
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import access_features, automation, cleanup, content_topics, detail_history, steam_metadata
from oneirodex.utils.event_logging import set_acting_user
from oneirodex.utils.filter_tree import compile_filter_tree
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

NOW = datetime.now(timezone.utc)
GB = 1024 ** 3


@pytest.fixture(autouse=True)
def _now_is_the_test():
    """Count from the test, not from when this file was read: a full run takes longer than some of these times."""
    global NOW
    NOW = datetime.now(timezone.utc)


@pytest.fixture(autouse=True)
def nobody_signed_in():
    set_acting_user(None)
    yield
    set_acting_user(None)


@pytest.fixture
def world(db_session):
    users = {}
    for name, role in (('admin', 'admin'), ('sam', 'user'), ('kid', 'child'), ('keeper', 'librarian')):
        uid = str(uuid4())
        row = User(name=f'{name}_{uid[:8]}', email=f'{uid[:8]}@example.com', role=role, user_id=uid, state=True)
        row.set_password('library-care-test-password')
        db_session.add(row)
        users[name] = row
    db_session.commit()
    return JsonRoutesClient(build_harvest_member_routes, users), users


@pytest.fixture
def library(db_session):
    row = Library(name=f'LC_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add(row)
    db_session.flush()
    return row


def _game(db_session, library, name, *, age_days=0, **fields):
    row = Game(uuid=str(uuid4()), name=name, library_uuid=library.uuid, **fields)
    row.date_created = (NOW - timedelta(days=age_days)).replace(tzinfo=None)
    db_session.add(row)
    db_session.commit()
    return row


def _changes(db_session, game):
    return [(row.field, row.old, row.new, row.source) for row in db_session.execute(
        select(GameFieldChange).filter_by(game_uuid=game.uuid).order_by(GameFieldChange.id)).scalars()]


def _titles(db_session, user):
    return [row.title for row in db_session.execute(
        select(UserNotification).filter_by(user_id=user.id).order_by(UserNotification.id)).scalars()]


# -- details history ----------------------------------------------------------

def test_a_change_is_noted_with_its_source(db_session, library):
    game = _game(db_session, library, 'Old name', summary='One')
    assert _changes(db_session, game) == []
    db_session.expire(game)
    with detail_history.by('IGDB'):
        game.name = 'New name'
        game.summary = 'One'
        game.developer = Developer(name=f'Studio {uuid4().hex[:6]}')
        game.genres = [Genre(name=f'Genre {uuid4().hex[:6]}')]
    db_session.commit()
    assert {(field, source) for field, _old, _new, source in _changes(db_session, game)} == {
        ('name', 'IGDB'), ('developer', 'IGDB'), ('genres', 'IGDB')}
    assert ('name', 'Old name', 'New name', 'IGDB') in _changes(db_session, game)


def test_a_lock_stops_sources_but_not_people(db_session, library, world):
    _client, users = world
    first, second = (Developer(name=f'Dev {uuid4().hex[:6]}') for _ in range(2))
    genre, other = (Genre(name=f'Genre {uuid4().hex[:6]}') for _ in range(2))
    db_session.add_all([first, second, genre, other])
    game = _game(db_session, library, 'Mine', developer=first, genres=[genre])
    for field in ('name', 'developer', 'genres'):
        detail_history.set_lock(game, field, True)
    game.name, game.summary = 'Theirs', 'Filled in'
    game.developer_id = second.id
    game.genres = [other]
    db_session.commit()
    db_session.expire_all()
    assert (game.name, game.summary, game.developer.name) == ('Mine', 'Filled in', first.name)
    assert [row.name for row in game.genres] == [genre.name]
    assert [row[0] for row in _changes(db_session, game)] == ['summary']

    game.developer = second
    game.genres.append(other)
    db_session.commit()
    db_session.expire_all()
    assert game.developer.name == first.name and [row.name for row in game.genres] == [genre.name]

    set_acting_user(users['keeper'].id)
    game.name = 'Mine, fixed'
    db_session.commit()
    assert game.name == 'Mine, fixed'
    assert _changes(db_session, game)[-1] == ('name', 'Mine', 'Mine, fixed', 'Edited by hand')


def test_history_locks_and_undo_over_the_api(db_session, library, world):
    client, _users = world
    genre = Genre(name=f'Genre {uuid4().hex[:6]}')
    game = _game(db_session, library, 'Right', genres=[genre], first_release_date=datetime(1994, 3, 19))
    with detail_history.by('Steam'):
        game.name = 'Wrong'
        game.genres = []
        game.first_release_date = datetime(2020, 1, 1)
    db_session.commit()
    path = f'/api/games/{game.uuid}/details-history'
    assert client.request('GET', path, as_user='sam').status_code == 403
    data = client.request('GET', path, as_user='keeper').json()
    by_field = {row['field']: row for row in data['changes']}
    assert by_field['name']['by'] == 'Steam' and by_field['first_release_date']['old'] == '1994-03-19'
    for field in ('name', 'genres', 'first_release_date'):
        assert client.request('POST', path, as_user='keeper', json={'undo': by_field[field]['id']}).status_code == 200
    db_session.expire_all()
    assert game.name == 'Right' and [row.name for row in game.genres] == [genre.name]
    assert game.first_release_date.date().isoformat() == '1994-03-19'
    data = client.request('PUT', path, as_user='keeper', json={'field': 'name', 'locked': True}).json()
    assert [row['field'] for row in data['fields'] if row['locked']] == ['name']
    assert client.request('PUT', path, as_user='keeper', json={'field': 'size', 'locked': True}).status_code == 400
    other = _game(db_session, library, 'Other')
    assert client.request('POST', f'/api/games/{other.uuid}/details-history', as_user='keeper',
                       json={'undo': by_field['name']['id']}).status_code == 404


def test_old_changes_are_forgotten_except_the_latest(db_session, library):
    game = _game(db_session, library, 'One')
    for name in ('Two', 'Three'):
        game.name = name
        db_session.commit()
    for row in db_session.execute(select(GameFieldChange).filter_by(game_uuid=game.uuid)).scalars():
        row.created_at = NOW - timedelta(days=400)
    db_session.commit()
    detail_history.forget_old()
    assert [row[2] for row in _changes(db_session, game)] == ['Three']


# -- topics and accessibility -------------------------------------------------

def test_board_words_become_topics():
    rows = [{'rating_content_descriptions': [{'description': text} for text in (
        'Blood and Gore', 'Intense Violence', 'Use of Alcohol', 'Strong Language', 'Simulated Gambling',
        'In-Game Purchases (Includes Random Items)', 'Users Interact', 'Sexual Themes', 'Something else')]}]
    assert content_topics.from_igdb(rows) == sorted([
        'blood', 'violence', 'drugs', 'language', 'gambling', 'purchases', 'online', 'sex'])
    assert content_topics.from_steam({'ids': [1, 2, 5]}) == ['sex', 'violence']
    assert content_topics.from_steam(None) == []


def test_steam_fills_accessibility_and_the_filter_finds_it(db_session, library):
    game, other = _game(db_session, library, 'A', steam_app_id=1), _game(db_session, library, 'B')
    metadata = steam_metadata.steam_details_to_metadata({
        'name': 'A', 'categories': ['Single-player', 'Subtitle Options', 'Save Anytime', 'Camera Comfort'],
        'content_descriptors': {'ids': [2]}})
    steam_metadata.apply_steam_metadata_to_game(game, metadata)
    db_session.commit()
    assert game.access_features == ['save_anytime', 'subtitles', 'camera_comfort']
    assert game.content_topics == ['violence']

    def found(tree):
        return set(db_session.execute(select(Game.name).where(
            Game.library_uuid == library.uuid, compile_filter_tree(tree))).scalars())

    both = {'field': 'access_feature', 'value': ['subtitles', 'save_anytime']}
    assert found(both) == {'A'}
    assert found({'field': 'access_feature', 'value': ['subtitles', 'untimed']}) == set()
    assert found({'op': 'not', 'nodes': [{'field': 'content_topic', 'value': ['violence', 'gambling']}]}) == {'B'}
    assert other.content_topics is None


def test_backfill_asks_each_game_once(db_session, library, monkeypatch):
    game = _game(db_session, library, 'Gone from the store', steam_app_id=999999)
    monkeypatch.setattr(steam_metadata, 'fetch_steam_app_details', lambda *_args, **_kwargs: None)
    assert access_features.backfill(100)['failed'] >= 1
    assert game.access_features == []


def test_content_warning_choice(world):
    client, _users = world
    path = '/api/me/content-warnings'
    assert client.request('GET', path, as_user='sam').json()['chosen'] == []
    chosen = client.request('PUT', path, as_user='sam', json={'topics': ['fear', 'violence']}).json()['chosen']
    assert chosen == ['violence', 'fear']
    assert client.request('PUT', path, as_user='sam', json={'topics': ['spiders']}).status_code == 400
    assert client.request('GET', path, as_user='sam').json()['chosen'] == ['violence', 'fear']


# -- clean-up -----------------------------------------------------------------

@pytest.fixture
def old_games(db_session, library, world):
    _client, users = world
    made = {name: _game(db_session, library, name, age_days=900, size=size * GB) for name, size in (
        ('Forgotten', 50), ('Small', 1), ('Played', 50), ('Favorite', 50), ('Started', 50), ('Matched out', 50))}
    made['New'] = _game(db_session, library, 'New', age_days=3, size=50 * GB)
    recent = (NOW - timedelta(days=20)).replace(tzinfo=None)
    long_ago = (NOW - timedelta(days=800)).replace(tzinfo=None)
    sam = users['sam'].id
    db_session.add_all([UserGameProgress(user_id=sam, game_uuid=made['Played'].uuid, last_played_at=recent),
                        UserGameProgress(user_id=sam, game_uuid=made['Forgotten'].uuid, last_played_at=long_ago)])
    db_session.execute(insert(user_favorites).values(user_id=sam, game_uuid=made['Favorite'].uuid))
    db_session.execute(insert(user_game_status).values(
        user_id=sam, game_uuid=made['Started'].uuid, status='unfinished', updated_at=long_ago))
    db_session.commit()
    return made


RULE = {'name': 'Big and forgotten', 'unplayed_months': 12, 'min_size_gb': 10, 'grace_days': 30,
        'tree': {'op': 'not', 'nodes': [{'field': 'name', 'value': 'Matched out'}]}}


def test_only_forgotten_games_are_listed_and_nothing_is_deleted(db_session, world, old_games):
    client, users = world
    assert client.request('POST', '/api/library-care/cleanup', as_user='keeper', json=RULE).status_code == 403
    assert client.request('POST', '/api/library-care/cleanup/preview', as_user='admin', json=RULE).json()['count'] == 1
    rule_id = client.request('POST', '/api/library-care/cleanup', as_user='admin', json=RULE).json()['rule']['id']
    cleanup.run_due(NOW)
    listed = client.request('GET', '/api/library-care/leaving', as_user='sam').json()['games']
    assert [(row['name'], row['ready']) for row in listed] == [('Forgotten', False)]
    assert _titles(db_session, users['sam']) == ['A game may leave the library']

    # Once a day at most, and one notice to the admins when the time is up.
    cleanup.run_due(NOW + timedelta(hours=1))
    for days in (31, 32):
        cleanup.run_due(NOW + timedelta(days=days))
    assert _titles(db_session, users['sam']) == ['A game may leave the library']
    assert _titles(db_session, users['admin']) == ['A game may leave the library', 'A game can be deleted now']
    assert db_session.get(Game, old_games['Forgotten'].id) is not None

    assert client.request('DELETE', f'/api/library-care/cleanup/{rule_id}', as_user='admin').status_code == 200
    assert client.request('GET', '/api/library-care/leaving', as_user='sam').json()['games'] == []


def test_a_child_can_keep_a_game_for_half_a_year(db_session, world, library, old_games):
    client, users = world
    db_session.add(UserLibraryAccess(user_id=users['kid'].id, library_uuid=library.uuid))
    db_session.commit()
    client.request('POST', '/api/library-care/cleanup', as_user='admin', json=RULE)
    rule = db_session.execute(select(CleanupRule)).scalars().one()
    assert cleanup.check_rule(rule, NOW) == 1
    path = f"/api/library-care/keep/{old_games['Forgotten'].uuid}"
    data = client.request('PUT', path, as_user='kid').json()
    assert data['games'] == [] and [row['name'] for row in data['kept']] == ['Forgotten']
    assert cleanup.check_rule(rule, NOW + timedelta(days=2)) == 0
    assert cleanup.check_rule(rule, NOW + timedelta(days=190)) == 1
    db_session.query(LeavingGame).delete()
    assert client.request('DELETE', path, as_user='kid').json()['kept'] == []
    assert cleanup.check_rule(rule, NOW + timedelta(days=2)) == 1


def test_a_listed_game_somebody_plays_is_taken_off(db_session, world, old_games):
    client, users = world
    client.request('POST', '/api/library-care/cleanup', as_user='admin', json=RULE)
    rule = db_session.execute(select(CleanupRule)).scalars().one()
    cleanup.check_rule(rule, NOW)
    row = db_session.execute(select(UserGameProgress).filter_by(
        user_id=users['sam'].id, game_uuid=old_games['Forgotten'].uuid)).scalars().one()
    row.last_played_at = NOW.replace(tzinfo=None)
    cleanup.check_rule(rule, NOW)
    assert db_session.execute(select(LeavingGame)).scalars().all() == []


@pytest.mark.parametrize('wrong', [
    {'name': ''}, {'unplayed_months': 0}, {'grace_days': 1}, {'min_size_gb': 'big'}, {'tree': {'field': 'nope'}}])
def test_cleanup_rules_are_checked(world, wrong):
    client, _users = world
    answer = client.request('POST', '/api/library-care/cleanup', as_user='admin', json={**RULE, **wrong})
    assert answer.status_code == 400


# -- when this, then that -----------------------------------------------------

def _shelf(db_session, name='Party'):
    row = GameCollection(name=name, is_public=True)
    db_session.add(row)
    db_session.commit()
    return row


def _on_shelf(db_session, shelf):
    return [name for (name,) in db_session.execute(
        select(Game.name).join(GameCollectionItem, GameCollectionItem.game_uuid == Game.uuid)
        .where(GameCollectionItem.collection_id == shelf.id).order_by(GameCollectionItem.position))]


def test_new_games_go_into_a_collection_once(db_session, world, library):
    client, _users = world
    shelf = _shelf(db_session)
    _game(db_session, library, 'Mario before', age_days=2)
    body = {'name': 'Mario shelf', 'trigger': 'added', 'action': 'collect', 'collection_id': shelf.id,
            'tree': {'field': 'name', 'value': 'mario'}}
    assert client.request('POST', '/api/library-care/automation', as_user='sam', json=body).status_code == 403
    assert client.request('POST', '/api/library-care/automation', as_user='admin', json=body).status_code == 201
    rule = db_session.execute(select(AutomationRule)).scalars().one()
    _game(db_session, library, 'Super Mario')
    _game(db_session, library, 'Tetris')
    db_session.execute(Game.__table__.update().where(Game.name.in_(['Super Mario', 'Tetris'])).values(
        date_created=(rule.since + timedelta(seconds=1)).astimezone(timezone.utc).replace(tzinfo=None)))
    db_session.commit()
    assert automation.run_rule(rule, rule.since + timedelta(minutes=1)) == 0  # still receiving its details
    later = rule.since + timedelta(minutes=10)
    assert automation.run_rule(rule, later) == 1
    assert automation.run_rule(rule, later) == 0
    assert _on_shelf(db_session, shelf) == ['Super Mario']
    overview = client.request('GET', '/api/library-care/automation', as_user='admin').json()
    assert overview['rules'][0]['done'] == 1 and {'id': shelf.id, 'name': 'Party'} in overview['collections']


def test_finishing_a_game_tells_the_admins(db_session, world, library):
    client, users = world
    client.request('POST', '/api/library-care/automation', as_user='admin', json={
        'name': 'Cheer', 'trigger': 'finished', 'action': 'tell_admins'})
    game = _game(db_session, library, 'Metroid', age_days=100)
    db_session.execute(insert(user_game_status).values(user_id=users['sam'].id, game_uuid=game.uuid, status='beaten'))
    db_session.commit()
    automation.run_due()
    assert _titles(db_session, users['admin']) == ['Finished: Metroid'] and _titles(db_session, users['sam']) == []


def test_a_rule_whose_collection_is_gone_says_so(db_session, world, library):
    client, _users = world
    shelf = _shelf(db_session)
    client.request('POST', '/api/library-care/automation', as_user='admin', json={
        'name': 'Shelf', 'trigger': 'added', 'action': 'collect', 'collection_id': shelf.id})
    rule = db_session.execute(select(AutomationRule)).scalars().one()
    _game(db_session, library, 'Later', age_days=-0.01)
    db_session.delete(shelf)
    db_session.commit()
    automation.run_due(NOW + timedelta(hours=1))
    assert client.request('GET', '/api/library-care/automation', as_user='admin').json()['rules'][0]['problem'] == (
        'Its collection is gone')
    assert client.request('DELETE', f'/api/library-care/automation/{rule.id}', as_user='admin').status_code == 200
