"""Walkthroughs, soundtracks, "Will it run?" and the download limit."""

import asyncio
import contextlib
import random
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

from oneirodex.models import Game, GameGuide, GameTrack, Library, PlaySession, User, user_favorites
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import download_pace, game_guides, pc_fit, soundtracks
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


def _user(db_session, role='user'):
    uid = str(uuid4())
    row = User(name=f'mm_{uid[:8]}', email=f'mm_{uid[:8]}@example.com', role=role, user_id=uid, state=True)
    row.set_password('media-member-test-password')
    db_session.add(row)
    db_session.flush()
    return row


@pytest.fixture
def world(db_session, tmp_path, monkeypatch):
    monkeypatch.setattr('oneirodex.utils.library_paths.library_dir', lambda *_: str(tmp_path / 'library'))
    lib = Library(name=f'MM_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(lib)
    db_session.flush()
    users = {'owner': _user(db_session), 'other': _user(db_session), 'keeper': _user(db_session, 'librarian'),
             'admin': _user(db_session, 'admin')}
    games = tmp_path / 'games'
    rows = []
    for name in ('Alpha', 'Beta'):
        (games / name).mkdir(parents=True)
        rows.append(Game(uuid=str(uuid4()), name=name, library_uuid=lib.uuid, full_disk_path=str(games / name)))
    db_session.add_all(rows)
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, users)
    return client, users, rows, games


# -- walkthroughs -------------------------------------------------------------

def test_a_walkthrough_is_kept_read_and_remembered(world, db_session):
    client, _users, (game, other), _games = world
    base = f'/api/games/{game.uuid}/guides'
    text = '\ufeffPart 1: caf\u00e9'.encode()
    assert client.request('POST', f'{base}?name=x.txt', as_user='owner', content=text).status_code == 403
    made = client.request('POST', f'{base}?name=Full_Guide.txt', as_user='keeper', content=text)
    assert made.status_code == 201
    guide = made.json()['guide']
    assert (guide['title'], guide['kind']) == ('Full Guide', 'text')
    one = f'{base}/{guide["id"]}'
    assert client.request('GET', f'{one}/text', as_user='owner').json()['text'] == 'Part 1: caf\u00e9'
    assert client.request('GET', f'{one}/pdf', as_user='owner').status_code == 404
    # A guide is reached through its own game only.
    assert client.request('GET', f'/api/games/{other.uuid}/guides/{guide["id"]}/text',
                          as_user='owner').status_code == 404

    assert client.request('PUT', f'{one}/place', as_user='owner', json={'place': 0.4}).json()['place'] == 0.4
    assert client.request('PUT', f'{one}/place', as_user='owner', json={'place': 7}).json()['place'] == 1.0
    assert client.request('PUT', f'{one}/place', as_user='owner', json={'place': 'nan'}).status_code == 400
    assert client.request('GET', base, as_user='owner').json()['guides'][0]['place'] == 1.0
    assert client.request('GET', base, as_user='other').json()['guides'][0]['place'] is None

    path = game_guides.file_path(db_session.get(GameGuide, guide['id']))
    assert path.is_file()
    assert client.request('PUT', one, as_user='owner', json={'title': 'Mine'}).status_code == 403
    assert client.request('PUT', one, as_user='keeper', json={'title': 'Best'}).json()['guide']['title'] == 'Best'
    assert client.request('DELETE', one, as_user='keeper').json()['removed'] is True
    assert not path.exists()


def test_what_a_walkthrough_is_follows_from_its_bytes(world):
    client, _users, (game, _other), _games = world
    base = f'/api/games/{game.uuid}/guides'

    def send(name, data):
        return client.request('POST', f'{base}?name={name}', as_user='keeper', content=data)

    pdf = send('notes.txt', b'%PDF-1.7 body').json()['guide']
    assert pdf['kind'] == 'pdf'
    shown = client.request('GET', f'{base}/{pdf["id"]}/pdf', as_user='owner')
    assert shown.headers['content-type'] == 'application/pdf'
    assert shown.headers['content-disposition'].startswith('inline')
    # A PDF's place is a page.
    assert client.request('PUT', f'{base}/{pdf["id"]}/place', as_user='owner', json={'place': 12}).json()['place'] == 12
    assert send('faq.md', b'# Hi').json()['guide']['kind'] == 'markdown'
    assert send('page.html', b'<script>').json()['guide']['kind'] == 'text'
    assert send('tool.pdf', b'MZ\0\0').status_code == 400
    assert send('old.txt', b'caf\xe9').status_code == 201
    game_guides.forget_game(game.uuid)
    assert client.request('GET', f'{base}/{pdf["id"]}/pdf', as_user='owner').status_code == 404


# -- soundtracks --------------------------------------------------------------

def _files(folder, *names):
    folder.mkdir(parents=True, exist_ok=True)
    for name in names:
        (folder / name).write_bytes(b'sound')


def test_only_music_folders_are_read(tmp_path):
    _files(tmp_path / 'sound' / 'music', 'step.ogg')
    _files(tmp_path / 'Alpha - Original Soundtrack' / 'CD 2', '1-10 Late.mp3', '1-2 Early.mp3')
    _files(tmp_path / 'Alpha - Original Soundtrack' / 'CD 1', '01. Opening.flac', '01. Opening.mp3', 'cover.jpg')
    _files(tmp_path / 'Bonus' / 'Music', '03_Menu_Theme.ogg', '1999.ogg')
    assert soundtracks.find_tracks(str(tmp_path)) == [
        ('Alpha - Original Soundtrack/CD 1/01. Opening.flac', 'Opening'),
        ('Alpha - Original Soundtrack/CD 2/1-2 Early.mp3', 'Early'),
        ('Alpha - Original Soundtrack/CD 2/1-10 Late.mp3', 'Late'),
        ('Bonus/Music/03_Menu_Theme.ogg', 'Menu Theme'),
        ('Bonus/Music/1999.ogg', '1999'),
    ]


def test_a_soundtrack_plays_from_the_games_folder(world, db_session, monkeypatch):
    client, _users, (game, _other), games = world
    folder = games / 'Alpha' / 'OST'
    _files(folder, '01 One.mp3', '02 Two.mp3')
    monkeypatch.setattr('oneirodex.utils.security.get_allowed_base_directories', lambda _app: [str(games)])
    url = f'/api/games/{game.uuid}/soundtrack'
    one, two = client.request('GET', url, as_user='owner').json()['tracks']
    assert (one['title'], two['title'], one['game']['name']) == ('One', 'Two', 'Alpha')
    audio = f'/api/music/tracks/{one["id"]}/audio'
    part = client.request('GET', audio, as_user='owner', headers={'Range': 'bytes=1-2'})
    assert (part.status_code, part.content, part.headers['content-type']) == (206, b'ou', 'audio/mpeg')
    assert client.request('GET', audio).status_code == 302

    # A track keeps its number when the folder changes around it, so playlists still point at it.
    (folder / '01 One.mp3').unlink()
    _files(folder, '00 Zero.mp3')
    tracks = client.request('GET', url, as_user='owner').json()['tracks']
    assert [track['title'] for track in tracks] == ['Zero', 'Two']
    assert tracks[1]['id'] == two['id']
    assert client.request('GET', audio, as_user='owner').status_code == 404

    # A row can never lead out of the game's folder.
    (games / 'secret.mp3').write_bytes(b'x')
    stray = GameTrack(game_uuid=game.uuid, path='../secret.mp3', title='x', position=9)
    db_session.add(stray)
    db_session.commit()
    assert client.request('GET', f'/api/music/tracks/{stray.id}/audio', as_user='owner').status_code == 404


def test_the_jukebox_has_albums_mixes_and_playlists(world, db_session):
    client, users, (alpha, beta), games = world
    _files(games / 'Alpha' / 'Soundtrack', '1 A.mp3', '2 B.mp3')
    _files(games / 'Beta' / 'Soundtrack', '1 C.mp3')
    assert client.request('POST', '/api/music/find', as_user='owner', json={'after': 0}).status_code == 403
    step = client.request('POST', '/api/music/find', as_user='keeper', json={'after': alpha.id - 1}).json()
    assert (step['found'], step['next']) == (2, None)
    db_session.execute(user_favorites.insert().values(user_id=users['owner'].id, game_uuid=beta.uuid))
    db_session.commit()
    home = client.request('GET', '/api/music', as_user='owner').json()
    assert [(row['name'], row['tracks']) for row in home['albums']] == [('Alpha', 2), ('Beta', 1)]
    everything = client.request('GET', '/api/music/mix/all', as_user='owner').json()['tracks']
    assert sorted(track['title'] for track in everything) == ['A', 'B', 'C']
    favourite = client.request('GET', '/api/music/mix/favorites', as_user='owner').json()['tracks']
    assert [track['title'] for track in favourite] == ['C']
    assert client.request('GET', '/api/music/mix/nope', as_user='owner').status_code == 400

    ids = {track['title']: track['id'] for track in everything}
    made = client.request('POST', '/api/music/playlists', as_user='owner', json={'name': 'Calm', 'tracks': [ids['C']]})
    url = f'/api/music/playlists/{made.json()["playlist"]["id"]}'
    changed = client.request('PUT', url, as_user='owner', json={'add': [ids['A'], ids['C']]}).json()['playlist']
    assert [track['title'] for track in changed['tracks']] == ['C', 'A']
    changed = client.request('PUT', url, as_user='owner', json={'tracks': [ids['A']], 'name': 'Calmer'}).json()['playlist']
    assert (changed['name'], [track['title'] for track in changed['tracks']]) == ('Calmer', ['A'])
    assert client.request('GET', url, as_user='other').status_code == 404
    assert client.request('PUT', url, as_user='owner', json={'tracks': ['1']}).status_code == 400
    assert client.request('DELETE', url, as_user='owner').json()['removed'] is True
    assert soundtracks.mix(users['owner'], 'recent', rng=random.Random(1)) == []


# -- will it run ---------------------------------------------------------------

STEAM = ('Minimum: OS *: Windows 7 64-bit Processor: Intel Core i5-3570K or AMD FX-8310 Memory: 8 GB RAM '
         'Graphics: NVIDIA GeForce GTX 970 or AMD Radeon RX 470 DirectX: Version 12 Storage: 70 GB available space '
         'Additional Notes: SSD recommended')


def _fit(cpu=None, gpu=None, ram=None, free=None, text=STEAM):
    result = pc_fit.compare(text, {'cpu': cpu, 'gpu': gpu, 'ram_gb': ram, 'free_gb': free})
    return result['verdict'], {part['part']: part['verdict'] for part in result['parts']}


def test_requirements_are_split_into_parts():
    assert pc_fit.parse(STEAM) == {
        'processor': 'Intel Core i5-3570K or AMD FX-8310', 'memory': '8 GB RAM',
        'graphics': 'NVIDIA GeForce GTX 970 or AMD Radeon RX 470', 'storage': '70 GB available space'}
    assert pc_fit.compare('Win 10', {}) is None


def test_a_pc_is_compared_part_by_part():
    assert _fit('AMD Ryzen 5 3600', 'GeForce RTX 3060', 16, 200)[0] == 'ok'
    assert _fit('Core 2 Duo E8400', 'RTX 3060', 16, 200)[1]['processor'] == 'below'
    assert _fit('Ryzen 5 3600', 'GTX 750 Ti', 16)[0] == 'below'
    # Free space is told, but it can be made, so it does not decide.
    assert _fit('Ryzen 5 3600', 'RTX 3060', 16, 20) == (
        'ok', {'processor': 'ok', 'graphics': 'ok', 'memory': 'ok', 'storage': 'below'})
    assert _fit('Ryzen 5 3600', 'Voodoo 2', 16)[0] == 'unknown'
    assert _fit(None, 'RTX 3060', 4)[0] == 'below'


@pytest.mark.parametrize(('weaker', 'stronger'), [
    ('GTX 1060', 'GTX 1060 Ti... no, RTX 2060'),
    ('NVIDIA GeForce GTX 960M', 'NVIDIA GeForce GTX 960'),
    ('RTX 4070 Laptop GPU', 'RTX 4070'),
    ('Intel HD Graphics 4000', 'AMD Radeon HD 7850'),
    ('AMD Radeon RX 6600', 'Radeon RX 6600 XT'),
    ('RTX 4070 Ti', 'RTX 4070 Ti SUPER'),
    ('Intel UHD 630', 'Intel Arc A750'),
])
def test_graphics_cards_rank_as_expected(weaker, stronger):
    assert 0 < max(pc_fit.graphics_scores(weaker)) < max(pc_fit.graphics_scores(stronger))


@pytest.mark.parametrize(('weaker', 'stronger'), [
    ('Intel Core 2 Duo E6600', 'Intel Core i3-2100'),
    ('Intel Core i5-2500K', 'Intel Core i7-8700K'),
    ('AMD FX-6300', 'AMD Ryzen 5 1600'),
    ('Intel Core i7-8550U', 'Intel Core i7-8700'),
    ('Ryzen 7 3700X', 'AMD Ryzen 7 5800X3D'),
    ('2.4 GHz dual core', 'Core i5-750'),
    ('Intel Core i5-10400', 'Intel Core i5-13600K'),
])
def test_processors_rank_as_expected(weaker, stronger):
    assert 0 < pc_fit.processor_scores(weaker)[0] < pc_fit.processor_scores(stronger)[0]


def test_a_member_keeps_their_pc_and_sees_it_compared(world, db_session):
    client, _users, (game, _other), _games = world
    game.store_specs = {'system_requirements': {'windows': {'minimum': STEAM}}}
    db_session.commit()
    pc = {'cpu': ' Ryzen 5  3600', 'gpu': 'RTX 3060', 'ram_gb': '16', 'free_gb': ''}
    assert client.request('PUT', '/api/me/pc', as_user='owner', json=pc).json()['specs'] == {
        'cpu': 'Ryzen 5 3600', 'gpu': 'RTX 3060', 'ram_gb': 16.0, 'free_gb': None}
    assert client.request('PUT', '/api/me/pc', as_user='owner', json={'ram_gb': -1}).status_code == 400
    result = client.request('GET', f'/api/games/{game.uuid}/can-run', as_user='owner').json()
    assert (result['minimum']['verdict'], result['recommended'], result['known']) == (
        'ok', None, {'cpu': True, 'gpu': True})
    assert client.request('GET', f'/api/games/{game.uuid}/can-run', as_user='other').json()['specs']['cpu'] is None


# -- download limit --------------------------------------------------------------

def _settings(**changes):
    return {**download_pace.DEFAULTS, **changes}


def test_the_limit_follows_the_clock_and_whoever_plays():
    mb = 1024 * 1024
    evening = _settings(limit_mb=10, hours_from='18:00', hours_to='01:00', hours_limit_mb=3)
    assert download_pace.rate(evening, clock='12:00', playing=True) == 10 * mb
    assert download_pace.rate(evening, clock='23:00', playing=False) == 3 * mb
    assert download_pace.rate(evening, clock='00:59', playing=False) == 3 * mb
    assert download_pace.rate(evening, clock='01:00', playing=False) == 10 * mb
    night_free = _settings(limit_mb=10, hours_from='01:00', hours_to='07:00')
    assert download_pace.rate(night_free, clock='03:00', playing=False) is None
    slow = _settings(while_playing='slow', playing_limit_mb=2)
    assert download_pace.rate(slow, clock='12:00', playing=False) is None
    assert download_pace.rate(slow, clock='12:00', playing=True) == 2 * mb
    assert download_pace.rate({**slow, 'limit_mb': 1}, clock='12:00', playing=True) == mb
    assert download_pace.rate(_settings(while_playing='pause'), clock='12:00', playing=True) == download_pace.PAUSED


def test_only_a_session_with_signs_of_life_counts_as_playing(world, db_session):
    _client, users, (game, _other), _games = world
    now = datetime(2020, 1, 1, 12, 0, tzinfo=timezone.utc)
    seen = now.replace(tzinfo=None) - timedelta(minutes=10)
    row = PlaySession(user_id=users['owner'].id, game_uuid=game.uuid, started_at=seen, last_heartbeat_at=seen,
                      status='active')
    db_session.add(row)
    db_session.flush()
    later = datetime(2100, 1, 1, tzinfo=timezone.utc)
    assert download_pace.someone_is_playing(later) is False
    row.last_heartbeat_at = seen + timedelta(minutes=9)
    db_session.flush()
    assert download_pace.someone_is_playing(now) is True


def test_the_admin_sets_the_limit(world):
    client, *_ = world
    url = '/api/admin/download-pace'
    assert client.request('GET', url, as_user='keeper').status_code == 403
    assert client.request('POST', url, as_user='admin', json={'hours_from': '18:00'}).status_code == 400
    assert client.request('POST', url, as_user='admin', json={'limit_mb': 'fast'}).status_code == 400
    assert client.request('POST', url, as_user='admin', json={'while_playing': 'slow'}).status_code == 400
    saved = client.request('POST', url, as_user='admin', json={'limit_mb': 5, 'while_playing': 'pause'})
    assert saved.json()['settings']['limit_mb'] == 5
    assert client.request('GET', url, as_user='admin').json()['settings']['while_playing'] == 'pause'


def _run(chunks, rates, folder):
    """Send ``chunks`` on a pretend clock; returns (bytes, seconds it took)."""
    now = [0.0]

    async def source():
        for chunk in chunks:
            yield chunk

    async def sleep(seconds):
        now[0] += seconds

    async def go():
        out = b''
        async for part in download_pace.paced(source(), contextlib.nullcontext, read_rate=lambda: rates(now[0]),
                                              folder=folder, sleep=sleep, clock=lambda: now[0]):
            out += part
        return out

    return asyncio.run(go()), now[0]


def test_a_transfer_keeps_to_its_share(tmp_path):
    data = [bytes([number]) * 100_000 for number in range(10)]
    sent, took = _run(data, lambda _now: None, tmp_path / 'a')
    assert (sent, took) == (b''.join(data), 0)
    sent, took = _run(data, lambda _now: 100_000, tmp_path / 'a')
    assert sent == b''.join(data)
    assert took == pytest.approx(10, abs=0.1)
    # Two transfers share the limit.
    (tmp_path / 'b').mkdir()
    (tmp_path / 'b' / 'another').touch()
    assert _run(data, lambda _now: 100_000, tmp_path / 'b')[1] == pytest.approx(20, abs=0.1)
    assert [entry.name for entry in (tmp_path / 'b').iterdir()] == ['another']
    # Paused for a minute, then free: it trickles and picks up where it was.
    sent, took = _run(data, lambda now: download_pace.PAUSED if now < 60 else None, tmp_path / 'a')
    assert sent == b''.join(data)
    assert took == 60


def test_a_limit_that_cannot_be_read_never_stops_a_download(tmp_path):
    def broken(_now):
        raise RuntimeError('no database')

    assert _run([b'x' * 10], broken, tmp_path) == (b'x' * 10, 0)
