"""The arcade room: which games fit a cabinet, and what a cabinet needs to start one."""
from __future__ import annotations

import os
from urllib.parse import quote

from .household_member import _call
from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict, require_game

PER_PAGE = 48


def _number(value, name: str, default: int, most: int) -> int:
    raw = str(value or default)
    if not raw.isascii() or not raw.isdigit() or len(raw) > 6 or int(raw) < 1:
        raise ApiFailure(f'{name} is a number from 1', 'bad_request')
    return min(int(raw), most)


def arcade_games(ctx: JsonContext):
    """Games the bundled player can run on a cabinet, for this member."""
    return list_games(ctx, ctx.user)


def list_games(ctx: JsonContext, owner):
    """The games of ``owner``'s halls. One the asker may not see leaves its place empty."""
    from sqlalchemy import func, select

    from oneirodex.models import Game
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.arcade_rooms import cabinet_games, game_cards
    from oneirodex.utils.arcade_sets import arcade_browser_ready

    kind = str(ctx.query.get('kind') or 'all')
    if kind not in ('all', 'arcade', 'console'):
        raise ApiFailure('kind is all, arcade or console', 'bad_request')
    page = _number(ctx.query.get('page'), 'page', 1, 100_000)
    per_page = _number(ctx.query.get('per_page'), 'per_page', 24, PER_PAGE)
    words = str(ctx.query.get('q') or '').strip()[:100]
    query = cabinet_games(owner, kind)
    if platform := str(ctx.query.get('platform') or ''):
        from oneirodex.models import Library
        from oneirodex.platform import LibraryPlatform

        if platform not in LibraryPlatform.__members__:
            raise ApiFailure('Unknown system', 'bad_request')
        query = query.where(Library.platform == LibraryPlatform[platform])
    if words:
        query = query.where(Game.name.icontains(words, autoescape=True))
    total = db.session.execute(
        select(func.count()).select_from(query.order_by(None).subquery())
    ).scalar_one()
    order = db.session.execute(
        query.with_only_columns(Game.uuid).order_by(func.lower(Game.name), Game.id)
        .limit(per_page).offset((page - 1) * per_page)
    ).scalars().all()
    cards = game_cards(ctx.user, order)
    return {
        'games': [cards.get(uuid) for uuid in order if uuid in cards or owner is not ctx.user],
        'total': total,
        'page': page,
        'pages': max(1, -(-total // per_page)),
        'player_ready': arcade_browser_ready(),
    }


def _refuse_when_out_of_time(user):
    from oneirodex.utils import play_limits

    out_of_time = play_limits.refusal(play_limits.status(user))
    if out_of_time:
        raise ApiFailure(out_of_time, 'forbidden')


def _set_path(ctx: JsonContext, game) -> str:
    from oneirodex.utils.arcade_sets import game_set_path
    from oneirodex.utils.security import get_allowed_base_directories, is_safe_path

    path = game_set_path(game.full_disk_path)
    if path is None:
        raise ApiFailure('This game has no .zip arcade set on the server', 'not_found')
    if not is_safe_path(path, get_allowed_base_directories(ctx.flask_app))[0]:
        raise ApiFailure('Access denied', 'forbidden')
    return path


def arcade_launch(ctx: JsonContext):
    """The engine and the files a player needs for one game."""
    from oneirodex.utils.arcade_sets import (
        ARCADE_CORES, allowed_companions, arcade_browser_ready, cabinet_core, is_arcade_platform,
    )
    from oneirodex.utils.play_url import library_platform_key
    from oneirodex.utils.security import get_allowed_base_directories

    game = require_game(ctx)
    if not arcade_browser_ready():
        raise ApiFailure('EmulatorJS is not installed or is switched off on this server', 'conflict')
    _refuse_when_out_of_time(ctx.user)
    platform = library_platform_key(game)
    answer = {'uuid': game.uuid, 'name': game.name, 'platform': platform, 'files': {}}
    if is_arcade_platform(platform):
        path = _set_path(ctx, game)
        base = f'/api/arcade/games/{game.uuid}/sets/'
        others = allowed_companions(ctx.user, path, get_allowed_base_directories(ctx.flask_app))
        return {
            **answer,
            'core': ARCADE_CORES[0],
            'cores': list(ARCADE_CORES),
            'game_url': base + quote(os.path.basename(path)),
            'files': {'/' + name: base + quote(name) for name in others},
        }
    core = cabinet_core(platform)
    if core is None:
        raise ApiFailure('This system does not run on a cabinet', 'bad_request')
    if ctx.query.get('gun') == '1':
        # The only engine that knows the PlayStation's light guns asks for the console's own system file.
        base = f'/api/arcade/games/{game.uuid}/firmware/'
        answer['files'] = {'/' + name: base + name for name in _gun_firmware(platform)}
    return {
        **answer, 'core': core, 'cores': [core],
        'game_url': f'/api/downloadrom/{game.uuid}?player=emulatorjs',
    }


def _gun_firmware(platform: str) -> list[str]:
    from oneirodex.utils.emulator_bios import BIOS_REQUIREMENTS, bios_root

    if platform != 'PSX':
        return []
    return [name for name in BIOS_REQUIREMENTS['mednafen_psx_hw'] if os.path.isfile(os.path.join(bios_root(), name))]


def _chunks(handle):
    with handle:
        while chunk := handle.read(256 * 1024):
            yield chunk


def arcade_set_file(ctx: JsonContext):
    """One set of a game, whole: its own file, or a parent or system set beside it."""
    from starlette.responses import Response, StreamingResponse

    from oneirodex.utils.arcade_sets import allowed_companions, is_arcade_platform
    from oneirodex.utils.play_url import library_platform_key
    from oneirodex.utils.security import get_allowed_base_directories, open_plain_file_within

    game = require_game(ctx)
    if not is_arcade_platform(library_platform_key(game)):
        raise ApiFailure('Not an arcade game', 'bad_request')
    _refuse_when_out_of_time(ctx.user)
    path = _set_path(ctx, game)
    name = ctx.path_params['name']
    if name != os.path.basename(path):
        others = allowed_companions(ctx.user, path, get_allowed_base_directories(ctx.flask_app))
        path = others.get(name)
        if path is None:
            raise ApiFailure('Set not found', 'not_found')
    try:
        handle = open_plain_file_within(os.path.dirname(path), path)
    except OSError:
        raise ApiFailure('Set not found', 'not_found') from None
    headers = {
        'Content-Length': str(os.fstat(handle.fileno()).st_size),
        'X-Content-Type-Options': 'nosniff',
    }
    if ctx.method == 'HEAD':
        handle.close()
        return Response(media_type='application/octet-stream', headers=headers)
    return StreamingResponse(_chunks(handle), media_type='application/octet-stream', headers=headers)


def arcade_firmware_file(ctx: JsonContext):
    from starlette.responses import StreamingResponse

    from oneirodex.utils.emulator_bios import bios_root
    from oneirodex.utils.play_url import library_platform_key
    from oneirodex.utils.security import open_plain_file_within

    game = require_game(ctx)
    _refuse_when_out_of_time(ctx.user)
    name = ctx.path_params['name']
    if name not in _gun_firmware(library_platform_key(game)):
        raise ApiFailure('File not found', 'not_found')
    try:
        handle = open_plain_file_within(bios_root(), os.path.join(bios_root(), name))
    except OSError:
        raise ApiFailure('File not found', 'not_found') from None
    return StreamingResponse(_chunks(handle), media_type='application/octet-stream', headers={
        'Content-Length': str(os.fstat(handle.fileno()).st_size), 'X-Content-Type-Options': 'nosniff',
    })


def arcade_scores(ctx: JsonContext):
    from oneirodex.utils import arcade_scores as store

    if ctx.method == 'POST':
        return _call(store.add, ctx.user, body_dict(ctx))
    return store.board(ctx.user)


def arcade_attract(ctx: JsonContext):
    """What a cabinet shows while nobody plays it: a clip somebody recorded, and pictures of the game."""
    from sqlalchemy import select

    from oneirodex.models import Image
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils import captures
    from oneirodex.utils.game_details_payload import _static_image_url, local_image_on_disk

    game = require_game(ctx)
    clips = captures.listing(ctx.user, game_uuid=game.uuid, kind='clip')['captures']
    pictures = db.session.execute(
        select(Image.url).where(Image.game_uuid == game.uuid, Image.image_type == 'screenshot',
                                Image.is_downloaded.is_(True)).order_by(Image.id).limit(12)
    ).scalars().all()
    return {
        'clip': f"/api/captures/{clips[0]['id']}/file" if clips else None,
        'pictures': [_static_image_url(url) for url in pictures if url and local_image_on_disk(url)][:6],
    }


def arcade_check(ctx: JsonContext):
    from oneirodex.utils import arcade_check as checker
    from oneirodex.utils.security import get_allowed_base_directories

    return {'checks': checker.check(ctx.user, require_game(ctx), get_allowed_base_directories(ctx.flask_app))}


def _change(fn, *args):
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.arcade_rooms import Changed

    try:
        return _call(fn, *args)
    except Changed:
        db.session.rollback()
        raise ApiFailure('This room was changed on another device. It has been loaded again.', 'conflict') from None


def arcade_rooms(ctx: JsonContext):
    from oneirodex.utils import arcade_rooms as store

    if ctx.method == 'POST':
        return {'room': _call(store.create, ctx.user, body_dict(ctx))}, 201
    return {'rooms': store.listing(ctx.user), 'most': store.MAX_ROOMS}


def arcade_room(ctx: JsonContext):
    from oneirodex.utils import arcade_rooms as store

    room_id = ctx.path_params['room_id']
    if ctx.method == 'DELETE':
        _call(store.remove, ctx.user, room_id)
        return {'removed': True}
    if ctx.method == 'PUT':
        return {'room': _change(store.update, ctx.user, room_id, body_dict(ctx))}
    return {'room': store.one(ctx.user, _call(store.find, ctx.user, room_id))}


def arcade_room_move(ctx: JsonContext):
    from oneirodex.utils import arcade_rooms as store

    return {'rooms': _call(store.move, ctx.user, ctx.path_params['room_id'], body_dict(ctx).get('step'))}


def arcade_systems(ctx: JsonContext):
    """The systems a console can be, with how many games this member has for each."""
    from sqlalchemy import func

    from oneirodex.models import Game, Library
    from oneirodex.platform import LibraryPlatform
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.arcade_rooms import cabinet_games
    from oneirodex.utils.arcade_things import HANDHELDS, console_platforms

    counts = {getattr(key, 'name', str(key)): count for key, count in db.session.execute(
        cabinet_games(ctx.user, 'console').with_only_columns(Library.platform, func.count(Game.id))
        .order_by(None).group_by(Library.platform)).all()}
    return {'systems': [
        {'platform': key, 'name': LibraryPlatform[key].value, 'games': counts.get(key, 0),
         'handheld': key in HANDHELDS}
        for key in sorted(console_platforms(), key=lambda key: (-counts.get(key, 0), LibraryPlatform[key].value))]}


def arcade_channels(ctx: JsonContext):
    from oneirodex.utils import arcade_rooms as store

    return {'channels': store.channels(ctx.user)}


def arcade_shared(ctx: JsonContext):
    from oneirodex.utils import arcade_rooms as store

    return {'layouts': store.shared_layouts(ctx.user)}


def arcade_shared_copy(ctx: JsonContext):
    from oneirodex.utils import arcade_rooms as store

    return {'layout': _call(store.copy_shared, ctx.user, ctx.path_params['layout_id'])}, 201


def arcade_layouts(ctx: JsonContext):
    from oneirodex.utils import arcade_rooms as store

    if ctx.method == 'POST':
        body = body_dict(ctx)
        room_id = body.get('room_id')
        if type(room_id) is not int:
            raise ApiFailure('Choose a room', 'bad_request')
        return {'layout': _call(store.keep_layout, ctx.user, room_id, body)}, 201
    return {'layouts': store.layouts(ctx.user)}


def arcade_layout(ctx: JsonContext):
    from oneirodex.utils import arcade_rooms as store

    layout_id = ctx.path_params['layout_id']
    if ctx.method == 'DELETE':
        _call(store.drop_layout, ctx.user, layout_id)
        return {'removed': True}
    if ctx.method == 'PUT':
        return {'layout': _call(store.share_layout, ctx.user, layout_id, body_dict(ctx).get('shared') is True)}
    return {'room': _change(store.use_layout, ctx.user, layout_id, body_dict(ctx))}


def arcade_files(ctx: JsonContext):
    from oneirodex.utils import arcade_files as store

    if ctx.method == 'POST':
        return {'file': _call(store.add, ctx.user, str(ctx.query.get('name') or ''), ctx.body or b'')}, 201
    return {'files': store.mine(ctx.user)}


def arcade_file_part(ctx: JsonContext):
    """One piece of a large file. The last one says what it was: a file, or a cabinet pack."""
    from oneirodex.utils import arcade_files as store

    at = str(ctx.query.get('at') or '0')
    if not at.isascii() or not at.isdigit() or len(at) > 12:
        raise ApiFailure('at says how much of the file is there already', 'bad_request')
    path = _call(store.add_part, ctx.user, str(ctx.query.get('upload') or ''), int(at), ctx.body or b'')
    done = ctx.query.get('done')
    if done == 'pack':
        return {'pack': _call(store.open_pack, ctx.user, path)}, 201
    if done == 'file':
        return {'file': _call(store.finish, ctx.user, str(ctx.query.get('name') or ''), path)}, 201
    return {'have': int(at) + len(ctx.body or b'')}


def arcade_file(ctx: JsonContext):
    from oneirodex.utils import arcade_files as store

    file_id = ctx.path_params['file_id']
    if ctx.method == 'DELETE':
        _call(store.remove, ctx.user, file_id)
        return {'removed': True}
    return {'file': _call(store.rename, ctx.user, file_id, body_dict(ctx).get('title'))}


def arcade_file_content(ctx: JsonContext):
    from starlette.responses import FileResponse

    from oneirodex.utils import arcade_files as store

    row = _call(store.to_show, ctx.user, ctx.path_params['file_id'])
    path = store.path_of(row)
    if not path.is_file():
        raise ApiFailure('The file is missing on the server', 'not_found')
    return FileResponse(path, media_type=row.media_type,
                        headers={'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff'})


def register_arcade_routes(routes: JsonRoutes):
    from oneirodex.utils.arcade_files import MAX_BYTES, PART_BYTES

    routes.add('/api/arcade/games', ['GET'], arcade_games)
    routes.add('/api/arcade/games/{game_uuid}/launch', ['GET'], arcade_launch)
    routes.add('/api/arcade/games/{game_uuid}/sets/{name}', ['GET'], arcade_set_file)
    routes.add('/api/arcade/games/{game_uuid}/firmware/{name}', ['GET'], arcade_firmware_file)
    routes.add('/api/arcade/scores', ['GET', 'POST'], arcade_scores, max_body=1024)
    routes.add('/api/arcade/games/{game_uuid}/attract', ['GET'], arcade_attract)
    routes.add('/api/arcade/games/{game_uuid}/check', ['GET'], arcade_check)
    routes.add('/api/arcade/rooms', ['GET', 'POST'], arcade_rooms, max_body=4096)
    routes.add('/api/arcade/rooms/{room_id:int}', ['GET', 'PUT', 'DELETE'], arcade_room, max_body=65_536)
    routes.add('/api/arcade/rooms/{room_id:int}/move', ['POST'], arcade_room_move, max_body=64)
    routes.add('/api/arcade/systems', ['GET'], arcade_systems)
    routes.add('/api/arcade/layouts', ['GET', 'POST'], arcade_layouts, max_body=131_072)
    routes.add('/api/arcade/layouts/{layout_id:int}', ['POST', 'PUT', 'DELETE'], arcade_layout, max_body=256)
    routes.add('/api/arcade/shared', ['GET'], arcade_shared)
    routes.add('/api/arcade/shared/{layout_id:int}', ['POST'], arcade_shared_copy, max_body=64)
    routes.add('/api/arcade/channels', ['GET'], arcade_channels)
    routes.add('/api/arcade/files', ['GET', 'POST'], arcade_files, max_body=MAX_BYTES, raw_body=True)
    routes.add('/api/arcade/files/parts', ['POST'], arcade_file_part, max_body=PART_BYTES, raw_body=True)
    routes.add('/api/arcade/files/{file_id:int}', ['PUT', 'DELETE'], arcade_file, max_body=1024)
    routes.add('/api/arcade/files/{file_id:int}/content', ['GET'], arcade_file_content)
