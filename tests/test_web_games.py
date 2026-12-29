"""Page and Flash games: what counts as one, who gets the files, and how they are fenced in."""
from __future__ import annotations

import zipfile
from types import SimpleNamespace
from uuid import uuid4

import pytest

from oneirodex.models import Game, Library, User
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import play_url, web_games
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

PAGE = b'<!DOCTYPE html><html><HEAD lang="en"><script src="a.js"></script></head></html>'


@pytest.fixture(autouse=True)
def turned_on(monkeypatch, tmp_path):
    monkeypatch.setenv('ENABLE_WEB_GAMES', 'true')
    player = tmp_path / 'ruffle'
    player.mkdir()
    (player / 'ruffle.js').write_text('//')
    monkeypatch.setattr(web_games, 'RUFFLE', player)
    monkeypatch.setattr('oneirodex.utils.security.is_safe_path', lambda *_args: (True, None))


@pytest.fixture
def world(db_session, tmp_path):
    uid = str(uuid4())
    user = User(name=f'web_{uid[:8]}', email=f'{uid[:8]}@example.com', role='user', user_id=uid, state=True)
    user.set_password('web-games-password')
    library = Library(name=f'PC {uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add_all([user, library])
    db_session.flush()

    def add(path):
        game = Game(uuid=str(uuid4()), name=f'Game {uuid4().hex[:6]}', library_uuid=library.uuid, full_disk_path=str(path))
        db_session.add(game)
        db_session.commit()
        return game

    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, {'player': user})

    def get(path, *, as_user='player', headers=None):
        return client.request('GET', path, as_user=as_user, headers=headers)

    return SimpleNamespace(get=get, add=add, library=library, folder=tmp_path, user=user)


def _tree(root, *names, content=PAGE):
    for name in names:
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
    return root


@pytest.mark.parametrize('names, expected', [
    (['index.html', 'js/game.js'], ('page', 'index.html')),
    (['My Game/Index.HTM', 'My Game/data/a.js', '__MACOSX/x'], ('page', 'My Game/Index.HTM')),
    (['Game.exe', 'index.html'], None),
    (['Game.exe', 'www/index.html'], ('page', 'www/index.html')),
    (['Bin/Game.exe', 'Bin/index.html'], None),
    (['fun.swf', 'readme.txt'], ('flash', 'fun.swf')),
    (['a.swf', 'b.swf'], None),
    (['manual/index.html', 'data/x.bin'], None),
    (['setup.bin'], None),
])
def test_what_counts_as_a_page_game(names, expected):
    assert web_games._pick(names) == expected


def test_lists_go_by_the_name_and_the_game_page_looks_inside(world, monkeypatch):
    add, library, tmp_path = world.add, world.library, world.folder
    folder = add(_tree(tmp_path / 'folder', 'index.html'))
    movie = add(_tree(tmp_path, 'fun.swf') / 'fun.swf')
    assert play_url.browse_play_fields(folder)['can_play_in_browser'] is False
    fields = play_url.browse_play_fields(folder, look_inside=True)
    assert fields['play_url'] == f'/static/webgame.html?guid={folder.uuid}' and fields['browser_readiness']['available']
    assert play_url.browse_play_fields(movie)['web_game'] == 'flash'
    monkeypatch.setattr(web_games, 'RUFFLE', tmp_path / 'none')
    assert web_games.look(movie) is None
    library.platform = LibraryPlatform.PCDOS
    assert web_games.look(folder) is None
    library.platform = LibraryPlatform.PCWIN
    monkeypatch.delenv('ENABLE_WEB_GAMES')
    assert web_games.look(folder) is None


def test_a_folder_is_served_in_a_sandbox_and_nothing_beside_it(world):
    get, add, tmp_path = world.get, world.add, world.folder
    (tmp_path / 'secret.txt').write_text('no')
    root = _tree(tmp_path / 'folder', 'index.html', 'Img/Hero.PNG')
    (root / 'out.txt').symlink_to(tmp_path / 'secret.txt')
    opened = get(f'/api/games/{add(root).uuid}/web-game').json()
    page = get(opened['url'])
    assert page.status_code == 200 and page.headers['content-type'].startswith('text/html')
    assert page.headers['content-security-policy'].startswith('sandbox allow-scripts ')
    assert 'allow-same-origin' not in page.headers['content-security-policy']
    assert page.text.index('/.player/storage.js') < page.text.index('a.js')
    base = opened['url'].rsplit('/', 1)[0]
    assert get(f'{base}/img/hero.png').headers['content-type'] == 'image/png'
    assert get(f'{base}/.player/storage.js').status_code == 200
    for path in ('out.txt', '..%2Fsecret.txt', 'none.txt', '.player/ruffle.js'):
        assert get(f'{base}/{path}').status_code == 404, path


def test_the_address_alone_opens_the_files_and_only_while_the_member_may(world, db_session):
    get, add, tmp_path = world.get, world.add, world.folder
    game = add(_tree(tmp_path / 'folder', 'index.html'))
    url = get(f'/api/games/{game.uuid}/web-game').json()['url']
    assert get(url, as_user=None).status_code == 200
    assert get(url.replace('/web-games/t', '/web-games/tx')).status_code == 404
    world.user.state = False
    db_session.commit()
    assert get(url, as_user=None).status_code == 404


def test_a_zip_is_read_in_place_with_ranges_and_packed_files(world):
    get, add, tmp_path = world.get, world.add, world.folder
    archive = tmp_path / 'game.zip'
    with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as opened:
        opened.writestr('My Game/index.html', PAGE)
        opened.writestr('My Game/Sound.ogg', b'0123456789')
        opened.writestr('My Game/Build/a.wasm.br', b'packed')
    base = get(f'/api/games/{add(archive).uuid}/web-game').json()['url'].rsplit('/', 1)[0]
    part = get(f'{base}/sound.ogg', headers={'Range': 'bytes=2-4'})
    assert (part.status_code, part.content, part.headers['content-range']) == (206, b'234', 'bytes 2-4/10')
    assert get(f'{base}/sound.ogg', headers={'Range': 'bytes=-3'}).content == b'789'
    assert get(f'{base}/sound.ogg', headers={'Range': 'bytes=50-'}).status_code == 416
    assert web_games.media_of('Build/a.wasm.br') == ('application/wasm', 'br')
    assert web_games.media_of('data/save.gz') [1] is None


def test_a_flash_file_beside_others_opens_only_itself(world):
    get, add, tmp_path = world.get, world.add, world.folder
    _tree(tmp_path, 'Fun & Games.swf', 'other.swf', 'Fun & Games/level.xml', content=b'x')
    opened = get(f'/api/games/{add(tmp_path / "Fun & Games.swf").uuid}/web-game').json()
    page = get(opened['url'])
    assert page.headers['content-security-policy'].startswith('sandbox ')
    assert '/Fun%20%26%20Games.swf' in page.text and 'allowScriptAccess: false' in page.text
    base = opened['url'].split('/.player/')[0]
    assert get(f'{base}/Fun%20%26%20Games.swf').content == b'x'
    assert get(f'{base}/fun%20%26%20games/level.xml').status_code == 200
    assert get(f'{base}/other.swf').status_code == 404
    assert get(f'{base}/.player/ruffle.js').status_code == 200
