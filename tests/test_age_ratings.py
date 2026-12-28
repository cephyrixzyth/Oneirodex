"""Age ratings into child access (INSP-17)."""

from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import select

from oneirodex.models import Game, Library, User
from oneirodex.platform import LibraryPlatform
from oneirodex.utils import age_ratings as ar
from oneirodex.utils.library_acl import (
    apply_game_access_filters,
    get_user_age_limit,
    set_user_age_limit,
    set_user_content_filters,
    set_user_library_allowlist,
    user_can_access_game,
)


def test_labels_from_current_and_legacy_igdb_rows():
    rows = [
        {'organization': {'name': 'PEGI'}, 'rating_category': {'rating': 'Twelve'}},
        {'organization': {'name': 'ESRB'}, 'rating_category': {'rating': 'T'}},
        {'organization': {'name': 'CLASS_IND'}, 'rating_category': {'rating': 'CLASS_IND_Fourteen'}},
        {'category': 4, 'rating': 21},
        {'category': 1, 'rating': 6},
        'junk',
    ]
    labels = ar.labels_from_igdb(rows)
    assert labels[:3] == ['PEGI 12', 'ESRB T', 'CLASS_IND 14']
    assert 'USK 16' in labels and 'ESRB RP' in labels
    assert ar.strictest_age(labels) == 16  # USK 16 beats PEGI 12 and ESRB T


@pytest.mark.parametrize('label,age', [
    ('PEGI 3', 3), ('ESRB E10', 10), ('ESRB M', 17), ('CERO Z', 18), ('ACB MA15', 15),
    ('Steam 18+', 18), ('ESRB RP', None), ('Nope 9', None), ('', None),
])
def test_label_ages(label, age):
    assert ar.label_age(label) == age


def test_apply_merges_and_keeps_strictest():
    game = SimpleNamespace(age_ratings=None, age_rating_years=None)
    assert ar.apply_age_ratings(game, ['PEGI 7']) is True
    assert game.age_rating_years == 7
    ar.apply_age_ratings(game, ['Steam 18+'])
    assert game.age_ratings == ['PEGI 7', 'Steam 18+'] and game.age_rating_years == 18
    assert ar.apply_age_ratings(game, []) is False
    empty = SimpleNamespace(age_ratings=None, age_rating_years=None)
    ar.apply_age_ratings(empty, [])
    assert empty.age_ratings == [] and empty.age_rating_years is None


@pytest.mark.parametrize('raw,expected', [(None, None), ('', None), (12, 12), ('7', 7), (0, 0)])
def test_parse_max_age(raw, expected):
    assert ar.parse_max_age(raw) == expected


@pytest.mark.parametrize('raw', [-1, 22, 'twelve', True, 7.5, '012'])
def test_parse_max_age_rejects(raw):
    with pytest.raises(ValueError):
        ar.parse_max_age(raw)


def test_fetch_falls_back_to_legacy_fields(monkeypatch):
    calls = []

    def fake(url, query):
        calls.append(query)
        if 'organization' in query:
            return {'error': 'Invalid Field'}
        return [{'category': 2, 'rating': 5}]

    monkeypatch.setattr('oneirodex.utils.igdb_api.make_igdb_api_request', fake)
    assert ar.labels_from_igdb(ar.fetch_igdb_age_rating_rows(1942)) == ['PEGI 18']
    assert len(calls) == 2
    assert ar.fetch_igdb_age_rating_rows(2000000500) == []
    assert ar.fetch_igdb_age_rating_rows('x') is None


def test_steam_required_age_maps_to_a_label():
    from oneirodex.utils.steam_metadata import apply_steam_metadata_to_game, steam_details_to_metadata

    meta = steam_details_to_metadata({'steam_app_id': 1, 'name': 'X', 'required_age': '17'})
    assert meta['required_age'] == 17
    game = SimpleNamespace(
        summary='s', cover='c', first_release_date=1, developer_id=1, publisher_id=1,
        steam_app_id=1, genres=[], game_modes=[], player_perspectives=[], store_specs=None,
        age_ratings=None, age_rating_years=None,
    )
    report = apply_steam_metadata_to_game(game, {'required_age': 17})
    assert report['age_rating'] is True and game.age_rating_years == 17
    assert steam_details_to_metadata({'steam_app_id': 1, 'required_age': 0})['required_age'] is None


# -- child access --------------------------------------------------------------

@pytest.fixture
def setup(db_session):
    lib = Library(name=f'AgeLib_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(lib)
    db_session.flush()
    games = {
        'kids': Game(uuid=str(uuid4()), name='Kids', library_uuid=lib.uuid, age_rating_years=7,
                     age_ratings=['PEGI 7']),
        'teen': Game(uuid=str(uuid4()), name='Teen', library_uuid=lib.uuid, age_rating_years=13,
                     age_ratings=['ESRB T']),
        'adult': Game(uuid=str(uuid4()), name='Adult', library_uuid=lib.uuid, age_rating_years=18,
                      age_ratings=['PEGI 18']),
        'unrated': Game(uuid=str(uuid4()), name='Unrated', library_uuid=lib.uuid),
    }
    db_session.add_all(games.values())
    uid = str(uuid4())
    child = User(name=f'agekid_{uid[:8]}', email=f'agekid_{uid[:8]}@example.com', role='child',
                 user_id=uid, state=True)
    child.set_password('age-limit-password')
    db_session.add(child)
    db_session.flush()
    set_user_library_allowlist(child.id, [lib.uuid])
    db_session.commit()
    return child, games, lib


def _visible(db_session, user, lib):
    query = apply_game_access_filters(select(Game).where(Game.library_uuid == lib.uuid), user)
    return sorted(game.name for game in db_session.execute(query).scalars())


def test_age_limit_filters_lists_and_single_games(db_session, setup):
    child, games, lib = setup
    assert _visible(db_session, child, lib) == ['Adult', 'Kids', 'Teen', 'Unrated']

    assert set_user_age_limit(child.id, 12, False) == {'max_age': 12, 'hide_unrated': False}
    db_session.commit()
    assert _visible(db_session, child, lib) == ['Kids', 'Unrated']
    assert user_can_access_game(child, games['kids'])
    assert not user_can_access_game(child, games['teen'])
    assert user_can_access_game(child, games['unrated'])

    set_user_age_limit(child.id, 13, True)
    db_session.commit()
    assert _visible(db_session, child, lib) == ['Kids', 'Teen']
    assert not user_can_access_game(child, games['unrated'])

    # Genre/theme edits keep the age limit.
    set_user_content_filters(child.id, ['Horror'], [])
    db_session.commit()
    assert get_user_age_limit(child.id) == {'max_age': 13, 'hide_unrated': True}

    set_user_age_limit(child.id, None, True)
    db_session.commit()
    assert get_user_age_limit(child.id) == {'max_age': None, 'hide_unrated': False}
    assert _visible(db_session, child, lib) == ['Adult', 'Kids', 'Teen', 'Unrated']


def test_adults_ignore_age_rows(db_session, setup):
    _child, games, lib = setup
    uid = str(uuid4())
    adult = User(name=f'ageadult_{uid[:8]}', email=f'ageadult_{uid[:8]}@example.com', role='user',
                 user_id=uid, state=True)
    adult.set_password('age-limit-password')
    db_session.add(adult)
    db_session.flush()
    set_user_age_limit(adult.id, 3, True)
    db_session.commit()
    assert _visible(db_session, adult, lib) == ['Adult', 'Kids', 'Teen', 'Unrated']


def test_backfill_checks_unchecked_igdb_games(db_session, setup, monkeypatch):
    _child, _games, lib = setup
    game = Game(uuid=str(uuid4()), name='Matched', library_uuid=lib.uuid, igdb_id=987654321)
    db_session.add(game)
    db_session.commit()
    monkeypatch.setattr(ar, 'fetch_igdb_age_rating_rows', lambda igdb_id: [
        {'organization': {'name': 'PEGI'}, 'rating_category': {'rating': '16'},
         'rating_content_descriptions': [{'description': 'Strong Violence'}]},
    ] if igdb_id == 987654321 else [])
    result = ar.backfill_age_ratings(200)
    assert result['failed'] == 0 and result['checked'] >= 1
    db_session.refresh(game)
    assert game.age_ratings == ['PEGI 16'] and game.age_rating_years == 16
    assert game.content_topics == ['violence']
    status = ar.age_rating_status()
    assert status['rated'] >= 4
