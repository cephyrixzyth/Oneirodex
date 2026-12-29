"""Collections and play time from a spreadsheet, the library as one, playlists, and a card of a set size."""
import csv
import io
import json
import zipfile
from datetime import datetime
from types import SimpleNamespace
from uuid import uuid4

import pytest

from oneirodex.models import Game, ImportedPlayTime, Library, User, UserGameCopy, UserGameProgress
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.runtime_native.library_exports import LibraryExportData
from oneirodex.utils import handheld_sync, playtime_import, retroarch_playlists, sheets
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


@pytest.fixture
def world(db_session, tmp_path):
    uid = str(uuid4())
    user = User(name=f'sheet_{uid[:8]}', email=f'{uid[:8]}@example.com', role='user', user_id=uid, state=True)
    user.set_password('sheets-password')
    snes, n64, psx = (Library(name=f'SH_{uuid4().hex[:6]}', platform=getattr(LibraryPlatform, name))
                      for name in ('SNES', 'N64', 'PSX'))
    db_session.add_all([user, snes, n64, psx])
    db_session.flush()

    def game(name, library, path='x', **more):
        row = Game(uuid=str(uuid4()), name=name, library_uuid=library.uuid, full_disk_path=str(path), size=2_000_000, **more)
        db_session.add(row)
        return row

    (tmp_path / 'Zq Disc').mkdir()
    for name in ('a.bin', 'b.cue'):
        (tmp_path / 'Zq Disc' / name).write_bytes(b'x' * 10)
    cart = tmp_path / 'Zq Kart.sfc'
    cart.write_bytes(b'x' * 30)
    games = SimpleNamespace(kart=game('Zq Kart', snes, cart, total_rating=90.0), twin=game('Zq Twin', snes),
                            twin64=game('Zq Twin', n64), disc=game('Zq Disc: Second', psx, tmp_path / 'Zq Disc'))
    db_session.commit()
    return SimpleNamespace(user=user, games=games, client=JsonRoutesClient(build_harvest_member_routes, {'user': user}))


def test_a_sheet_with_semicolons_and_other_words_goes_on_the_shelf(world, db_session):
    text = ('\ufeffProduct Name;Console;Include String;Paid;Value;Currency;Purchase Date;Mood\n'
            'ZQ KART;Super Nintendo;CIB;"1.234,50 €";$80.00;eur;25/12/2019;happy\n'
            'Zq Twin;;Loose;;;;;\n'
            'Nobody Has This;Nintendo 64;Good;abc;;;03/04/2020;\n'
            ';SNES;;;;;;\n')
    ask = {'csv': text}
    seen = world.client.request('POST', '/api/me/shelf/import', as_user='user', json=ask).json()
    assert (seen['total'], seen['adding'], seen['in_library'], seen['skipping'], seen['ignored']) == (4, 3, 1, 1, ['mood'])
    assert db_session.query(UserGameCopy).filter_by(user_id=world.user.id).count() == 0
    # A name two systems share, with no system given, is not guessed.
    assert seen['rows'][1]['game_uuid'] is None
    assert seen['rows'][2]['unread'] == ['paid: abc', 'purchase date: 03/04/2020']
    done = world.client.request('POST', '/api/me/shelf/import', as_user='user', json={**ask, 'apply': True})
    assert done.status_code == 200, done.text
    copies = {copy.title: copy for copy in db_session.query(UserGameCopy).filter_by(user_id=world.user.id)}
    kart, other = copies['Zq Kart'], copies['Nobody Has This']
    assert (kart.game_uuid, kart.completeness, str(kart.price_paid), str(kart.value_now), kart.currency,
            kart.acquired_on.isoformat()) == (world.games.kart.uuid, 'cib', '1234.50', '80.00', 'EUR', '2019-12-25')
    assert (other.system, other.condition, other.price_paid, other.acquired_on) == ('Nintendo 64', 'good', None, None)
    # The same sheet again adds nothing.
    again = world.client.request('POST', '/api/me/shelf/import', as_user='user', json={**ask, 'apply': True}).json()
    assert again['adding'] == 0 and again['rows'][0]['why'] == 'Already on your shelf'


def test_our_own_shelf_export_comes_back_in(world):
    client = world.client
    client.request('POST', '/api/me/copies', as_user='user', json={
        'title': '=SUM(A1)', 'system': 'Homemade', 'completeness': 'boxed', 'price_paid': '5'})
    text = client.request('GET', '/api/me/shelf/everything.csv', as_user='user').text
    seen = client.request('POST', '/api/me/shelf/import', as_user='user', json={'csv': text}).json()
    assert seen['rows'][0]['title'] == '=SUM(A1)' and seen['rows'][0]['why'] == 'Already on your shelf'


@pytest.mark.parametrize('text', ['', '   ', 'Colour,Size\nred,2\n', 'Title\n' + 'x\n' * (sheets.MAX_ROWS + 1), 'a\0b', None, 5])
def test_a_file_that_is_no_list_of_games_is_refused(world, text):
    assert world.client.request('POST', '/api/me/shelf/import', as_user='user', json={'csv': text}).status_code == 400


@pytest.mark.parametrize(('text', 'unit', 'seconds'), [
    ('12h 30m', None, 45000), ('1,5 hours', None, 5400), ('2 days, 3 hours', None, 183600), ('12:30', None, 45000),
    ('0:01:30', None, 90), ('90', 'minutes', 5400), ('1.5', 'hours', 5400), ('90', None, None), ('soon', 'hours', None),
    ('999999999', 'hours', None),
])
def test_times_read_themselves(text, unit, seconds):
    assert playtime_import.seconds_of(text, unit) == seconds


def test_hours_from_a_file_count_once_and_come_out_again(world, db_session):
    client, kart = world.client, world.games.kart
    db_session.add(UserGameProgress(user_id=world.user.id, game_uuid=kart.uuid, total_seconds=100, session_count=1,
                                    last_played_at=datetime(2026, 1, 1)))
    db_session.commit()

    def total():
        db_session.expire_all()
        row = db_session.query(UserGameProgress).filter_by(user_id=world.user.id, game_uuid=kart.uuid).one()
        return row.total_seconds, row.last_played_at.year

    text = 'Name,Platform,Playtime,Last Played\nZq Kart,SNES,7200,2026-02-03\nZq Twin,,60,\nElsewhere,,60,\n'
    seen = client.request('POST', '/api/me/playtime/import', as_user='user', json={'csv': text}).json()
    assert seen['needs_unit'] and seen['total'] == 0
    assert client.request('POST', '/api/me/playtime/import', as_user='user', json={'csv': text, 'apply': True}).status_code == 400
    ask = {'csv': text, 'unit': 'seconds', 'apply': True}
    done = client.request('POST', '/api/me/playtime/import', as_user='user', json=ask).json()
    assert (done['total'], done['seconds']) == (1, 7200)
    assert [row['why'] for row in done['skipped']] == ['In the library for more than one system', 'Not in the library']
    assert total() == (7300, 2026)
    client.request('POST', '/api/me/playtime/import', as_user='user', json=ask)
    assert total() == (7300, 2026)
    client.request('POST', '/api/me/playtime/import', as_user='user', json={**ask, 'csv': text.replace('7200', '10800')})
    assert total() == (10900, 2026)
    assert client.request('GET', '/api/me/playtime/import', as_user='user').json()['seconds'] == 10800
    assert client.request('DELETE', '/api/me/playtime/import', as_user='user').json()['removed'] == 1
    assert total() == (100, 2026) and db_session.query(ImportedPlayTime).filter_by(user_id=world.user.id).count() == 0


def test_the_library_as_a_sheet_says_nothing_of_the_disk(world):
    world.user.favorites.append(world.games.kart)
    text = LibraryExportData().sheet(world.user, 'SNES')
    rows = {row['Name']: row for row in csv.DictReader(io.StringIO(text.lstrip('\ufeff')))}
    assert rows['Zq Kart']['Favorite'] == 'Yes' and rows['Zq Kart']['Size (MB)'] == '2.0' and 'Zq Disc: Second' not in rows
    assert '.sfc' not in text


def test_playlists_name_the_files_as_the_other_device_sees_them(world):
    games = [world.games.kart, world.games.disc]
    made = retroarch_playlists.build(games, 'E:\\roms\\')
    assert set(made) == {'Nintendo - Super Nintendo Entertainment System', 'Sony - PlayStation'}
    disc = json.loads(made['Sony - PlayStation'])['items'][0]
    assert disc['path'] == 'E:\\roms\\psx\\Zq Disc\\b.cue' and disc['db_name'] == 'Sony - PlayStation.lpl'
    kart = json.loads(retroarch_playlists.build(games, None)['Nintendo - Super Nintendo Entertainment System'])
    assert kart['items'][0]['path'] == '/storage/roms/snes/Zq Kart.sfc'
    with zipfile.ZipFile(io.BytesIO(LibraryExportData().retroarch(world.user, 'PSX', '/card'))) as archive:
        assert 'Sony - PlayStation.lpl' in archive.namelist()
    with pytest.raises(ValueError):
        retroarch_playlists.build(games, 'a\nb')


def test_a_mix_that_fits_the_card(world):
    world.user.favorites.append(world.games.disc)
    names = [game.name for game in handheld_sync._games_for_source(world.user, 'mix')]
    assert names[0] == 'Zq Disc: Second' and 'Zq Kart' in names
    paths = lambda gb: [row[1] for row in handheld_sync.build_manifest(
        world.user, cfw='knulli', source='mix', fit_gb=gb) if row[0] == 'rom']
    assert {world.games.disc.uuid, world.games.kart.uuid} <= set(paths(1))
    # 25 bytes hold the 20-byte disc and not the 30-byte cartridge.
    assert world.games.disc.uuid in paths(25 / 1000 ** 3) and world.games.kart.uuid not in paths(25 / 1000 ** 3)
    ask = '/api/handheld/manifest?cfw=knulli&source=mix&fit='
    assert world.client.request('GET', ask + '64', as_user='user').status_code == 200
    assert world.client.request('GET', ask + 'lots', as_user='user').status_code == 400
    assert world.client.request('GET', ask, as_user='user').status_code == 200
