"""Tapes and other large files, rules, cabinet packs, channels, and rooms for other members."""

import json
import struct
import zipfile
from io import BytesIO

import pytest

from oneirodex.models import ArcadeFile, User, UserContentFilter, UserLibraryAccess
from oneirodex.utils import arcade_files
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse
from tests.test_arcade_rooms import world  # noqa: F401 -- fixture

SRT = b'1\r\n00:00:01,500 --> 00:00:03,000\r\nHello there\r\n'


def _data(response, status=200):
    assert response.status_code == status, response.text
    return response.json()


def _upload(world, name, raw, user='owner', status=201):
    return _data(world['call']('POST', f'/files?name={name}', user=user, content=raw), status).get('file')


def _picture(color='red', size=(8, 8)):
    from PIL import Image

    out = BytesIO()
    Image.new('RGB', size, color).save(out, 'PNG')
    return out.getvalue()


def _glb(tree):
    text = json.dumps({'asset': {'version': '2.0'}, **tree}).encode()
    text += b' ' * (-len(text) % 4)
    return b'glTF' + struct.pack('<III', 2, 20 + len(text), len(text)) + b'JSON' + text


CLIP = b'\0\0\0\x18ftypisom' + b'\0' * 64


def _limit(db_session, world, name):
    user = world['users'][name]
    db_session.add_all([UserContentFilter(user_id=user.id, filter_type='max_age', name='12'),
                        *(UserLibraryAccess(user_id=user.id, library_uuid=lib.uuid) for lib in world['libs'].values())])
    user.role = 'child'
    db_session.commit()


def test_a_large_clip_comes_in_pieces(world, monkeypatch):
    call = world['call']
    whole = CLIP + b'x' * 300
    monkeypatch.setattr(arcade_files, 'MAX_BYTES', 128)
    path = '/files/parts?upload=' + 'a' * 32
    assert _data(call('POST', path + '&at=0', content=whole[:200]))['have'] == 200
    # A piece that got lost is noticed.
    assert call('POST', path + '&at=250', content=whole[250:]).status_code == 400
    made = _data(call('POST', path + '&at=200&done=file&name=Holiday.mp4', content=whole[200:]), 201)['file']
    assert (made['kind'], made['title'], made['size_bytes']) == ('clip', 'Holiday', len(whole))
    assert not list((world['folder'] / 'arcade' / 'parts').iterdir())
    monkeypatch.setenv('ARCADE_CLIP_MAX_MB', '1')
    monkeypatch.setattr(arcade_files, 'max_clip_bytes', lambda: 100)
    assert call('POST', path + '&at=0', content=whole[:200]).status_code == 400
    assert call('POST', '/files/parts?upload=../x&at=0', content=b'1').status_code == 400


def test_subtitles_and_models_are_checked(world):
    words = _upload(world, 'Holiday.srt', SRT)
    assert words['kind'] == 'words'
    text = world['call']('GET', f"/files/{words['id']}/content").text
    assert text.startswith('WEBVTT') and '00:00:01.500 --> 00:00:03.000' in text
    assert world['call']('POST', '/files?name=x.srt', content=b'nothing').status_code == 400
    assert _upload(world, 'chair.glb', _glb({}))['kind'] == 'model'
    # A model must not make browsers fetch something elsewhere.
    for bad in (_glb({'images': [{'uri': 'https://example.com/a.png'}]}), _glb({'buffers': [{'uri': 'a.bin'}]}),
                _glb({'extensionsRequired': ['KHR_draco_mesh_compression']}), b'glTF' + b'\0' * 30):
        assert world['call']('POST', '/files?name=a.glb', content=bad).status_code == 400


def test_tapes_and_machines_of_a_living_room(world):
    call = world['call']
    tape, song, picture = (_upload(world, name, raw)['id'] for name, raw in (
        ('Film.mp4', CLIP), ('Song.mp3', b'ID3' + b'\0' * 40), ('Me.png', _picture())))
    words = _upload(world, 'Film.srt', SRT)['id']
    room = _data(call('POST', '/rooms', {'kind': 'den', 'style': 'bar'}), 201)['room']
    kinds = {thing['kind'] for thing in room['things']}
    assert {'counter', 'jukebox', 'neon', 'window'} <= kinds
    base = {'at': [0, 0, 0], 'turn': [0, 0, 0, 1]}
    things = [
        {**base, 'id': 'a', 'kind': 'tape', 'file': tape, 'words': words},
        {**base, 'id': 'b', 'kind': 'tape', 'file': picture},
        {**base, 'id': 'c', 'kind': 'cassette', 'file': song},
        {**base, 'id': 'd', 'kind': 'neon', 'text': '  Hi   there '},
        {**base, 'id': 'e', 'kind': 'drums', 'notes': [1, 2, 3, 65535], 'tempo': 120},
        {**base, 'id': 'f', 'kind': 'flat_tv', 'channel': 2},
        {**base, 'id': 'g', 'kind': 'cassette', 'album': 'no-such-game'},
    ]
    room = _data(call('PUT', f"/rooms/{room['id']}", {'things': things, 'revision': room['revision']}))['room']
    kept = {thing['id']: thing for thing in room['things']}
    # What has no file of the right kind is not kept.
    assert set(kept) == {'a', 'c', 'd', 'e', 'f'}
    assert kept['a']['title'] == 'Film' and kept['a']['words'] == words
    assert kept['d']['text'] == 'Hi there'
    for bad in ({'notes': [1]}, {'tempo': 3}, {'channel': 0}):
        body = {'things': [{**base, 'id': 'x', 'kind': 'drums', **bad}], 'revision': room['revision']}
        assert call('PUT', f"/rooms/{room['id']}", body).status_code == 400
    assert _data(call('GET', '/channels'))['channels'][0] == {
        'name': 'My tapes', 'clips': [{'url': f'/api/arcade/files/{tape}/content', 'title': 'Film'}]}


def test_rules(world):
    call = world['call']
    song = _upload(world, 'Song.mp3', b'ID3' + b'\0' * 40)['id']
    room = _data(call('POST', '/rooms', {'name': 'Rules'}), 201)['room']
    rules = [{'when': 'coin', 'spot': 3, 'do': 'lights', 'color': '#FF0000', 'seconds': 5},
             {'when': 'time', 'at': '20:00', 'do': 'dark', 'seconds': 0},
             {'when': 'enter', 'do': 'sound', 'file': song}, {'when': 'enter', 'do': 'sound', 'file': song + 1000}]
    room = _data(call('PUT', f"/rooms/{room['id']}", {'rules': rules, 'revision': room['revision']}))['room']
    assert [rule['do'] for rule in room['rules']] == ['lights', 'dark', 'sound']
    assert room['rules'][0]['color'] == '#ff0000'
    for bad in ({'when': 'never', 'do': 'dark'}, {'when': 'time', 'at': '25:00', 'do': 'dark'},
                {'when': 'enter', 'do': 'say'}, {'when': 'coin', 'spot': 99, 'do': 'dark'}):
        body = {'rules': [bad], 'revision': room['revision']}
        assert call('PUT', f"/rooms/{room['id']}", body).status_code == 400


def _pack(about, **files):
    out = BytesIO()
    with zipfile.ZipFile(out, 'w') as archive:
        archive.writestr('alpha/description.yaml', about)
        for name, raw in files.items():
            archive.writestr('alpha/' + name.replace('__', '.'), raw)
    return out.getvalue()


def test_a_cabinet_pack(world):
    about = '''
name: Alpha deluxe
rom: alpha.zip
Parts:
  - name: left
    art: {file: side.png, invertx: true}
  - name: marquee
    type: marquee
    art: {file: sign.png}
    marquee: {illuminationType: two-tubes}
  - name: joystick
    color: {r: 255, g: 0, b: 16}
  - name: right
    art: {file: missing.png}
crt: {orientation: horizontal, screen: {shader: damage}}
model: {file: cab.glb}
video: {file: ../../etc/passwd}
agebasic: {active: true}
'''
    raw = _pack(about, side__png=_picture('red'), sign__png=_picture('blue'), cab__glb=_glb({}))
    path = '/files/parts?at=0&done=pack&upload=' + 'b' * 32
    pack = _data(world['call']('POST', path, content=raw), 201)['pack']
    cabinet = pack['cabinet']
    assert pack['name'] == 'Alpha deluxe' and cabinet['games'][0]['uuid'] == world['games']['Alpha'].uuid
    assert cabinet['marquee'] == 'tube' and cabinet['picture'] == 'worn' and 'shape' not in cabinet
    assert {part['name']: part.get('color') for part in cabinet['parts']} == {
        'left': None, 'marquee': None, 'joystick': '#ff0010'}
    assert 'clip' not in cabinet and any('missing.png' in note for note in pack['notes'])
    # It can be put into a room as it came.
    room = _data(world['call']('POST', '/rooms', {'name': 'Packs'}), 201)['room']
    body = {'cabinets': [{**cabinet, 'spot': 0, 'games': [{'uuid': cabinet['games'][0]['uuid']}]}],
            'revision': room['revision']}
    kept = _data(world['call']('PUT', f"/rooms/{room['id']}", body))['room']['cabinets'][0]
    assert kept['model'] == cabinet['model'] and len(kept['parts']) == 3
    for bad in (b'no zip', _pack('- 1'), _pack('a: [')):
        assert world['call']('POST', path, content=bad).status_code == 400


@pytest.mark.parametrize('young', [False, True])
def test_rooms_for_other_members(world, db_session, young):
    call, games = world['call'], world['games']
    picture, clip = _upload(world, 'Side.png', _picture())['id'], _upload(world, 'Film.mp4', CLIP)['id']
    room = _data(call('POST', '/rooms', {'name': 'Mine'}), 201)['room']
    cabinets = [{'spot': 0, 'games': [{'uuid': games['Alpha'].uuid}], 'side': picture, 'clip': clip},
                {'spot': 5, 'games': [{'uuid': games['Gamma'].uuid}]}]
    _data(call('PUT', f"/rooms/{room['id']}", {'cabinets': cabinets, 'revision': room['revision']}))
    kept = _data(call('POST', '/layouts', {'room_id': room['id']}), 201)['layout']
    single = _data(call('POST', '/layouts', {'room_id': room['id'], 'spot': 0, 'name': 'Alpha'}), 201)['layout']
    assert single['kind'] == 'cabinet'
    assert call('POST', f"/layouts/{single['id']}", {}).status_code == 400
    if young:
        _limit(db_session, world, 'other')
        db_session.query(UserLibraryAccess).filter_by(
            user_id=world['users']['other'].id, library_uuid=world['libs']['NES'].uuid).delete()
        db_session.commit()
    # Nothing is offered before its owner says so.
    assert _data(call('GET', '/shared', user='other'))['layouts'] == []
    assert call('POST', f"/shared/{kept['id']}", {}, user='other').status_code == 404
    assert call('PUT', f"/layouts/{kept['id']}", {'shared': True}, user='other').status_code == 404
    assert _data(call('PUT', f"/layouts/{kept['id']}", {'shared': True}))['layout']['shared'] is True
    offered = _data(call('GET', '/shared', user='other'))['layouts']
    assert [(item['id'], item['owner']) for item in offered] == [(kept['id'], world['users']['owner'].name)]
    copy = _data(call('POST', f"/shared/{kept['id']}", {}, user='other'), 201)['layout']
    built = _data(call('POST', f"/layouts/{copy['id']}", {}, user='other'))['room']
    first = built['cabinets'][0]
    other = db_session.query(User).filter_by(id=world['users']['other'].id).one()
    files = {row.id: row for row in db_session.query(ArcadeFile).filter_by(user_id=other.id)}
    assert first['side'] in files and first['side'] != picture
    assert arcade_files.path_of(files[first['side']]).is_file()
    # An age limit keeps clips out, and games they may not see stay behind.
    assert ('clip' in first) is not young and len(built['cabinets']) == (1 if young else 2)
    # A copy is their own: taking the original away changes nothing.
    _data(call('DELETE', f"/files/{picture}"))
    assert call('GET', f"/files/{first['side']}/content", user='other').status_code == 200
