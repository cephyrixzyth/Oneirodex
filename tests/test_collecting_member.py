"""The shelf, spare keys, series, console download lists and the LAN cache."""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

from oneirodex.models import (
    DownloadCacheItem, Game, GameSeries, GameSeriesLookup, HardwareReceipt, Library, SpareKey, User, UserLibraryAccess,
    UserOwnedTitle,
)
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import download_cache, game_series
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

PNG = b'\x89PNG\r\n\x1a\n' + b'\0' * 32


def _user(db_session, role='user'):
    uid = str(uuid4())
    row = User(name=f'cm_{uid[:8]}', email=f'cm_{uid[:8]}@example.com', role=role, user_id=uid, state=True)
    row.set_password('collecting-member-test-password')
    db_session.add(row)
    db_session.flush()
    return row


def _library(db_session, platform):
    row = Library(name=f'CM_{uuid4().hex[:6]}', platform=platform)
    db_session.add(row)
    db_session.flush()
    return row


def _game(db_session, library, name, **fields):
    row = Game(uuid=str(uuid4()), name=name, library_uuid=library.uuid, **fields)
    db_session.add(row)
    db_session.flush()
    return row


@pytest.fixture
def world(db_session):
    users = {'owner': _user(db_session), 'other': _user(db_session), 'keeper': _user(db_session, 'librarian'),
             'admin': _user(db_session, 'admin'), 'kid': _user(db_session, 'child')}
    db_session.commit()
    return JsonRoutesClient(build_harvest_member_routes, users), users


# -- the shelf ----------------------------------------------------------------

def test_reports_find_duplicates_missing_parts_and_what_it_is_worth(world, db_session):
    client, _users = world
    snes, md = (_library(db_session, platform) for platform in (LibraryPlatform.SNES, LibraryPlatform.SEGA_MD))
    zelda = _game(db_session, snes, 'Zelda')
    twin = _game(db_session, _library(db_session, LibraryPlatform.SNES), 'Zelda')
    elsewhere = _game(db_session, md, 'Zelda')
    db_session.commit()

    def add(game, **fields):
        made = client.request('POST', f'/api/games/{game.uuid}/copies', as_user='owner', json=fields)
        assert made.status_code == 201, made.text

    add(zelda, completeness='cib', price_paid='40', value_now='120.50', currency='usd')
    add(twin, completeness='loose', price_paid='10', currency='usd')
    add(elsewhere, completeness='cib')
    add(elsewhere, kind='digital', price_paid='5')
    made = client.request('POST', '/api/me/hardware', as_user='owner',
                          json={'name': '=Super Famicom', 'serial': 'S123', 'value_now': '80', 'currency': 'EUR'})
    assert made.status_code == 201

    shelf = client.request('GET', '/api/me/shelf', as_user='owner').json()
    assert [copy['game_uuid'] for copy in shelf['duplicates']] == [zelda.uuid, twin.uuid]
    assert [(copy['game_uuid'], copy['missing']) for copy in shelf['missing']] == [(twin.uuid, 'Box and manual')]
    insurance = shelf['insurance']
    assert insurance['totals'] == [{'currency': 'EUR', 'amount': '80.00'}, {'currency': 'USD', 'amount': '130.50'}]
    assert (len(insurance['rows']), insurance['unvalued']) == (4, 1)

    table = client.request('GET', '/api/me/shelf/insurance.csv', as_user='owner')
    assert table.headers['content-type'].startswith('text/csv')
    assert "hardware,'=Super Famicom" in table.text and 'S123' in table.text
    assert client.request('GET', '/api/me/shelf/other.csv', as_user='owner').status_code == 404
    assert client.request('GET', '/api/me/shelf', as_user='other').json()['copies'] == []


def test_hardware_keeps_receipts_for_its_owner_only(world, db_session):
    client, _users = world
    bad = client.request('POST', '/api/me/hardware', as_user='owner', json={'name': ' '})
    assert bad.status_code == 400
    row = client.request('POST', '/api/me/hardware', as_user='owner', json={'name': 'Dreamcast'}).json()['hardware']
    one = f'/api/me/hardware/{row["id"]}'
    changed = client.request('PUT', one, as_user='owner', json={'location': 'Attic'}).json()['hardware']
    assert (changed['name'], changed['location'], changed['kind']) == ('Dreamcast', 'Attic', 'console')

    page = client.request('POST', f'{one}/receipts?name=x.png', as_user='owner', content=b'<script>1</script>')
    assert page.status_code == 400
    made = client.request('POST', f'{one}/receipts?name=C:\\bills\\caf%C3%A9.html', as_user='owner', content=PNG)
    receipt = made.json()['receipt']
    assert (receipt['file_name'], receipt['media_type']) == ('caf\u00e9.html', 'image/png')
    opened = client.request('GET', f'{one}/receipts/{receipt["id"]}', as_user='owner')
    assert opened.content == PNG and opened.headers['content-type'] == 'image/png'
    assert opened.headers['x-content-type-options'] == 'nosniff'
    for method, path in (('GET', f'{one}/receipts/{receipt["id"]}'), ('DELETE', one)):
        assert client.request(method, path, as_user='other').status_code == 404
    assert client.request('DELETE', one, as_user='owner').json()['removed']
    assert db_session.query(HardwareReceipt).filter_by(id=receipt['id']).count() == 0


# -- spare keys ---------------------------------------------------------------

def test_a_spare_key_stays_hidden_until_one_person_takes_it(world, db_session):
    client, users = world
    body = {'title': 'Portal', 'store': 'Steam', 'key': 'QWERT-BBBBB-CCCCC'}
    made = client.request('POST', '/api/keys', as_user='owner', json=body)
    assert made.status_code == 201 and 'QWERT' not in made.text
    key = made.json()['key']
    assert 'QWERT' not in db_session.get(SpareKey, key['id']).secret
    assert client.request('POST', '/api/keys', as_user='other', json=body).status_code == 400
    assert client.request('GET', '/api/keys', as_user='kid').status_code == 403

    listed = client.request('GET', '/api/keys', as_user='other')
    assert 'QWERT' not in listed.text
    one = f'/api/keys/{key["id"]}'
    assert client.request('POST', f'{one}/show', as_user='other').status_code == 400
    taken = client.request('POST', f'{one}/take', as_user='other').json()['key']
    assert taken['key'] == 'QWERT-BBBBB-CCCCC' and taken['taken_by'] == users['other'].name
    assert client.request('POST', f'{one}/take', as_user='keeper').status_code == 400
    assert client.request('POST', f'{one}/show', as_user='other').json()['secret'] == 'QWERT-BBBBB-CCCCC'
    assert client.request('POST', f'{one}/return', as_user='owner').status_code == 400
    assert not client.request('POST', f'{one}/return', as_user='other').json()['key']['taken']
    assert client.request('DELETE', one, as_user='keeper').status_code == 400
    assert client.request('DELETE', one, as_user='admin').json()['removed']


# -- series -------------------------------------------------------------------

def _stamp(year):
    return int(datetime(year, 1, 1, tzinfo=timezone.utc).timestamp())


@pytest.fixture
def series_world(world, db_session, monkeypatch):
    _client, users = world
    first = 1_400_000_000 + int(uuid4().hex[:6], 16)
    ids = {name: first + n for n, name in enumerate(('one', 'two', 'three', 'loner'))}
    lib = _library(db_session, LibraryPlatform.PCWIN)
    # Games other tests left behind must not be part of this lookup.
    monkeypatch.setattr(game_series, '_waiting', lambda real=game_series._waiting: real().where(Game.igdb_id >= first))
    games = {name: _game(db_session, lib, f'Quest {name}', igdb_id=ids[name]) for name in ('one', 'loner')}
    db_session.add(UserLibraryAccess(user_id=users['kid'].id, library_uuid=lib.uuid))
    db_session.commit()
    asked = []

    def ask(query):
        asked.append(query)
        if 'collections.name' in query:
            return [{'id': ids['one'], 'collections': [
                {'id': first, 'name': 'Quest', 'games': [ids['one'], ids['two'], ids['three']]}]},
                {'id': ids['loner']}]
        return [{'id': ids['three'], 'name': 'Quest III', 'first_release_date': _stamp(2090)},
                {'id': ids['two'], 'name': 'Quest II', 'first_release_date': _stamp(1992), 'cover': {'image_id': 'co1'}},
                {'id': ids['one'], 'name': 'Quest', 'first_release_date': _stamp(1990)}]

    monkeypatch.setattr(game_series, '_ask', ask)
    return games, ids, asked


def test_a_series_shows_what_is_here_missing_and_still_to_come(world, series_world, db_session):
    client, _users = world
    games, ids, asked = series_world
    assert client.request('POST', '/api/series/find', as_user='owner').status_code == 403
    found = client.request('POST', '/api/series/find', as_user='keeper').json()
    assert (found['looked_up'], found['waiting']) == (2, 0)

    mine = [row for row in client.request('GET', '/api/series', as_user='owner').json()['series']
            if row['name'] == 'Quest'][-1]
    assert (mine['have'], mine['missing']) == (1, 1) and mine['cover_url']
    page = client.request('GET', f'/api/series/{mine["id"]}', as_user='owner').json()['series']
    assert [(game['name'], game['state']) for game in page['games']] == [
        ('Quest one', 'have'), ('Quest II', 'missing'), ('Quest III', 'upcoming')]
    assert page['games'][0]['uuid'] == games['one'].uuid
    assert page['games'][1]['cover_url'].endswith('/co1.jpg')
    kids = client.request('GET', f'/api/series/{mine["id"]}', as_user='kid').json()['series']
    assert [game['name'] for game in kids['games']] == ['Quest one'] and kids['missing'] == 0

    extra = client.request('GET', f'/api/games/{games["one"].uuid}/collecting', as_user='owner').json()
    assert [row['id'] for row in extra['series']] == [mine['id']] and extra['lan_cache'] is None

    # Matched to something else later, the game is asked about again.
    games['loner'].igdb_id = ids['two']
    db_session.commit()
    assert game_series.waiting() == 1
    assert db_session.get(GameSeriesLookup, games['one'].uuid) is not None


def test_old_series_are_refreshed_once_every_game_was_asked_about(world, series_world, db_session, monkeypatch):
    client, _users = world
    _games, ids, asked = series_world
    client.request('POST', '/api/series/find', as_user='keeper')
    key = f"c{ids['one']}"
    db_session.query(GameSeries).filter_by(igdb_key=key).update(
        {'fetched_at': datetime.now(timezone.utc) - timedelta(days=40)})
    db_session.commit()
    asked.clear()
    assert client.request('POST', '/api/series/find', as_user='keeper').json()['looked_up'] == 0
    assert asked[0].startswith(f"fields id; where collections = ({ids['one']})")
    db_session.expire_all()
    row = db_session.query(GameSeries).filter_by(igdb_key=key).one()
    assert len(row.entries) == 3 and row.fetched_at > datetime.now(timezone.utc) - timedelta(minutes=5)


def test_igdb_not_answering_is_said_and_marks_nothing(world, series_world, monkeypatch):
    client, _users = world

    def fail(query):
        raise game_series.SeriesError('IGDB did not answer.')

    monkeypatch.setattr(game_series, '_ask', fail)
    assert client.request('POST', '/api/series/find', as_user='keeper').status_code == 400
    assert game_series.waiting() == 2


# -- console download lists ---------------------------------------------------

def _package(path, content='UP0001-NPUB30000_00-0123456789ABCDEF'):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b'\x7fPKG' + b'\0' * 44 + content.encode().ljust(48, b'\0') + bytes(range(256)) * 20)
    return path


@pytest.fixture
def consoles(world, db_session, tmp_path):
    client, _users = world
    client.flask_app.config['DATA_FOLDER_GAMES'] = str(tmp_path)
    switch = _library(db_session, LibraryPlatform.SWITCH)
    folder = tmp_path / 'switch' / 'Hollow [0100A]'
    folder.mkdir(parents=True)
    (folder / 'Hollow #1 [0100A][v0].nsp').write_bytes(b'base')
    (folder / 'updates').mkdir()
    (folder / 'updates' / 'Hollow [v1].nsz').write_bytes(b'patch')
    (folder / 'notes.txt').write_text('no')
    ps3 = _library(db_session, LibraryPlatform.PS3)
    psp = _library(db_session, LibraryPlatform.PSP)
    games = {'switch': _game(db_session, switch, 'Hollow', full_disk_path=str(folder)),
             'psp': _game(db_session, psp, 'Patapon', full_disk_path=str(_package(tmp_path / 'psp' / 'pata.pkg'))),
             'ps3': _game(db_session, ps3, 'Braid, HD', full_disk_path=str(_package(tmp_path / 'ps3' / 'braid.pkg')))}
    db_session.commit()
    made = client.request('POST', '/api/me/consoles', as_user='owner', json={'name': 'Living room'})
    assert made.status_code == 201
    return client, games, made.json()['path']


def test_a_switch_reads_its_list_and_fetches_a_file(consoles):
    client, games, path = consoles
    listing = client.request('GET', f'{path}switch.json').json()
    mine = [row for row in listing['files'] if games['switch'].uuid in row['url']]
    assert [row['size'] for row in mine] == [4, 5]
    assert mine[0]['url'].endswith('/Hollow%20%231%20%5B0100A%5D%5Bv0%5D.nsp')
    address = mine[1]['url'].split('://', 1)[1].partition('/')[2]
    whole = client.request('GET', f'/{address}')
    assert whole.status_code == 200 and whole.content == b'patch'
    part = client.request('GET', f'/{address}', headers={'Range': 'bytes=1-3'})
    assert (part.status_code, part.content, part.headers['content-range']) == (206, b'atc', 'bytes 1-3/5')
    tail = client.request('GET', f'/{address}', headers={'Range': 'bytes=-2', 'If-Range': part.headers['etag']})
    assert tail.content == b'ch'
    assert client.request('GET', f'/{address}', headers={'Range': 'bytes=9-'}).status_code == 416
    head = client.request('HEAD', f'/{address}')
    assert head.headers['content-length'] == '5' and head.content == b''


def test_playstation_lists_carry_the_package_id(consoles):
    client, games, path = consoles
    [row] = [line for line in client.request('GET', f'{path}ps3.csv').text.splitlines()
             if games['ps3'].uuid in line]
    fields = row.split(',')
    assert fields[:3] == ['UP0001-NPUB30000_00-0123456789ABCDEF', '1', 'Braid HD'] and len(fields) == 8
    # A PSP reads the PS3 layout; a Vita that also lists PSP games wants tabs.
    for file_name, comma, columns in (('psp.csv', ',', 8), ('psp.tsv', '\t', 11)):
        [row] = [line for line in client.request('GET', f'{path}{file_name}').text.splitlines()
                 if games['psp'].uuid in line]
        assert len(row.split(comma)) == columns and 'Patapon' in row
    assert client.request('GET', f'{path}psvita.tsv').text.startswith('Title ID\tRegion\tName\t')
    assert client.request('GET', f'{path}other.txt').status_code == 404


def test_a_console_address_opens_only_what_its_member_may_have(consoles, world, db_session):
    client, games, path = consoles
    base = f'{path}files/{games["switch"].uuid}'
    for relative in ('notes.txt', '../../../etc/passwd', '%2e%2e/%2e%2e/ps3/braid.pkg'):
        assert client.request('GET', f'{base}/{relative}').status_code == 404
    assert client.request('GET', '/api/console/aaaaaaaaaaaaaaaaaaaa/switch.json').status_code == 404
    # A password made for saves is not one for downloads.
    from oneirodex.utils.retroarch_sync import create_device_password

    _row, saves = create_device_password(world[1]['owner'], 'RetroArch')
    assert client.request('GET', f"/api/console/{saves.replace('-', '')}/switch.json").status_code == 404
    assert client.request('POST', '/api/me/consoles', as_user='kid', json={}).status_code == 403


# -- the LAN download cache -----------------------------------------------------

def _line(depot, size, cache, when='26/Dec/2026:10:00:00 +0000', service='steam'):
    return (f'[{service}] 10.0.0.5 / - - - [{when}] "GET /depot/{depot}/chunk/{uuid4().hex} HTTP/1.1" 200 {size} '
            f'"-" "Valve/Steam HTTP Client 1.0" "{cache}" "cache1.steamcontent.com" "-"\n')


def test_cache_log_formats_and_lines_that_do_not_count():
    parsed = download_cache.parse_line(_line(731, 1048576, 'HIT').strip())
    assert parsed[:4] == ('steam', '731', 1048576, True) and parsed[4].hour == 10
    as_json = ('{"timestamp":"1798279200.123","cache_identifier":"epicgames","status":"206","bytes_sent":5,'
               '"upstream_cache_status":"MISS","path":"/Builds/x"}')
    assert download_cache.parse_line(as_json)[:4] == ('epicgames', '', 5, False)
    for bad in ('', '{', '{"status":"200"}', '[steam] nonsense', _line(1, 9, 'HIT').replace(' 200 ', ' 404 ')):
        assert download_cache.parse_line(bad) is None


def test_the_cache_log_is_read_on_from_where_it_stopped(world, db_session, tmp_path, monkeypatch):
    client, users = world
    monkeypatch.setenv('LANCACHE_LOG_DIR', str(tmp_path))
    app_id = 1_000_000_000 + int(uuid4().hex[:6], 16) * 10
    game = _game(db_session, _library(db_session, LibraryPlatform.PCWIN), 'Cached', steam_app_id=app_id)
    db_session.add(UserOwnedTitle(user_id=users['owner'].id, store='steam', external_app_id=str(app_id), name='Cached'))
    db_session.commit()
    log = tmp_path / 'access.log'
    log.write_text(_line(app_id + 1, 100, 'MISS') + _line(app_id + 2, 50, 'MISS') + _line(app_id + 11, 999, 'MISS')
                   + _line(app_id + 1, 7, 'MISS').rstrip('\n'))
    assert download_cache.read_log() is False
    seen = client.request('GET', f'/api/games/{game.uuid}/collecting', as_user='owner').json()['lan_cache']
    assert seen['bytes'] == 150  # the unfinished line waits, and the depot past the game's own is not its
    with log.open('a') as handle:
        handle.write('\n' + _line(app_id + 1, 100, 'HIT'))
    download_cache.read_log()
    download_cache.read_log()
    row = db_session.get(DownloadCacheItem, ('steam', str(app_id + 1)))
    db_session.refresh(row)
    assert (row.stored_bytes, row.served_bytes) == (107, 100)

    # Rotated: what was written before the rename is read, then the new file.
    with log.open('a') as handle:
        handle.write(_line(app_id + 1, 1, 'MISS'))
    log.rename(tmp_path / 'access.log.1')
    log.write_text(_line(app_id + 1, 2, 'MISS'))
    while download_cache.read_log():
        pass
    db_session.refresh(row)
    assert row.stored_bytes == 110
    owned = client.request('GET', '/api/me/lan-cache', as_user='owner').json()['apps']
    assert owned[str(app_id)]['bytes'] == 160
    summary = client.request('GET', '/api/admin/lan-cache', as_user='admin').json()
    assert summary['set_up'] and any(item['service'] == 'steam' for item in summary['services'])
    assert client.request('GET', '/api/admin/lan-cache', as_user='keeper').status_code == 403
