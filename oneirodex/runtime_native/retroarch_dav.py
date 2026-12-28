"""WebDAV endpoint for RetroArch's Cloud Sync, and the member pages around it.

``/api/retroarch/`` answers the few methods RetroArch uses: OPTIONS, GET, PUT,
MKCOL, MOVE (its "backup" delete) and DELETE. It signs in with HTTP Basic and a
device password, never an account password and never a session cookie, so there
is no cross-site request to guard against.

The JSON side is registered on the harvest routes (see ``harvest_member``):

    GET/POST /api/me/retroarch                  status; {"name"} makes a device password
    POST     /api/me/retroarch/files/{id}       {"keep"} or {"restore": version}
    GET      /api/games/{uuid}/save-timeline
    GET/POST /api/games/{uuid}/playthroughs     POST {"name"} starts one
    PUT/DELETE /api/games/{uuid}/playthroughs/{id}
    POST     /api/games/{uuid}/save-convert     a save file (or nothing) -> its other forms
    GET      /api/me/memory-cards
    GET      /api/me/memory-cards/{id}/{index}  one save as a file
"""
from __future__ import annotations

import base64
from contextlib import nullcontext
from urllib.parse import unquote, urlsplit

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import Response

from .bounded_request_body import BODY_TOO_LARGE, read_bounded_body
from .json_routes import ApiFailure, JsonContext, body_dict, require_game

BASE = '/api/retroarch/'
METHODS = ['OPTIONS', 'GET', 'HEAD', 'PUT', 'DELETE', 'MKCOL', 'MOVE']


def _credentials(request) -> str | None:
    scheme, _, value = (request.headers.get('authorization') or '').partition(' ')
    if scheme.lower() != 'basic':
        return None
    try:
        return base64.b64decode(value.strip(), validate=True).decode('utf-8').partition(':')[2]
    except (ValueError, UnicodeDecodeError):
        return None


def _answer(status: int, body: bytes = b'', **headers) -> Response:
    # RetroArch saves the body of a 404 as if it were the file, so errors carry none.
    return Response(body, status_code=status, media_type='application/octet-stream', headers={
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        **{key.replace('_', '-'): value for key, value in headers.items()},
    })


def _serve(flask_app, request, path: str, body) -> Response:
    from oneirodex.utils import login_rate_limit as limiter
    from oneirodex.utils import retroarch_sync as sync
    from oneirodex.utils.trusted_proxy import forwarded_client_ip

    key = limiter.auth_endpoint_key('retroarch_sync', forwarded_client_ip(request, flask_app.config))
    if limiter.is_rate_limited(key):
        return _answer(429, Retry_After=str(limiter.retry_after_seconds(key)))
    password = _credentials(request)
    user, token = sync.member_for_password(password) if password else (None, None)
    if user is None:
        if password:
            limiter.record_failure(key)
        return _answer(401, WWW_Authenticate='Basic realm="Oneirodex"')

    method, device = request.method.upper(), token.name
    try:
        if method == 'OPTIONS':
            return _answer(200, DAV='1', Allow=', '.join(METHODS))
        if method in ('GET', 'HEAD'):
            data = sync.manifest(user) if path == sync.MANIFEST else sync.read(user, path)
            response = _answer(200, data)
            if method == 'HEAD':
                response.body = b''
            return response
        if method == 'PUT':
            if path == sync.MANIFEST:
                return _answer(204)  # the server keeps its own list
            if body is BODY_TOO_LARGE:
                return _answer(413)
            return _answer(201 if sync.write(user, path, body, device=device) else 204)
        if method == 'MKCOL':
            return _answer(201)  # folders exist as soon as a file is in them
        if method == 'MOVE':
            target = unquote(urlsplit(request.headers.get('destination') or '').path)
            if not target.partition(BASE)[2].startswith('deleted/'):
                return _answer(403)
        sync.delete(user, path)
        return _answer(201 if method == 'MOVE' else 204)
    except sync.SyncError as exc:
        return _answer(exc.status)


def mount_retroarch_dav(app: FastAPI, flask_app, *, database_scope=None, **_ignored) -> FastAPI:
    router = APIRouter()

    @router.api_route(BASE + '{path:path}', methods=METHODS, include_in_schema=False)
    async def retroarch_dav(path: str, request: Request):
        from starlette.concurrency import run_in_threadpool

        from oneirodex.utils.retroarch_sync import member_for_password, max_file_bytes

        def check():
            with (database_scope(flask_app) if database_scope else nullcontext()):
                return bool(member_for_password(_credentials(request) or '')[0])

        body = b''
        # Nobody without a password gets to send megabytes.
        if request.method == 'PUT' and await run_in_threadpool(check):
            body = await read_bounded_body(request, max_file_bytes())

        def handle():
            with (database_scope(flask_app) if database_scope else nullcontext()):
                return _serve(flask_app, request, path, body)

        return await run_in_threadpool(handle)

    app.include_router(router)
    return app


# -- member pages -------------------------------------------------------------

_SYNC_CODES = {403: 'forbidden', 404: 'not_found', 409: 'conflict', 413: 'payload_too_large',
               507: 'payload_too_large'}


def _sync_call(fn, *args, **kwargs):
    from oneirodex.utils.retroarch_sync import SyncError

    try:
        return fn(*args, **kwargs)
    except SyncError as exc:
        raise ApiFailure(str(exc), _SYNC_CODES.get(exc.status, 'bad_request')) from None


def my_retroarch(ctx: JsonContext):
    from oneirodex.utils import retroarch_sync as sync
    from oneirodex.utils.emulator_saves import save_sync_enabled

    if ctx.method == 'GET':
        return {'enabled': save_sync_enabled(), 'path': BASE, 'username': ctx.user.name,
                **sync.status(ctx.user)}
    if ctx.token is not None:
        # A device that can sync saves must not be able to make more passwords.
        raise ApiFailure('Sign in to make a device password', 'forbidden')
    row, password = sync.create_device_password(ctx.user, body_dict(ctx).get('name'))
    return {'id': row.id, 'name': row.name, 'username': ctx.user.name, 'password': password}, 201


def my_retroarch_file(ctx: JsonContext):
    from oneirodex.utils import retroarch_sync as sync

    body = body_dict(ctx)
    file_id = int(ctx.path_params['file_id'])
    if 'restore' in body:
        version = body['restore']
        if isinstance(version, bool) or not isinstance(version, int):
            raise ApiFailure('restore must be a version number')
        row = _sync_call(sync.restore, ctx.user, file_id, version)
    else:
        row = _sync_call(sync.choose, ctx.user, file_id, str(body.get('keep') or ''))
    return {'id': row.id, 'link': row.link}


def save_timeline(ctx: JsonContext):
    from oneirodex.utils.save_timeline import timeline

    return timeline(ctx.user, require_game(ctx))


def _playthrough_call(fn, *args):
    from oneirodex.utils.save_playthroughs import PlaythroughError

    try:
        return {'playthroughs': fn(*args)}
    except PlaythroughError as exc:
        raise ApiFailure(str(exc), exc.code) from None


def playthroughs(ctx: JsonContext):
    from oneirodex.utils import save_playthroughs as runs

    game = require_game(ctx)
    if ctx.method == 'GET':
        return _playthrough_call(runs.list_playthroughs, ctx.user, game)
    return _playthrough_call(runs.start, ctx.user, game, body_dict(ctx).get('name')), 201


def playthrough(ctx: JsonContext):
    from oneirodex.utils import save_playthroughs as runs

    game, run_id = require_game(ctx), int(ctx.path_params['playthrough_id'])
    if ctx.method == 'DELETE':
        return _playthrough_call(runs.remove, ctx.user, game, run_id)
    return _playthrough_call(runs.update, ctx.user, game, run_id, body_dict(ctx))


def convert_save(ctx: JsonContext):
    """The sent save, or the cloud battery save when none is sent, in its other forms.

    ``?use=<id>`` puts that form in the cloud battery save instead. The save it
    replaces stays in the history.
    """
    import base64
    from io import BytesIO

    from werkzeug.datastructures import FileStorage

    from oneirodex.utils import emulator_saves as saves
    from oneirodex.utils.play_url import library_platform_key
    from oneirodex.utils.save_convert import ConvertError, read_save

    game = require_game(ctx)
    row = next((item for item in saves.list_saves(ctx.user.id, game.uuid)
                if item.slot_name == saves.CLOUD_SRAM_SLOT), None)
    try:
        current = saves.read_save_bytes(row) if row else None
    except FileNotFoundError:
        current = None
    sent, name = ctx.body or b'', str(ctx.query.get('name') or '')[:255]
    if not sent and current is None:
        raise ApiFailure('There is no battery save here yet. Choose a file.', 'not_found')
    try:
        found = read_save(library_platform_key(game), sent or current, name if sent else row.filename, current)
    except ConvertError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None
    stem = ''.join(char for char in game.name if char.isprintable() and char not in '\\/:*?"<>|').strip(' .') or 'save'
    use = ctx.query.get('use')
    if use is None:
        return {'found': found.found, 'forms': [
            {'id': form.id, 'label': form.label, 'filename': stem + form.suffix, 'native': form.native,
             'data': base64.b64encode(form.data).decode('ascii')} for form in found.targets]}
    form = next((item for item in found.targets if item.native and item.id == use), None)
    if form is None:
        raise ApiFailure('That form cannot be the cloud save.', 'bad_request')
    try:
        stored = saves.store_save(
            user_id=ctx.user.id, game_uuid=game.uuid, slot_name=saves.CLOUD_SRAM_SLOT,
            file_storage=FileStorage(stream=BytesIO(form.data), filename=row.filename if row else f'{stem}.srm'),
            expected_revision=row.revision if row else 0, device_name='Converted save')
    except saves.SaveQuotaExceeded as exc:
        raise ApiFailure(str(exc), exc.code) from None
    except saves.SaveRevisionConflict:
        raise ApiFailure('This save changed a moment ago. Try again.', 'conflict') from None
    except RuntimeError as exc:
        raise ApiFailure(str(exc), 'forbidden') from None
    except ValueError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None
    return {'slot_name': stored.slot_name, 'revision': stored.revision}


def memory_cards(ctx: JsonContext):
    from oneirodex.utils.memory_cards import member_cards

    return {'cards': member_cards(ctx.user)}


def memory_card_save(ctx: JsonContext):
    from oneirodex.utils.memory_cards import CardError, one_save

    try:
        name, data = one_save(ctx.user, int(ctx.path_params['file_id']), int(ctx.path_params['index']))
    except CardError as exc:
        raise ApiFailure(str(exc), 'not_found') from None
    return Response(data, media_type='application/octet-stream',
                    headers={'Content-Disposition': f'attachment; filename="{name}"'})


def register_save_routes(routes) -> None:
    small = {'write_scope': 'write:saves', 'max_body': 1024}
    routes.add('/api/me/retroarch', ['GET', 'POST'], my_retroarch, **small)
    routes.add('/api/me/retroarch/files/{file_id:int}', ['POST'], my_retroarch_file, **small)
    routes.add('/api/games/{game_uuid}/save-timeline', ['GET'], save_timeline)
    routes.add('/api/games/{game_uuid}/playthroughs', ['GET', 'POST'], playthroughs, **small)
    routes.add('/api/games/{game_uuid}/playthroughs/{playthrough_id:int}', ['PUT', 'DELETE'],
               playthrough, **small)
    routes.add('/api/games/{game_uuid}/save-convert', ['POST'], convert_save, write_scope='write:saves',
               max_body=2 * 1024 * 1024 + 1024, raw_body=True)
    routes.add('/api/me/memory-cards', ['GET'], memory_cards)
    routes.add('/api/me/memory-cards/{file_id:int}/{index:int}', ['GET'], memory_card_save)
