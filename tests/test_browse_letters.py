"""The page each letter starts on, for the A to Z strip."""

from uuid import uuid4

import pytest
from werkzeug.datastructures import MultiDict

from oneirodex.models import Game, Library, User
from oneirodex.platform import LibraryPlatform
from oneirodex.utils.browse_payload import build_browse_payload
from oneirodex.utils.browse_query import run_browse_query

NAMES = ['9 Lives', 'Alpha', 'Aztec', 'Élan', 'Echo', 'Metro', 'metro two', 'Zed']


@pytest.fixture
def shelf(db_session):
    uid = str(uuid4())
    user = User(name=f'az_{uid[:8]}', email=f'az_{uid[:8]}@example.com', role='admin', user_id=uid, state=True)
    user.set_password('letters-test-password')
    library = Library(name=f'AZ_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add_all([user, library])
    db_session.flush()
    db_session.add_all([Game(uuid=str(uuid4()), name=name, library_uuid=library.uuid) for name in NAMES])
    db_session.commit()

    def ask(**args):
        return build_browse_payload(run_browse_query(
            MultiDict({'library_uuid': library.uuid, 'per_page': '2', 'sort_by': 'name', **args}), user))

    return ask


@pytest.mark.parametrize('order', ['asc', 'desc'])
def test_every_letter_points_at_the_page_that_shows_it(shelf, order):
    letters = shelf(sort_order=order, with_letters='1')['letters']
    assert {row['letter'] for row in letters} == {'#', 'A', 'E', 'M', 'Z'}
    assert [row['page'] for row in letters] == sorted(row['page'] for row in letters)
    for row in letters:
        initials = {game['name'][0].upper().replace('É', 'E').replace('9', '#')
                    for game in shelf(sort_order=order, page=str(row['page']))['games']}
        assert row['letter'] in initials


def test_letters_only_come_when_asked_and_sorted_by_name(shelf):
    assert 'letters' not in shelf(sort_order='asc')
    assert 'letters' not in shelf(sort_by='rating', with_letters='1')
