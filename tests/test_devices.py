"""The phone beside the game, waking devices, reading the screen, and the shelf in a media server."""
from __future__ import annotations

import io
import json
import shutil
import subprocess
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4
from xml.etree import ElementTree

import pytest
from PIL import Image as Pictures

from oneirodex.models import Game, Genre, Image, Library, PlaySession, User, UserLibraryAccess
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import media_shelf, screen_text, wake_devices
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


def _user(db_session, role='user'):
    uid = str(uuid4())
    row = User(name=f'dev_{uid[:8]}', email=f'dev_{uid[:8]}@example.com', role=role, user_id=uid, state=True)
    row.set_password('devices-test-password')
    db_session.add(row)
    db_session.flush()
    return row


@pytest.fixture
def world(db_session, monkeypatch, tmp_path):
    monkeypatch.setattr('oneirodex.utils.library_paths.library_dir', lambda *_: str(tmp_path / 'library'))
    lib = Library(name=f'Dev_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    other = Library(name=f'Other_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add_all([lib, other])
    db_session.flush()
    users = {'sam': _user(db_session), 'kid': _user(db_session, 'child'), 'admin': _user(db_session, 'admin')}
    tag = uuid4().hex[:6]
    games = [Game(uuid=str(uuid4()), name=f'Star: Fox/{tag}', library_uuid=lib.uuid, summary='A \x0bfox & friends',
                  first_release_date=datetime(1993, 2, 21), age_ratings=['PEGI 7', 'ESRB T'], rating=84.0),
             Game(uuid=str(uuid4()), name=f'Plain {tag}', library_uuid=other.uuid)]
    genre = Genre(name=f'Shooter {tag}')
    games[0].genres.append(genre)
    db_session.add_all([*games, genre])
    db_session.add(UserLibraryAccess(user_id=users['kid'].id, library_uuid=lib.uuid))
    db_session.commit()
    wake_devices._last.clear()
    return JsonRoutesClient(build_harvest_member_routes, users), users, games, tag


# -- beside the game --------------------------------------------------------------

def test_the_second_screen_follows_what_is_played(world, db_session):
    client, users, games, _tag = world
    url = '/api/me/playing-now'
    assert client.request('GET', url, as_user='sam').json()['game'] is None
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    db_session.add(PlaySession(user_id=users['sam'].id, game_uuid=games[0].uuid, status='ended',
                               started_at=now - timedelta(hours=3), last_heartbeat_at=now - timedelta(hours=2)))
    db_session.commit()
    last = client.request('GET', url, as_user='sam').json()
    assert (last['game']['uuid'], last['playing'], last['since']) == (games[0].uuid, False, None)
    db_session.add(PlaySession(user_id=users['sam'].id, game_uuid=games[1].uuid, started_at=now, last_heartbeat_at=now))
    db_session.commit()
    current = client.request('GET', url, as_user='sam').json()
    assert (current['game']['name'], current['playing']) == (games[1].name, True)
    assert client.request('GET', url, as_user='admin').json()['game'] is None


# -- waking -----------------------------------------------------------------------

PC = {'name': 'Gaming PC', 'kind': 'packet', 'mac': '1c-69-7a-00-11-22', 'broadcast': '192.168.1.255'}


def test_a_magic_packet_is_six_times_ff_and_the_address_sixteen_times():
    packet = wake_devices.magic_packet('1C:69:7A:00:11:22')
    assert len(packet) == 102 and packet[:6] == b'\xff' * 6
    assert packet[6:] == bytes.fromhex('1c697a001122') * 16


def test_members_wake_what_an_admin_listed(world, monkeypatch):
    client, _users, _games, _tag = world
    admin = '/api/admin/wake-devices'
    assert client.request('POST', admin, as_user='sam', json={'devices': [PC]}).status_code == 403
    saved = client.request('POST', admin, as_user='admin', json={'devices': [PC, {
        'name': 'TV', 'kind': 'mqtt', 'topic': 'oneirodex/tv', 'children': True}]}).json()
    assert saved['devices'][0]['mac'] == '1C:69:7A:00:11:22'
    pc, tv = (device['id'] for device in saved['devices'])
    # Members get names, never the addresses.
    assert client.request('GET', '/api/me/wake', as_user='sam').json()['devices'] == [
        {'id': pc, 'name': 'Gaming PC', 'can_tell': False}, {'id': tv, 'name': 'TV', 'can_tell': False}]
    assert [row['id'] for row in client.request('GET', '/api/me/wake', as_user='kid').json()['devices']] == [tv]
    assert client.request('POST', f'/api/me/wake/{pc}', as_user='kid', json={}).status_code == 404

    packets, messages = [], []
    monkeypatch.setattr(wake_devices, '_send_packet', packets.append)
    monkeypatch.setattr('oneirodex.utils.home_assistant.send_message', lambda _config, *what: messages.append(what))
    for _ in range(2):  # A double press is one.
        assert client.request('POST', f'/api/me/wake/{pc}', as_user='sam', json={}).json()['sent'] is True
    client.request('POST', f'/api/me/wake/{tv}', as_user='kid', json={})
    assert ([device['broadcast'] for device in packets], messages) == (['192.168.1.255'], [('oneirodex/tv', 'ON')])
    # Saving again keeps the ids.
    again = client.request('POST', admin, as_user='admin', json={'devices': saved['devices'][:1]}).json()
    assert [device['id'] for device in again['devices']] == [pc]


@pytest.mark.parametrize('change', [
    {'name': ' '}, {'mac': '1c:69:7a'}, {'mac': 'ff:ff:ff:ff:ff:ff'}, {'broadcast': '8.8.8.8'}, {'broadcast': '127.0.0.1'},
    {'broadcast': '169.254.169.254'}, {'host': '1.1.1.1', 'port': 22}, {'host': '192.168.1.5', 'port': 0},
    {'kind': 'mqtt', 'topic': 'home/#'},
])
def test_wake_devices_stay_on_the_home_network(world, change):
    client, _users, _games, _tag = world
    answer = client.request('POST', '/api/admin/wake-devices', as_user='admin', json={'devices': [{**PC, **change}]})
    assert answer.status_code == 400


# -- the text on the screen ---------------------------------------------------------

def _png(size=(256, 224)):
    out = io.BytesIO()
    Pictures.new('RGB', size, 'navy').save(out, 'PNG')
    return out.getvalue()


def test_the_screen_is_read_by_the_households_own_model(world, monkeypatch):
    client, _users, games, _tag = world
    url = f'/api/games/{games[0].uuid}/screen-text'
    assert client.request('GET', url, as_user='sam').json()['available'] is False
    assert client.request('POST', f'{url}?language=English', as_user='sam', content=_png()).status_code == 404
    monkeypatch.setattr('oneirodex.utils.ai_assist.ai_enabled', lambda **_: True)
    monkeypatch.setattr(screen_text, 'model', lambda: 'sees')
    sent = []
    said = {'message': {'content': 'Sure: {"original": "はい", "translation": "Yes"}'}}

    def answer(_method, address, **options):
        sent.append((address, options['json']))
        return SimpleNamespace(status_code=200, json=lambda: said)

    monkeypatch.setattr('oneirodex.utils.http_safe.safe_request', answer)
    assert client.request('GET', url, as_user='sam').json()['available'] is True
    got = client.request('POST', f'{url}?language=English', as_user='sam', content=_png()).json()
    assert (got['original'], got['translation']) == ('はい', 'Yes')
    address, asked = sent[0]
    assert address.endswith('/api/chat') and asked['model'] == 'sees' and 'English' in asked['messages'][1]['content']
    # Tiny screens are enlarged, so that letters of eight dots can be read.
    import base64
    with Pictures.open(io.BytesIO(base64.b64decode(asked['messages'][1]['images'][0]))) as picture:
        assert picture.size == (768, 672)
    assert client.request('POST', f'{url}?language=x"y', as_user='sam', content=_png()).status_code == 400
    assert client.request('POST', f'{url}?language=English', as_user='sam', content=b'no').status_code == 400
    assert len(sent) == 1


def test_a_model_that_skips_the_form_still_answers():
    assert screen_text._answer('Yes, go on.') == {'original': '', 'translation': 'Yes, go on.'}
    assert screen_text._answer('{"original": "", "translation": ""}') == {'original': '', 'translation': ''}


# -- the shelf in a media server -------------------------------------------------------

@pytest.fixture
def shelf(tmp_path, monkeypatch, world, db_session):
    root = tmp_path / 'shelf'
    root.mkdir()
    monkeypatch.setenv('MEDIA_SHELF_DIR', str(root))
    images = tmp_path / 'library' / 'images'
    images.mkdir(parents=True)
    _client, _users, games, _tag = world
    Pictures.new('RGB', (300, 400), 'red').save(images / 'cover.png')
    db_session.add(Image(game_uuid=games[0].uuid, image_type='cover', url='cover.png', is_downloaded=True))
    db_session.commit()
    return root


def _choose(client, games, *numbers):
    return client.request('POST', '/api/admin/media-shelf', as_user='admin', json={
        'enabled': True, 'libraries': [games[number].library_uuid for number in numbers]})


def test_each_game_becomes_a_film_folder(world, shelf):
    client, _users, games, tag = world
    assert _choose(client, games, 0).json()['set_up'] is True
    wrote = client.request('POST', '/api/admin/media-shelf/write', as_user='admin', json={})
    assert wrote.json()['wrote'] == {'games': 1, 'written': 1, 'removed': 0}
    here = shelf / f'Star Fox {tag} (1993) [{games[0].uuid[:8]}]'
    assert sorted(path.name for path in here.iterdir()) == [f'Star Fox {tag} (1993).avi', 'movie.nfo', 'poster.jpg']
    film = ElementTree.parse(here / 'movie.nfo').getroot()
    assert film.findtext('title') == games[0].name and 'A fox & friends' in film.findtext('plot')
    assert (film.findtext('year'), film.findtext('mpaa'), film.findtext('lockdata')) == ('1993', '13', 'true')
    # Nothing changed, nothing written.
    assert client.request('POST', '/api/admin/media-shelf/write', as_user='admin', json={}).json()['wrote']['written'] == 0


def test_the_shelf_follows_the_library_and_leaves_other_files(world, shelf, db_session):
    client, _users, games, _tag = world
    _choose(client, games, 0, 1)
    media_shelf.refresh()
    folders = {json.loads((shelf / media_shelf.LIST_FILE).read_text())['games'][game.uuid]['folder'] for game in games}
    assert len(folders) == 2
    old = next(shelf / name for name in folders if name.startswith('Plain'))
    (old / 'theirs.txt').write_text('kept')
    _choose(client, games, 0)
    assert media_shelf.refresh() == {'games': 1, 'written': 0, 'removed': 1}
    assert [path.name for path in old.iterdir()] == ['theirs.txt']
    game = db_session.query(Game).filter_by(uuid=games[0].uuid).one()
    game.name = '../../up'
    db_session.commit()
    media_shelf.refresh()
    assert (shelf / f'up (1993) [{game.uuid[:8]}]' / 'movie.nfo').is_file()


def test_a_folder_with_other_things_is_never_used(world, shelf):
    client, _users, games, _tag = world
    (shelf / 'Film.mkv').write_bytes(b'x')
    _choose(client, games, 0)
    refused = client.request('POST', '/api/admin/media-shelf/write', as_user='admin', json={})
    assert refused.status_code == 400 and [path.name for path in shelf.iterdir()] == ['Film.mkv']


@pytest.mark.skipif(shutil.which('ffprobe') is None, reason='needs ffprobe')
def test_the_still_video_is_one_a_player_can_read(tmp_path):
    picture = media_shelf.card('A name that is long enough to need more than a single line', 'SNES', 'http://nas/x')
    film = tmp_path / 'card.avi'
    film.write_bytes(media_shelf.still_video(media_shelf._jpeg(picture), media_shelf.CARD))
    told = json.loads(subprocess.run(
        ['ffprobe', '-v', 'error', '-count_frames', '-show_entries', 'stream=codec_name,width,height,nb_read_frames:format=duration',
         '-of', 'json', str(film)], capture_output=True, check=True, text=True).stdout)
    assert told['streams'] == [{'codec_name': 'mjpeg', 'width': 1280, 'height': 720, 'nb_read_frames': '2'}]
    assert float(told['format']['duration']) == media_shelf.CARD_SECONDS
