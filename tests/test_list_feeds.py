"""Private RSS/JSON list feeds (INSP-26)."""

from uuid import uuid4

import pytest
from sqlalchemy import insert, select

from oneirodex.models import (
    Game, GameCollection, GameCollectionItem, GameRequest, Library, ListFeed, User, user_favorites,
)
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


def _member(db_session, prefix, role='user'):
    uid = str(uuid4())
    row = User(name=f'{prefix}_{uid[:8]}', email=f'{prefix}_{uid[:8]}@example.com',
               role=role, user_id=uid, state=True)
    row.set_password('feeds-test-password')
    db_session.add(row)
    db_session.flush()
    return row


@pytest.fixture
def world(db_session):
    lib = Library(name=f'FeedLib_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add(lib)
    db_session.flush()
    owner = _member(db_session, 'owner')
    child = _member(db_session, 'kid', role='child')
    games = [Game(uuid=str(uuid4()), name=name, library_uuid=lib.uuid) for name in ('Alpha & Co', 'Beta')]
    db_session.add_all(games)
    collection = GameCollection(name='Couch co-op', owner_user_id=owner.id, is_public=False)
    db_session.add(collection)
    db_session.flush()
    db_session.add_all([
        GameCollectionItem(collection_id=collection.id, game_uuid=games[0].uuid, position=0),
        GameCollectionItem(collection_id=collection.id, game_uuid=games[1].uuid, position=1),
        GameRequest(user_id=owner.id, title='Wanted Game', status='pending'),
    ])
    db_session.execute(insert(user_favorites).values(user_id=owner.id, game_uuid=games[1].uuid))
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, {'owner': owner, 'kid': child})
    return client, collection, games


def test_feed_lifecycle_and_formats(world, db_session):
    client, collection, _games = world
    made = client.request('POST', '/api/me/feeds', as_user='owner',
                          json={'kind': 'collection', 'collection_uuid': collection.uuid})
    assert made.status_code == 201, made.text
    rss_url = made.json()['rss_url']
    token = rss_url.rsplit('/', 1)[1].removesuffix('.rss')
    stored = db_session.execute(select(ListFeed)).scalars().all()
    assert all(token not in (row.token_hash, row.token_hint * 10) for row in stored)

    rss = client.request('GET', f'/api/feeds/{token}.rss')
    assert rss.status_code == 200
    assert rss.headers['content-type'].startswith('application/rss+xml')
    assert '<title>Alpha &amp; Co</title>' in rss.text and 'Couch co-op' in rss.text
    feed_json = client.request('GET', f'/api/feeds/{token}.json').json()
    assert [item['title'] for item in feed_json['items']] == ['Alpha & Co', 'Beta']

    listed = client.request('GET', '/api/me/feeds', as_user='owner').json()['feeds']
    assert len(listed) == 1 and 'token_hash' not in listed[0]
    assert client.request('DELETE', f'/api/me/feeds/{listed[0]["id"]}', as_user='owner').status_code == 200
    assert client.request('GET', f'/api/feeds/{token}.rss').status_code == 404


def test_wishlist_and_favorites_feeds(world):
    client, _collection, _games = world
    wish = client.request('POST', '/api/me/feeds', as_user='owner', json={'kind': 'wishlist'}).json()
    token = wish['json_url'].rsplit('/', 1)[1].removesuffix('.json')
    assert [item['title'] for item in client.request('GET', f'/api/feeds/{token}.json').json()['items']] == ['Wanted Game']
    fav = client.request('POST', '/api/me/feeds', as_user='owner', json={'kind': 'favorites'}).json()
    token = fav['json_url'].rsplit('/', 1)[1].removesuffix('.json')
    assert [item['title'] for item in client.request('GET', f'/api/feeds/{token}.json').json()['items']] == ['Beta']


def test_refusals(world):
    client, collection, _games = world
    assert client.request('POST', '/api/me/feeds', as_user='kid', json={'kind': 'favorites'}).status_code == 403
    assert client.request('POST', '/api/me/feeds', as_user='owner', json={'kind': 'everything'}).status_code == 400
    other = client.request('POST', '/api/me/feeds', as_user='owner',
                           json={'kind': 'collection', 'collection_uuid': str(uuid4())})
    assert other.status_code == 400
    assert client.request('GET', '/api/feeds/not-a-token.rss').status_code == 404
