"""The arcade room: which games fit a cabinet, and what a cabinet needs to start one."""
from __future__ import annotations

import os
from urllib.parse import quote

from .json_routes import ApiFailure, JsonContext, JsonRoutes, require_game

PER_PAGE = 48


def _number(value, name: str, default: int, most: int) -> int:
    raw = str(value or default)
    if not raw.isascii() or not raw.isdigit() or len(raw) > 6 or int(raw) < 1:
        raise ApiFailure(f'{name} is a number from 1', 'bad_request')
    return min(int(raw), most)


def _cabinet_platforms(kind: str) -> list:
    from oneirodex.platform import LibraryPlatform
    from oneirodex.utils.arcade_sets import ARCADE_PLATFORMS
    from oneirodex.utils.emulatorjs import EJS_CORE_BY_PLATFORM

    consoles = [key for key in EJS_CORE_BY_PLATFORM if key not in ARCADE_PLATFORMS]
    keys = {'arcade': list(ARCADE_PLATFORMS), 'console': consoles}.get(kind)
    return [LibraryPlatform[key] for key in (keys or [*ARCADE_PLATFORMS, *consoles])]


def arcade_games(ctx: JsonContext):
    """Games the bundled player can run on a cabinet, for this member."""
    from sqlalchemy import func, select
    from sqlalchemy.orm import joinedload

    from oneirodex.models import Game, Image, Library
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.arcade_sets import arcade_browser_ready
    from oneirodex.utils.library_acl import apply_game_access_filters
    from oneirodex.utils.play_url import library_platform_key
    from oneirodex.utils.vr_catalog import cover_url_for_game

    kind = str(ctx.query.get('kind') or 'all')
    if kind not in ('all', 'arcade', 'console'):
        raise ApiFailure('kind is all, arcade or console', 'bad_request')
    page = _number(ctx.query.get('page'), 'page', 1, 100_000)
    per_page = _number(ctx.query.get('per_page'), 'per_page', 24, PER_PAGE)
    words = str(ctx.query.get('q') or '').strip()[:100]
    query = (
        select(Game).join(Library, Library.uuid == Game.library_uuid)
        .where(Library.platform.in_(_cabinet_platforms(kind)), Game.full_disk_path.isnot(None))
    )
    if words:
        query = query.where(Game.name.icontains(words, autoescape=True))
    query = apply_game_access_filters(query, ctx.user)
    total = db.session.execute(
        select(func.count()).select_from(query.order_by(None).subquery())
    ).scalar_one()
    rows = db.session.execute(
        query.options(joinedload(Game.library)).order_by(func.lower(Game.name), Game.id)
        .limit(per_page).offset((page - 1) * per_page)
    ).scalars().unique().all()
    return {
        'games': [{
            'uuid': game.uuid,
            'name': game.name,
            'platform': library_platform_key(game),
            'cover_url': cover_url_for_game(game, db.session, Game, Image),
        } for game in rows],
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
        ARCADE_CORES, allowed_companions, arcade_browser_ready, is_arcade_platform,
    )
    from oneirodex.utils.emulatorjs import emulatorjs_core_for_platform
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
    core = emulatorjs_core_for_platform(platform)
    if core is None:
        raise ApiFailure('This system does not run on a cabinet', 'bad_request')
    return {
        **answer, 'core': core, 'cores': [core],
        'game_url': f'/api/downloadrom/{game.uuid}?player=emulatorjs',
    }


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


def register_arcade_routes(routes: JsonRoutes):
    routes.add('/api/arcade/games', ['GET'], arcade_games)
    routes.add('/api/arcade/games/{game_uuid}/launch', ['GET'], arcade_launch)
    routes.add('/api/arcade/games/{game_uuid}/sets/{name}', ['GET'], arcade_set_file)
