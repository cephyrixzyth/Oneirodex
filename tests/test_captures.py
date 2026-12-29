"""Screenshots and clips from a folder."""

import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from PIL import Image

from oneirodex.models import Game, GameCapture, Library, PlaySession, User, UserLibraryAccess
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import captures
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


def _user(db_session, role='user'):
    uid = str(uuid4())
    row = User(name=f'cap_{uid[:8]}', email=f'cap_{uid[:8]}@example.com', role=role, user_id=uid, state=True)
    row.set_password('captures-test-password')
    db_session.add(row)
    db_session.flush()
    return row


@pytest.fixture
def world(db_session, tmp_path, monkeypatch):
    monkeypatch.setattr('oneirodex.utils.library_paths.library_dir', lambda *_: str(tmp_path / 'library'))
    root = tmp_path / 'captures'
    root.mkdir()
    monkeypatch.setenv('CAPTURES_DIR', str(root))
    monkeypatch.setattr(captures, '_last_state', None)
    lib = Library(name=f'Cap_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(lib)
    db_session.flush()
    users = {'owner': _user(db_session), 'other': _user(db_session), 'kid': _user(db_session, 'child'),
             'admin': _user(db_session, 'admin')}
    tag = uuid4().hex[:6]
    rows = [Game(uuid=str(uuid4()), name=f'Hollow {tag}: The Game', library_uuid=lib.uuid, steam_app_id=900000001),
            Game(uuid=str(uuid4()), name=f'Second {tag}', library_uuid=lib.uuid)]
    db_session.add_all(rows)
    db_session.add(UserLibraryAccess(user_id=users['kid'].id, library_uuid=lib.uuid))
    db_session.commit()
    return JsonRoutesClient(build_harvest_member_routes, users), users, rows, root, tag


def _put(root, path, *, size=(80, 60), mtime=None):
    target = root / path
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.suffix == '.png':
        Image.new('RGB', size, 'red').save(target)
    else:
        target.write_bytes(b'\0' * 100)
    if mtime:
        os.utime(target, (mtime, mtime))
    return target


@pytest.mark.parametrize('stem, before, when', [
    ('Hades 2024.03.09 - 21.04.33.02.DVR', 'Hades ', (2024, 3, 9, 21, 4, 33)),
    ('Celeste 2023-12-01 20-01-05', 'Celeste ', (2023, 12, 1, 20, 1, 5)),
    ('Forza 12_1_2023 8_05_01 PM', 'Forza ', (2023, 12, 1, 20, 5, 1)),
    ('Super Metroid (USA)-240102-030405', 'Super Metroid (USA)-', (2024, 1, 2, 3, 4, 5)),
    ('20240309210433_1', '', (2024, 3, 9, 21, 4, 33)),
    ('2024010203040500-0123456789ABCDEF', '', (2024, 1, 2, 3, 4, 5)),
    ('Game 2024-13-45 99-99-99', 'Game 2024-13-45 99-99-99', None),
    ('Portal 2', 'Portal 2', None),
])
def test_reading_a_file_name(stem, before, when):
    found, moment = captures.read_name(stem)
    assert found == before
    assert moment == (datetime(*when).astimezone(timezone.utc) if when else None)


def test_files_find_their_game_and_session(world, db_session):
    client, users, (hollow, second), root, tag = world
    me = users['owner'].name
    when = datetime(2024, 3, 9, 21, 4, 33).astimezone(timezone.utc)
    session = PlaySession(user_id=users['owner'].id, game_uuid=second.uuid, status='ended',
                          started_at=(when - timedelta(hours=1)).replace(tzinfo=None),
                          last_heartbeat_at=when.replace(tzinfo=None),
                          ended_at=(when + timedelta(hours=1)).replace(tzinfo=None))
    db_session.add(session)
    db_session.commit()
    _put(root, f'{me}/760/remote/900000001/screenshots/20240101000000_1.png')
    _put(root, f'{me}/760/remote/900000001/screenshots/thumbnails/20240101000000_1.png')
    _put(root, f'{me}/Hollow {tag} - The Game 2024-01-02 10-00-00.mp4')
    _put(root, f'{me.upper()}/Second {tag}/clip.mp4')
    _put(root, f'{me}/20240309210433_1.png')
    _put(root, f'{me}/20200101000000_1.png')
    _put(root, 'notes.txt')
    assert captures.refresh()['files'] == 5
    rows = {row.path.rsplit('/', 1)[-1]: row for row in db_session.query(GameCapture)}
    assert (rows['20240101000000_1.png'].game_uuid, rows['20240101000000_1.png'].matched_by) == (hollow.uuid, 'steam')
    clip = rows[f'Hollow {tag} - The Game 2024-01-02 10-00-00.mp4']
    assert (clip.game_uuid, clip.matched_by, clip.kind) == (hollow.uuid, 'name', 'clip')
    assert rows['clip.mp4'].game_uuid == second.uuid and rows['clip.mp4'].owner_id == users['owner'].id
    played = rows['20240309210433_1.png']
    assert (played.game_uuid, played.session_id, played.matched_by) == (second.uuid, session.id, 'session')
    assert rows['20200101000000_1.png'].game_uuid is None
    # Nothing changed, so nothing is touched; a share that went away removes nothing.
    assert captures.refresh() == {'files': 5, 'added': 0, 'removed': 0}
    assert captures.refresh(root / 'gone')['removed'] == 0
    (root / 'empty').mkdir()
    assert captures.refresh(root / 'empty')['removed'] == 0
    (root / me / '20200101000000_1.png').unlink()
    assert captures.refresh()['removed'] == 1


def test_two_games_of_one_name_are_not_guessed(world, db_session):
    _client, users, (_hollow, second), root, _tag = world
    twin = Game(uuid=str(uuid4()), name=second.name, library_uuid=second.library_uuid)
    db_session.add(twin)
    db_session.commit()
    _put(root, f'{users["owner"].name}/{second.name}/a.png')
    captures.refresh()
    assert db_session.query(GameCapture).one().game_uuid is None


def test_who_sees_what(world, db_session):
    client, users, (hollow, _second), root, _tag = world
    _put(root, f'{users["owner"].name}/{hollow.name.replace(":", "")}/mine.png')
    _put(root, 'shared/20240101000000_1.png')
    _put(root, 'loose.png')
    captures.refresh()

    def names(who, query=''):
        body = client.request('GET', f'/api/captures{query}', as_user=who).json()
        return sorted(row['name'] for row in body['captures'])

    assert names('owner') == ['20240101000000_1.png', 'mine.png']
    assert names('owner', '?only=mine') == ['mine.png']
    assert names('other') == ['20240101000000_1.png']
    assert names('kid') == []
    assert names('admin') == ['20240101000000_1.png', 'loose.png']
    assert client.request('GET', '/api/captures').status_code in (302, 401, 403)
    mine = db_session.query(GameCapture).filter(GameCapture.path.like('%mine.png')).one()
    url = f'/api/captures/{mine.id}'
    for who in ('other', 'admin', 'kid'):
        assert client.request('GET', f'{url}/file', as_user=who).status_code == 404
        assert client.request('GET', f'{url}/thumb', as_user=who).status_code == 404
        assert client.request('PUT', url, as_user=who, json={'shared': True}).status_code == 404
    assert client.request('PUT', url, as_user='owner', json={'shared': 'yes'}).status_code == 400
    assert client.request('PUT', url, as_user='owner', json={'shared': True}).json()['capture']['shared'] is True
    # Its game is one the child may see, so now the child sees it too, and may not change it.
    assert names('kid') == ['mine.png']
    assert client.request('PUT', url, as_user='kid', json={'shared': False}).status_code == 400
    assert client.request('GET', f'/api/captures?game={hollow.uuid}', as_user='other').json()['captures'][0]['id'] == mine.id
    assert client.request('GET', '/api/captures?page=x', as_user='other').status_code == 400


def test_the_game_can_be_set_by_hand_and_stays(world, db_session):
    client, users, (hollow, second), root, _tag = world
    _put(root, f'{users["owner"].name}/{second.name}/a.png')
    captures.refresh()
    row = db_session.query(GameCapture).one()
    url = f'/api/captures/{row.id}'
    assert client.request('PUT', url, as_user='owner', json={'game_uuid': 'nope'}).status_code == 400
    answer = client.request('PUT', url, as_user='owner', json={'game_uuid': hollow.uuid}).json()['capture']
    assert (answer['game']['uuid'], answer['matched_by']) == (hollow.uuid, 'hand')
    client.request('PUT', url, as_user='owner', json={'game_uuid': None})
    _put(root, f'{users["owner"].name}/{second.name}/a.png', mtime=1_700_000_000)
    captures.refresh()
    db_session.expire_all()
    assert db_session.query(GameCapture).one().game_uuid is None


def test_the_files_are_sent_and_never_from_outside(world, db_session, tmp_path):
    client, users, _games, root, _tag = world
    _put(root, f'{users["owner"].name}/big.png', size=(1600, 900))
    _put(root, f'{users["owner"].name}/bad.jpg')
    (tmp_path / 'secret.png').write_bytes(b'secret')
    (root / users['owner'].name / 'link.png').symlink_to(tmp_path / 'secret.png')
    captures.refresh()
    rows = {row.path.rsplit('/', 1)[-1]: row for row in db_session.query(GameCapture)}
    assert set(rows) == {'big.png', 'bad.jpg'}
    base = f'/api/captures/{rows["big.png"].id}'
    full = client.request('GET', f'{base}/file', as_user='owner')
    assert full.headers['content-type'] == 'image/png'
    small = client.request('GET', f'{base}/thumb', as_user='owner')
    assert small.headers['content-type'] == 'image/jpeg' and len(small.content) < len(full.content) * 5
    part = client.request('GET', f'{base}/file', as_user='owner', headers={'Range': 'bytes=0-3'})
    assert (part.status_code, part.content) == (206, b'\x89PNG')
    assert client.request('GET', f'/api/captures/{rows["bad.jpg"].id}/thumb', as_user='owner').status_code == 404
    # Swapped for a link after it was listed.
    target = root / users['owner'].name / 'big.png'
    target.unlink()
    target.symlink_to(tmp_path / 'secret.png')
    assert client.request('GET', f'{base}/file', as_user='owner').status_code == 404


def test_the_admin_looks_through_the_folder(world, monkeypatch):
    client, _users, _games, root, _tag = world
    url = '/api/admin/captures'
    _put(root, 'loose.png')
    assert client.request('GET', url, as_user='owner').status_code == 403
    assert client.request('GET', url, as_user='admin').json()['set_up'] is True
    looked = client.request('POST', url, as_user='admin', json={}).json()
    assert (looked['captures'], looked['admins_only'], looked['looked']['added']) == (1, 1, 1)
    monkeypatch.setenv('CAPTURES_DIR', str(root / 'nowhere'))
    assert client.request('POST', url, as_user='admin', json={}).status_code == 400


WEBM = b'\x1a\x45\xdf\xa3' + b'\0' * 200


def test_a_clip_from_the_browser_player_is_kept(world, db_session):
    client, users, games, root, _tag = world
    url = f'/api/games/{games[0].uuid}/captures'
    assert client.request('GET', url, as_user='owner').json()['can_keep'] is True
    first = client.request('POST', url, as_user='owner', content=WEBM)
    again = client.request('POST', url, as_user='owner', content=WEBM)
    assert (first.status_code, again.status_code) == (201, 201)
    made = first.json()['capture']
    assert (made['kind'], made['game']['uuid'], made['shared']) == ('clip', games[0].uuid, False)
    files = sorted(path.name for path in (root / users['owner'].name).iterdir())
    assert len(files) == 2 and all(':' not in name for name in files)
    # The next look through the folder finds the same two, not two more.
    assert captures.refresh()['added'] == 0
    assert client.request('GET', '/api/captures', as_user='other').json()['captures'] == []


def test_only_clips_go_into_a_folder_that_can_be_written(world, monkeypatch):
    client, _users, games, root, _tag = world
    url = f'/api/games/{games[1].uuid}/captures'
    assert client.request('POST', url, as_user='owner', content=b'<html>').status_code == 400
    assert client.request('POST', f'/api/games/{uuid4()}/captures', as_user='owner', content=WEBM).status_code == 404
    monkeypatch.setattr(captures, 'KEEP_FREE_BYTES', 10 ** 18)
    assert 'full' in client.request('POST', url, as_user='owner', content=WEBM).json()['error']
    monkeypatch.setenv('CAPTURES_DIR', str(root / 'nowhere'))
    assert client.request('GET', url, as_user='owner').json()['can_keep'] is False
    assert client.request('POST', url, as_user='owner', content=WEBM).status_code == 400
    assert not list(root.iterdir())
