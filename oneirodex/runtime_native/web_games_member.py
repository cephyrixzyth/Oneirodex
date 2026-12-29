"""Page and Flash games from the library, opened in a sandboxed frame."""
from __future__ import annotations

import re
import zipfile

from .household_member import _call
from .json_routes import ApiFailure, JsonContext, JsonRoutes, require_game

#: A frame without an origin may read these: the ticket in the address is the key.
_HEADERS = {'Access-Control-Allow-Origin': '*', 'Cache-Control': 'private, max-age=3600',
            'Permissions-Policy': 'gamepad=*, fullscreen=*, autoplay=*', 'Referrer-Policy': 'no-referrer'}
_WHOLE = 64 * 1024 * 1024
_STEP = 256 * 1024

_FLASH_PAGE = """<!doctype html><html><head><meta charset="utf-8"><title>Flash</title>
<script src="{player}/storage.js"></script>
<script>window.RufflePlayer = {{config: {{publicPath: "{player}/", autoplay: "on", unmuteOverlay: "visible",
 allowScriptAccess: false, allowNetworking: "internal", openUrlMode: "deny", contextMenu: "on",
 warnOnUnsupportedContent: true, letterbox: "on", splashScreen: false}}}};</script>
<script src="{player}/ruffle.js"></script>
<style>html,body{{margin:0;height:100%;background:#000;overflow:hidden}}#game{{width:100%;height:100%;display:block}}</style>
</head><body><script src="{player}/flash.js" data-movie="{movie}"></script></body></html>"""


def _secret(ctx: JsonContext):
    return ctx.flask_app.config['SECRET_KEY']


def open_game(ctx: JsonContext):
    """Where the game's first page is, for the member who asked."""
    from urllib.parse import quote

    from oneirodex.utils import web_games

    game = require_game(ctx)
    found = web_games.look(game)
    if found is None:
        raise ApiFailure('This game cannot be played as a web page', 'not_found')
    base = f'/api/web-games/{web_games.ticket(ctx.user, game, _secret(ctx))}/'
    entry = f'{web_games.PLAYER}/flash.html' if found.kind == 'flash' else quote(found.entry)
    return {'name': game.name, 'kind': found.kind, 'url': base + entry}


def _opened(ctx: JsonContext):
    from sqlalchemy import select

    from oneirodex.models import Game, User
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils import web_games
    from oneirodex.utils.library_acl import user_can_access_game

    game_uuid, user_id = _call(web_games.read_ticket, ctx.path_params['ticket'], _secret(ctx))
    user = db.session.get(User, user_id)
    game = db.session.execute(select(Game).filter_by(uuid=game_uuid)).scalars().first()
    if user is None or not user.is_active or game is None or not user_can_access_game(user, game):
        raise ApiFailure('Game not found', 'not_found')
    found = web_games.look(game)
    if found is None:
        raise ApiFailure('Game not found', 'not_found')
    return found


def _ranged(ctx: JsonContext, data: bytes, headers: dict):
    from starlette.responses import Response

    asked = re.fullmatch(r'bytes=(\d*)-(\d*)', ctx.request.headers.get('range') or '')
    headers = {**headers, 'Accept-Ranges': 'bytes'}
    if not asked or asked.groups() == ('', ''):
        return Response(data, headers=headers)
    first, last = asked.groups()
    start = int(first) if first else max(0, len(data) - int(last))
    end = min(int(last), len(data) - 1) if first and last else len(data) - 1
    if start > end:
        return Response(b'', status_code=416, headers={**headers, 'Content-Range': f'bytes */{len(data)}'})
    return Response(data[start:end + 1], status_code=206,
                    headers={**headers, 'Content-Range': f'bytes {start}-{end}/{len(data)}'})


def _from_zip(archive: str, name: str):
    with zipfile.ZipFile(archive) as opened, opened.open(name) as part:
        while step := part.read(_STEP):
            yield step


def _player_file(ctx: JsonContext, found, name: str):
    from html import escape
    from urllib.parse import quote

    from starlette.responses import FileResponse, Response

    from oneirodex.utils import web_games

    base = f'/api/web-games/{ctx.path_params["ticket"]}'
    if name == 'storage.js':
        return FileResponse(web_games.STORAGE, media_type='text/javascript', headers=_HEADERS)
    if found.kind != 'flash':
        raise ApiFailure('File not found', 'not_found')
    if name == 'flash.html':
        page = _FLASH_PAGE.format(player=f'{base}/{web_games.PLAYER}', movie=escape(f'{base}/{quote(found.entry)}'))
        return Response(page, media_type='text/html', headers={**_HEADERS, 'Content-Security-Policy': web_games.POLICY})
    if name == 'flash.js':
        return FileResponse(web_games.STORAGE.with_name('od_web_flash.js'), media_type='text/javascript',
                            headers=_HEADERS)
    path = web_games.RUFFLE / name
    if not re.fullmatch(r'[\w.-]+\.(js|wasm)', name) or not path.is_file():
        raise ApiFailure('File not found', 'not_found')
    return FileResponse(path, media_type=web_games.media_of(name)[0], headers=_HEADERS)


def game_file(ctx: JsonContext):
    from starlette.responses import FileResponse, StreamingResponse

    from oneirodex.utils import web_games
    from oneirodex.utils.security import get_allowed_base_directories, is_safe_path

    found = _opened(ctx)
    name = _call(web_games.clean, ctx.path_params['path'])
    if name.startswith(f'{web_games.PLAYER}/'):
        return _player_file(ctx, found, name.split('/', 1)[1])
    if not is_safe_path(found.source, get_allowed_base_directories(ctx.flask_app))[0]:
        raise ApiFailure('File not found', 'not_found')
    media, encoding = web_games.media_of(name)
    headers = {**_HEADERS, 'Content-Type': media}
    if encoding:
        headers['Content-Encoding'] = encoding
    # Every file carries it: an SVG or XML of the game is a page too when it is opened.
    headers['Content-Security-Policy'] = web_games.POLICY
    is_page = media == 'text/html'

    if not found.source.lower().endswith('.zip'):
        path = _call(web_games.disk_file, found, name)
        if is_page and path.stat().st_size <= _WHOLE:
            return _page(ctx, path.read_bytes(), headers)
        return FileResponse(path, headers=headers)
    inner = web_games.zip_names(found.source).get(name.lower())
    if inner is None:
        raise ApiFailure('File not found', 'not_found')
    try:
        with zipfile.ZipFile(found.source) as archive:
            info = archive.getinfo(inner)
            if info.flag_bits & 1 or info.file_size > web_games.MAX_FILE:
                raise ApiFailure('This file cannot be read from the archive', 'not_found')
            data = archive.read(info) if info.file_size <= _WHOLE else None
    except (OSError, zipfile.BadZipFile, NotImplementedError, RuntimeError):
        raise ApiFailure('This file cannot be read from the archive', 'not_found') from None
    if data is None:
        return StreamingResponse(_from_zip(found.source, inner), headers=headers)
    return _page(ctx, data, headers) if is_page else _ranged(ctx, data, headers)


def _page(ctx: JsonContext, page: bytes, headers: dict):
    from starlette.responses import Response

    from oneirodex.utils import web_games

    script = f'/api/web-games/{ctx.path_params["ticket"]}/{web_games.PLAYER}/storage.js'
    return Response(web_games.with_storage(page, script), headers=headers)


def register_web_game_routes(routes: JsonRoutes) -> None:
    routes.add('/api/games/{game_uuid}/web-game', ['GET'], open_game)
    routes.add('/api/web-games/{ticket}/{path:path}', ['GET'], game_file, anonymous=True, no_store=False)
