"""EPUB books, comics and bookmarks in the reader, and a member's own 3D room."""

import io
import zipfile
from uuid import uuid4

import pytest

from oneirodex.models import Game, Library, User, UserFriendship, user_game_status
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import guide_books
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

PNG = b'\x89PNG\r\n\x1a\n' + b'0' * 20
CONTAINER = ('<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>'
             '<rootfile full-path="OPS/book.opf"/></rootfiles></container>')
PACKAGE = '''<package xmlns="http://www.idpf.org/2007/opf"><manifest>
<item id="nav" href="nav.xhtml" properties="nav"/><item id="a" href="text/one.xhtml"/>
<item id="b" href="text/two.xhtml"/><item id="gone" href="text/gone.xhtml"/></manifest>
<spine><itemref idref="a"/><itemref idref="b"/><itemref idref="gone"/></spine></package>'''
NAV = '<html xmlns="http://www.w3.org/1999/xhtml"><nav><a href="text/one.xhtml">The  docks</a></nav></html>'
ONE = '''<html><head><title>No</title><style>p{}</style></head><body onload="bad()"><section id="top">
<h1 class="x" onclick="bad()">Docks</h1><p>Go <b>left</b> &lt;now&gt; <a href="two.xhtml#key">see</a>
<a href="javascript:bad()">bad</a> <a href="https://example.org/x">out</a></p><script>bad()</script>
<img src="../pics/map.png" alt="Map" onerror="bad()"/><img src="https://example.org/t.png"/>
<svg><image xlink:href="../pics/map.png"/></svg><iframe src="x">bad</iframe></section></body></html>'''


def _zip(files):
    data = io.BytesIO()
    with zipfile.ZipFile(data, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, text in files.items():
            archive.writestr(name, text)
    return data.getvalue()


def _book(**changed):
    files = {'mimetype': 'application/epub+zip', 'META-INF/container.xml': CONTAINER, 'OPS/book.opf': PACKAGE,
             'OPS/nav.xhtml': NAV, 'OPS/text/one.xhtml': ONE, 'OPS/text/two.xhtml': '<p id="key">Two</p>',
             'OPS/pics/map.png': PNG}
    return _zip({**files, **changed})


def _user(db_session, role='user'):
    uid = str(uuid4())
    row = User(name=f'rr_{uid[:8]}', email=f'rr_{uid[:8]}@example.com', role=role, user_id=uid, state=True)
    row.set_password('reader-rooms-test-password')
    db_session.add(row)
    db_session.flush()
    return row


@pytest.fixture
def world(db_session, tmp_path, monkeypatch):
    monkeypatch.setattr('oneirodex.utils.library_paths.library_dir', lambda *_: str(tmp_path / 'library'))
    lib = Library(name=f'RR_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(lib)
    db_session.flush()
    users = {'owner': _user(db_session), 'friend': _user(db_session), 'stranger': _user(db_session),
             'keeper': _user(db_session, 'librarian')}
    games = [Game(uuid=str(uuid4()), name=name, library_uuid=lib.uuid, full_disk_path=f'/x/{uuid4()}')
             for name in ('Done', 'Open')]
    db_session.add_all(games)
    db_session.flush()
    db_session.execute(user_game_status.insert().values(
        user_id=users['owner'].id, game_uuid=games[0].uuid, status='completed'))
    db_session.commit()
    return JsonRoutesClient(build_harvest_member_routes, users), users, games


def _add(client, game, name, data):
    return client.request('POST', f'/api/games/{game.uuid}/guides?name={name}', as_user='keeper', content=data)


def test_a_book_is_read_as_plain_elements_only(world):
    client, _users, (game, _) = world
    guide = _add(client, game, 'Harbor_guide.epub', _book()).json()['guide']
    assert (guide['title'], guide['kind']) == ('Harbor guide', 'epub')
    base = f'/api/games/{game.uuid}/guides/{guide["id"]}'
    assert client.request('GET', f'{base}/book', as_user='owner').json()['chapters'] == ['The docks', 'Part 2']

    content = client.request('GET', f'{base}/book/0', as_user='owner').json()['content']
    nodes = []

    def walk(items):
        for item in items:
            nodes.append(item)
            if isinstance(item, list):
                walk(item[2])

    walk(content)
    text = ''.join(node for node in nodes if isinstance(node, str))
    assert 'bad()' not in text and 'No' not in text and 'Go left <now> see' in ' '.join(text.split())
    elements = [node for node in nodes if isinstance(node, list)]
    assert {node[0] for node in elements} == {'span', 'h1', 'p', 'b', 'a', 'img'}
    assert ['span', {'anchor': 'top'}, []] in elements
    assert [node[1] for node in elements if node[0] == 'a'] == [
        {'to': 1, 'id': 'key'}, None, {'href': 'https://example.org/x'}]
    # Only pictures inside the book: a remote one would tell its server who reads.
    assert [node[1]['src'] for node in elements if node[0] == 'img'] == ['OPS/pics/map.png', 'OPS/pics/map.png']

    shown = client.request('GET', f'{base}/picture?name=OPS/pics/map.png', as_user='owner')
    assert shown.content == PNG and shown.headers['content-type'] == 'image/png'
    for name in ('OPS/book.opf', '../../etc/passwd', 'OPS/pics/none.png'):
        assert client.request('GET', f'{base}/picture?name={name}', as_user='owner').status_code == 404
    assert client.request('GET', f'{base}/book/2', as_user='owner').status_code == 404
    assert client.request('GET', f'{base}/text', as_user='owner').status_code == 400
    # Chapters count from 0, with how far down after the point.
    assert client.request('PUT', f'{base}/place', as_user='owner', json={'place': 1.25}).json()['place'] == 1.25


def test_damaged_and_hostile_books_are_refused(world):
    client, _users, (game, _) = world
    bomb = '<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]><container>&b;</container>'
    for data in (_book(**{'META-INF/container.xml': bomb}), _book(**{'OPS/book.opf': '<package/>'}),
                 b'PK\x03\x04broken', _zip({'readme.doc': 'x'})):
        assert _add(client, game, 'x.epub', data).status_code == 400


def test_a_part_that_lies_about_its_size_is_cut_off(tmp_path, monkeypatch):
    monkeypatch.setattr(guide_books, 'MAX_PICTURE', 1000)
    path = tmp_path / 'x.cbz'
    path.write_bytes(_zip({'1.png': b'0' * 5000}))
    with pytest.raises(guide_books.BookError):
        guide_books.picture(path, '1.png')


def test_a_comic_opens_in_page_order_and_keeps_bookmarks(world):
    client, _users, (game, _) = world
    files = {'p10.png': PNG, 'p2.png': PNG, 'p1.jpg': PNG, 'notes.txt': 'x', '__MACOSX/p1.jpg': PNG}
    guide = _add(client, game, 'Manual.cbz', _zip(files)).json()['guide']
    base = f'/api/games/{game.uuid}/guides/{guide["id"]}'
    assert client.request('GET', f'{base}/book', as_user='owner').json()['pages'] == ['p1.jpg', 'p2.png', 'p10.png']
    marks = [{'place': 3, 'label': '  Boss   map '}, {'place': 1}]
    kept = client.request('PUT', f'{base}/bookmarks', as_user='owner', json={'bookmarks': marks}).json()['bookmarks']
    assert kept == [{'place': 1, 'label': ''}, {'place': 3, 'label': 'Boss map'}]
    # A bookmark does not move the place, and the place does not drop the bookmarks.
    client.request('PUT', f'{base}/place', as_user='owner', json={'place': 2})
    listed = f'/api/games/{game.uuid}/guides'
    row = client.request('GET', listed, as_user='owner').json()['guides'][0]
    assert (row['place'], row['bookmarks']) == (2, kept)
    assert client.request('GET', listed, as_user='friend').json()['guides'][0]['bookmarks'] == []
    assert client.request('PUT', f'{base}/bookmarks', as_user='owner', json={'bookmarks': [{}]}).status_code == 400


def test_a_room_is_arranged_and_opened_to_friends_only(world, db_session, monkeypatch):
    client, users, (done, still_open) = world
    first = client.request('GET', '/api/me/room', as_user='owner').json()
    assert first['room'] == {'theme': '', 'open_to_friends': False, 'pieces': []}
    assert [game['uuid'] for game in first['finished']] == [done.uuid]

    figure = {'kind': 'figure', 'x': 1.234, 'z': 99, 'turn': 45, 'game_uuid': done.uuid}
    body = {'theme': 'greenhouse', 'pieces': [figure, {'kind': 'plant', 'x': -9, 'z': 0}], 'open_to_friends': False}
    room = client.request('PUT', '/api/me/room', as_user='owner', json=body).json()['room']
    assert [(piece['x'], piece['z']) for piece in room['pieces']] == [(1.23, 3.9), (-4.4, 0)]
    assert room['pieces'][0]['game']['name'] == 'Done'
    for bad in ({**figure, 'game_uuid': still_open.uuid}, {**figure, 'game_uuid': 'x'}, {'kind': 'tank', 'x': 0, 'z': 0},
                {'kind': 'plant', 'x': 'left', 'z': 0}):
        assert client.request('PUT', '/api/me/room', as_user='owner', json={'pieces': [bad]}).status_code == 400

    db_session.add(UserFriendship(user_id=users['owner'].id, friend_user_id=users['friend'].id, status='accepted'))
    db_session.commit()
    visit = f'/api/members/{users["owner"].id}/room'
    assert client.request('GET', visit, as_user='friend').status_code == 404
    client.request('PUT', '/api/me/room', as_user='owner', json={**body, 'open_to_friends': True})
    seen = client.request('GET', visit, as_user='friend').json()['room']
    assert (seen['theme'], len(seen['pieces'])) == ('greenhouse', 2)
    assert client.request('GET', visit, as_user='stranger').status_code == 404
    assert [row['id'] for row in client.request('GET', '/api/me/room', as_user='friend').json()['friends']] == [
        users['owner'].id]

    # A game the visitor may not see leaves its figure without a name.
    monkeypatch.setattr('oneirodex.utils.library_acl.allowed_library_uuids', lambda user: set())
    hidden = client.request('GET', visit, as_user='friend').json()['room']['pieces'][0]
    assert (hidden['kind'], hidden['game']) == ('figure', None)
