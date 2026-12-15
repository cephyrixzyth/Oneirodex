"""Open-in-launcher links on game details (INSP-30)."""

from uuid import uuid4

import pytest

from oneirodex.models import Game, Library, User, UserOwnedTitle
from oneirodex.platform import LibraryPlatform
from oneirodex.utils.launcher_links import LAUNCHER_SCHEMES, launcher_links, links_for


def _member(db_session, prefix):
    uid = str(uuid4())
    row = User(name=f'{prefix}_{uid[:8]}', email=f'{prefix}_{uid[:8]}@example.com',
               role='user', user_id=uid, state=True)
    row.set_password('launcher-links-test-password')
    db_session.add(row)
    db_session.flush()
    return row


@pytest.fixture
def lib(db_session):
    library = Library(name=f'LaunchLib_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(library)
    db_session.commit()
    return library


def test_links_for_each_store():
    assert links_for('steam', '620') == [
        {'store': 'steam', 'label': 'Launch in Steam', 'url': 'steam://run/620', 'kind': 'launch'}]
    gog = links_for('gog', '1207658924')
    assert [row['url'] for row in gog] == [
        'goggalaxy://openGameView/1207658924',
        'heroic://launch?appName=1207658924&runner=gog',
    ]
    assert links_for('epic', 'abc123')[0]['url'] == 'com.epicgames.launcher://store/library'
    assert all('heroic' not in row['url'] for row in links_for('epic', 'abc123'))
    assert links_for('amazon', 'amzn1.adg.product.x-1')[0]['url'] == 'amazon-games://play/amzn1.adg.product.x-1'


def test_unusable_ids_give_no_links():
    assert links_for('steam', 'not-a-number') == []
    assert links_for('gog', '12/../x') == []
    assert links_for('amazon', 'a b') == []
    assert links_for('psn', 'CUSA0001') == []
    assert links_for('steam', None) == []


def test_every_link_uses_an_allowed_scheme():
    for store, ident in (('steam', '1'), ('gog', '2'), ('epic', 'e'), ('amazon', 'a')):
        for row in links_for(store, ident):
            assert row['url'].split(':', 1)[0] in LAUNCHER_SCHEMES


def test_links_come_from_the_members_own_records(db_session, lib):
    user = _member(db_session, 'launch')
    other = _member(db_session, 'other')
    game = Game(uuid=str(uuid4()), name='Launchable', library_uuid=lib.uuid, steam_app_id=440)
    db_session.add(game)
    db_session.flush()
    db_session.add_all([
        UserOwnedTitle(user_id=user.id, store='gog', external_app_id='1207658924', matched_game_uuid=game.uuid),
        UserOwnedTitle(user_id=user.id, store='steam', external_app_id='440', matched_game_uuid=game.uuid),
        UserOwnedTitle(user_id=other.id, store='amazon', external_app_id='amzn1-other', matched_game_uuid=game.uuid),
    ])
    db_session.commit()

    urls = [row['url'] for row in launcher_links(user.id, game)]
    assert urls[0] == 'steam://run/440'
    assert urls.count('steam://run/440') == 1
    assert 'goggalaxy://openGameView/1207658924' in urls
    assert not any('amzn1-other' in url for url in urls)
    assert [row['url'] for row in launcher_links(None, game)] == ['steam://run/440']
