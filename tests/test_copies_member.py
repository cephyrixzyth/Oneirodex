"""Copies outside the library, their photos, value over time, barcodes, swaps and printed codes."""

from datetime import date
from io import BytesIO
from uuid import uuid4

import pytest
from PIL import Image
from sqlalchemy import select

from oneirodex.models import (
    CopyValue, Game, KnownBarcode, Library, User, UserGameCopy, UserLibraryAccess, UserNotification,
)
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import barcodes
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

MARIO = '045496590420'


@pytest.fixture
def world(db_session):
    users = {}
    for name, role in (('sam', 'user'), ('jo', 'user'), ('kid', 'child')):
        uid = str(uuid4())
        row = User(name=f'{name}_{uid[:8]}', email=f'{uid[:8]}@example.com', role=role, user_id=uid, state=True)
        row.set_password('copies-member-test-password')
        db_session.add(row)
        users[name] = row
    db_session.commit()
    return JsonRoutesClient(build_harvest_member_routes, users), users


@pytest.fixture
def game(db_session):
    library = Library(name=f'CP_{uuid4().hex[:6]}', platform=LibraryPlatform.SWITCH)
    db_session.add(library)
    db_session.flush()
    row = Game(uuid=str(uuid4()), name='Odyssey', library_uuid=library.uuid)
    db_session.add(row)
    db_session.commit()
    return row


def _add(client, who='sam', **fields):
    response = client.request('POST', '/api/me/copies', as_user=who, json=fields)
    assert response.status_code == 201, response.text
    return response.json()['copy']


def _photo(size=(3000, 2000)):
    out = BytesIO()
    exif = Image.Exif()
    exif[0x010F] = 'Secret Camera'
    Image.new('RGB', size, (10, 120, 40)).save(out, 'JPEG', exif=exif)
    return out.getvalue()


def test_a_game_can_be_on_the_shelf_only(world, db_session, game):
    client, _users = world
    copy = _add(client, title='Boxed Oddity', system='Vectrex', condition='good', grade_box='poor',
                graded_by='WATA', grade='9.4', cert_number='12-34', value_now='40', currency='eur',
                own_fields=[{'name': 'Shop', 'value': 'Flea market'}, {'name': '', 'value': 'dropped'}])
    assert copy['game_uuid'] is None and copy['own_fields'] == [{'name': 'Shop', 'value': 'Flea market'}]
    shelf = client.request('GET', '/api/me/shelf', as_user='sam').json()
    assert [(row['game_name'], row['system']) for row in shelf['copies']] == [('Boxed Oddity', 'Vectrex')]
    assert shelf['insurance']['totals'] == [{'currency': 'EUR', 'amount': '40.00'}]
    assert 'Shop: Flea market' in client.request('GET', '/api/me/shelf/everything.csv', as_user='sam').text

    # It joins the library game later, which then says what it is.
    url = f'/api/me/copies/{copy["id"]}'
    moved = client.request('PUT', url, as_user='sam', json={'game_uuid': game.uuid, 'title': 'Nonsense'}).json()['copy']
    assert moved['game_uuid'] == game.uuid and moved['title'] == 'Odyssey' and moved['grade'] == '9.4'
    assert client.request('PUT', url, as_user='jo', json={'grade': '1'}).status_code == 404
    assert client.request('DELETE', url, as_user='jo').status_code == 404
    assert client.request('DELETE', url, as_user='sam').status_code == 200


@pytest.mark.parametrize('fields', [
    {}, {'title': ' '}, {'title': 'X', 'grade_game': 'shiny'}, {'title': 'X', 'barcode': '123'},
    {'title': 'X', 'barcode': '045496590421'}, {'title': 'X', 'own_fields': 'text'},
    {'title': 'X', 'own_fields': [{'name': 'a', 'value': 'b'}] * 21},
])
def test_a_copy_that_makes_no_sense_is_refused(world, fields):
    assert world[0].request('POST', '/api/me/copies', as_user='sam', json=fields).status_code == 400


def test_a_copy_stays_when_its_game_leaves_the_library(world, db_session, game):
    client, _users = world
    copy = client.request('POST', f'/api/games/{game.uuid}/copies', as_user='sam', json={'price_paid': '5'}).json()
    db_session.delete(game)
    db_session.commit()
    db_session.expire_all()
    kept = client.request('GET', '/api/me/shelf', as_user='sam').json()['copies']
    assert [(row['id'], row['game_name'], row['price_paid']) for row in kept] == [
        (copy['copy']['id'], 'Odyssey', '5.00')]


def test_what_it_was_worth_is_kept_per_day(world, db_session):
    client, _users = world
    copy = _add(client, title='Line', value_now='10', currency='USD')
    other = _add(client, title='Second', value_now='7', currency='USD')
    for point in db_session.execute(select(CopyValue).where(CopyValue.copy_id.in_([copy['id'], other['id']]))).scalars():
        point.noted_on = date(2026, 1, 1) if point.copy_id == copy['id'] else date(2026, 2, 1)
    db_session.commit()
    url = f'/api/me/copies/{copy["id"]}'
    client.request('PUT', url, as_user='sam', json={'value_now': '15'})
    values = client.request('PUT', url, as_user='sam', json={'value_now': '20'}).json()['copy']['values']
    assert [value['value'] for value in values] == ['10.00', '20.00']
    line = client.request('GET', '/api/me/shelf', as_user='sam').json()['worth_over_time']
    assert [point['value'] for point in line[0]['points']] == ['10.00', '17.00', '27.00'] and line[0]['currency'] == 'USD'
    # A note does not add a point, and taking today's value back does take its point.
    assert len(client.request('PUT', url, as_user='sam', json={'notes': 'x'}).json()['copy']['values']) == 2
    assert len(client.request('PUT', url, as_user='sam', json={'value_now': None}).json()['copy']['values']) == 1


def test_photos_are_made_small_and_lose_their_details(world):
    client, _users = world
    copy = _add(client, title='Pictured')
    base = f'/api/me/copies/{copy["id"]}/photos'
    made = client.request('POST', base, as_user='sam', content=_photo())
    assert made.status_code == 201
    url = f'/api/copies/{copy["id"]}/photos/{made.json()["photo"]}'
    response = client.request('GET', url, as_user='sam')
    assert b'Secret Camera' not in response.content
    with Image.open(BytesIO(response.content)) as picture:
        assert picture.format == 'WEBP' and picture.size == (1600, 1067)
    assert client.request('GET', url, as_user='jo').status_code == 404
    assert client.request('POST', base, as_user='jo', content=_photo()).status_code == 404
    assert client.request('POST', base, as_user='sam', content=b'<svg onload=x>').status_code == 400
    # On the swap list others may look, and only the owner may remove.
    client.request('PUT', f'/api/me/copies/{copy["id"]}', as_user='sam', json={'swap': True})
    assert client.request('GET', url, as_user='jo').status_code == 200
    assert client.request('GET', url, as_user='kid').status_code == 404
    assert client.request('DELETE', url, as_user='jo').status_code == 404
    assert client.request('DELETE', url, as_user='sam').status_code == 200


def test_the_swap_list_says_what_it_is_and_nothing_private(world, db_session, game):
    client, users = world
    copy = client.request('POST', f'/api/games/{game.uuid}/copies', as_user='sam', json={
        'swap': True, 'swap_note': 'For a racing game', 'price_paid': '55', 'location': 'Attic', 'notes': 'Gift',
        'condition': 'mint'}).json()['copy']
    _add(client, title='Kept', location='Attic')
    seen = client.request('GET', '/api/swaps', as_user='jo').json()['swaps']
    assert [(row['game_name'], row['owner'], row['mine']) for row in seen] == [('Odyssey', users['sam'].name, False)]
    assert not {'price_paid', 'value_now', 'location', 'notes', 'barcode', 'cert_number', 'lent_to'} & seen[0].keys()
    assert client.request('GET', '/api/swaps', as_user='kid').status_code == 403
    assert client.request('GET', '/api/swaps', as_user='sam').json()['swaps'][0]['mine'] is True

    ask = f'/api/swaps/{copy["id"]}/ask'
    assert client.request('POST', ask, as_user='sam', json={}).status_code == 404
    assert client.request('POST', ask, as_user='jo', json={'message': 'Mine for yours?'}).status_code == 200
    assert client.request('POST', ask, as_user='jo', json={}).status_code == 400
    told = db_session.execute(select(UserNotification).filter_by(user_id=users['sam'].id)).scalars().all()
    assert [row.body for row in told] == ['Mine for yours?'] and 'Odyssey' in told[0].title

    # A game Jo may not open is not on Jo's list either.
    users['jo'].role = 'child'
    db_session.commit()
    assert client.request('GET', '/api/swaps', as_user='jo').status_code == 403


def test_a_code_is_learned_once_for_everyone(world, db_session, game, monkeypatch):
    client, users = world
    monkeypatch.setattr(barcodes, '_ask_outside', lambda code: pytest.fail('asked outside'))
    url = f'/api/barcodes/{MARIO}'
    assert client.request('GET', url, as_user='sam').json()['title'] is None
    _add(client, title='Odyssey (box)', system='Nintendo Switch', barcode=MARIO)
    seen = client.request('GET', url, as_user='jo').json()
    assert (seen['title'], seen['source'], seen['mine'], seen['game']) == ('Odyssey (box)', 'household', 0, None)
    # The library's game is the better answer, and a later loose name does not undo it.
    client.request('POST', f'/api/games/{game.uuid}/copies', as_user='jo', json={'barcode': '0' + MARIO})
    _add(client, title='Wrong', barcode=MARIO)
    seen = client.request('GET', url, as_user='sam').json()
    assert seen['game'] == {'uuid': game.uuid, 'name': 'Odyssey'} and seen['mine'] == 2
    assert seen['system'] == 'Nintendo Switch' and seen['code'] == '0' + MARIO
    # A child who cannot open that library is told nothing.
    assert client.request('GET', url, as_user='kid').json()['title'] is None
    db_session.add(UserLibraryAccess(user_id=users['kid'].id, library_uuid=game.library_uuid))
    db_session.commit()
    assert client.request('GET', url, as_user='kid').json()['title'] == 'Odyssey'
    assert client.request('GET', '/api/barcodes/12345', as_user='sam').status_code == 400


def test_the_public_list_is_asked_only_when_switched_on(world, db_session, monkeypatch):
    client, _users = world
    asked = []
    monkeypatch.setattr(barcodes, '_ask_outside', lambda code: asked.append(code) or
                        'Super Mario Odyssey - Nintendo Switch (Pre-Owned)')
    url = f'/api/barcodes/{MARIO}'
    assert client.request('GET', url, as_user='sam').json()['online'] is False and asked == []
    monkeypatch.setenv('ENABLE_BARCODE_LOOKUP', 'true')
    seen = client.request('GET', url, as_user='sam').json()
    assert (seen['title'], seen['system'], seen['source']) == ('Super Mario Odyssey', 'Nintendo Switch', 'upcitemdb')
    # Somebody has to agree before it is remembered.
    assert db_session.get(KnownBarcode, '0' + MARIO) is None and asked == ['0' + MARIO]


@pytest.mark.parametrize('text, expected', [
    ('Halo 3 (Xbox 360)', ('Halo 3', 'Xbox 360')),
    ('Gran Turismo 4 - Sony PlayStation 2 Video Game', ('Gran Turismo 4', 'Sony PS2')),
    ('Wii', ('Wii', None)), ('Nintendogs', ('Nintendogs', None)), ('', ('', None)),
    ('Mario Kart Wii', ('Mario Kart', 'Nintendo Wii')),
])
def test_shop_titles_are_read(text, expected):
    assert barcodes.read_title(text) == expected


def test_a_printed_code_opens_this_server(world, game):
    client, _users = world
    url = f'/api/games/{game.uuid}/tag.svg'
    response = client.request('GET', url + '?origin=https://games.example.com&do=play', as_user='sam')
    assert response.headers['content-type'].startswith('image/svg+xml') and b'<svg' in response.content
    for origin in ('', 'javascript:alert(1)', 'https://a.example/evil', 'ftp://a.example'):
        assert client.request('GET', f'{url}?origin={origin}', as_user='sam').status_code == 400
    assert client.request('GET', url + '?origin=https://games.example.com', as_user='kid').status_code == 404


def test_reset_leaves_no_copy_behind(world, db_session):
    copy = _add(world[0], title='Gone', value_now='3')
    db_session.delete(db_session.get(UserGameCopy, copy['id']))
    db_session.commit()
    assert db_session.execute(select(CopyValue).filter_by(copy_id=copy['id'])).first() is None
