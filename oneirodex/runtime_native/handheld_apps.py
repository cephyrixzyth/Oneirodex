"""The addresses the apps written for RomM ask, answered from this library.

``/api/roms`` and the like would be odd names here, and ``/api/collections`` is
already ours. So ``translate`` looks at a request before anything else does: when
it carries a device password in one of the two forms these apps use, its address
is read as ``/api/handheld-apps/...``. Every other request is left alone.

An app sends a user name and a device password as HTTP Basic, or trades them at
``/api/token`` for a token that holds the same password. Neither is a session,
so there is no cross-site request to guard against. See ``utils/handheld_apps``.
"""
from __future__ import annotations

import base64
from contextlib import nullcontext
from urllib.parse import parse_qs, quote

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import JSONResponse, Response, StreamingResponse

from oneirodex.runtime_native.form_compat import first_form_upload, first_form_values
from oneirodex.runtime_native.query_compat import first_query_value

BASE = '/api/handheld-apps'
_OPEN = frozenset({'/api/heartbeat', '/api/token'})
_NAMES = frozenset({'config', 'users', 'platforms', 'roms', 'collections', 'saves', 'states', 'firmware', 'devices',
                    'stats', 'screenshots', 'play-sessions', 'sync'})
MAX_FORM = 8 * 1024


def _credential(header: str) -> str | None:
    """The device password an ``Authorization`` header carries, or None when it is not for these addresses."""
    from oneirodex.utils.handheld_apps import password_from

    scheme, _, value = header.strip().partition(' ')
    if scheme.lower() == 'bearer':
        return password_from(value.strip())
    if scheme.lower() != 'basic':
        return None
    try:
        return base64.b64decode(value.strip(), validate=True).decode('utf-8').partition(':')[2]
    except (ValueError, UnicodeDecodeError):
        return None


def translate(scope: dict) -> dict:
    """``scope`` with the address of an app's request made ours."""
    path = scope.get('path') or ''
    if not path.startswith('/api/') or path.startswith(BASE):
        return scope
    from oneirodex.utils.handheld_apps import enabled

    if path.rstrip('/') not in _OPEN:
        if path.split('/', 3)[2] not in _NAMES:
            return scope
        header = next((value for key, value in scope.get('headers') or () if key == b'authorization'), b'')
        if _credential(header.decode('latin-1')) is None:
            return scope
    if not enabled():
        return scope
    path = BASE + path[len('/api'):].rstrip('/')
    return {**scope, 'path': path, 'raw_path': quote(path).encode('ascii')}


def _no(status: int, message: str) -> JSONResponse:
    headers = {'WWW-Authenticate': 'Basic realm="Oneirodex"'} if status == 401 else {}
    return JSONResponse({'detail': message}, status_code=status, headers={'Cache-Control': 'no-store', **headers})


class _Refused(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.response = _no(status, message)


def _member(flask_app, request, password: str | None):
    """``(user, token row)`` for a device password, with wrong ones counted."""
    from oneirodex.utils import login_rate_limit as limiter
    from oneirodex.utils.retroarch_sync import member_for_password
    from oneirodex.utils.trusted_proxy import forwarded_client_ip

    key = limiter.auth_endpoint_key('handheld_apps', forwarded_client_ip(request, flask_app.config))
    if limiter.is_rate_limited(key):
        raise _Refused(429, 'Too many wrong passwords. Try again in a few minutes.')
    user, token = member_for_password(password, 'write:download') if password else (None, None)
    if user is None:
        if password:
            limiter.record_failure(key)
        raise _Refused(401, 'Use a device password made in Oneirodex under Account, Consoles.')
    return user, token


def _base_url(request) -> str:
    return str(request.base_url).rstrip('/')


def _heartbeat() -> dict:
    from oneirodex.utils.handheld_apps import INTERFACE_VERSION

    return {
        'SYSTEM': {'VERSION': INTERFACE_VERSION, 'SHOW_SETUP_WIZARD': False},
        'METADATA_SOURCES': {'ANY_SOURCE_ENABLED': True, 'IGDB_API_ENABLED': True},
        'FILESYSTEM': {'FS_PLATFORMS': []},
        'EMULATION': {'DISABLE_EMULATOR_JS': True, 'DISABLE_RUFFLE_RS': True},
        'FRONTEND': {'UPLOAD_TIMEOUT': 20, 'DISABLE_USERPASS_LOGIN': False},
        'OIDC': {'ENABLED': False, 'PROVIDER': ''},
        'SCHEDULER': {}, 'TASKS': {},
    }


def _token(flask_app, request, body: bytes) -> JSONResponse:
    from oneirodex.utils.handheld_apps import SCOPES, password_from, token_for

    fields = first_form_values(parse_qs(body.decode('utf-8', 'replace')))
    kind = fields.get('grant_type') or 'password'
    if kind == 'refresh_token':
        password = password_from(fields.get('refresh_token') or '')
    elif kind == 'password':
        password = fields.get('password') or ''
    else:
        return _no(400, 'Only grant_type password and refresh_token work here')
    user, _row = _member(flask_app, request, password or 'x')
    plain = ''.join(char for char in str(password) if char.isalnum()).lower()
    # A pasted API token has no short form; those apps can send it as the Basic password.
    if len(plain) != 20:
        return _no(400, 'Use a device password here')
    token = token_for(plain)
    asked = (fields.get('scope') or '').split()
    return JSONResponse({
        'access_token': token, 'refresh_token': token, 'token_type': 'bearer', 'expires': 86400,
        'expires_in': 86400, 'refresh_expires': 86400 * 30, 'scope': ' '.join(s for s in SCOPES if not asked or s in asked),
    }, headers={'Cache-Control': 'no-store'})


def _me(user) -> dict:
    from oneirodex.utils.handheld_apps import SCOPES, stamp

    return {'id': user.id, 'username': user.name, 'email': None, 'enabled': True, 'role': 'viewer',
            'oauth_scopes': list(SCOPES), 'avatar_path': '', 'last_login': None, 'last_active': None,
            'ra_username': None, 'ra_progression': None, 'current_device_id': None,
            'created_at': stamp(getattr(user, 'created', None)), 'updated_at': stamp(getattr(user, 'created', None))}


def _device(user, token) -> dict:
    from oneirodex.utils.handheld_apps import stamp

    made = stamp(token.created_at)
    return {'id': str(token.id), 'device_id': str(token.id), 'user_id': user.id, 'name': token.name, 'platform': None,
            'client': None, 'client_version': None, 'ip_address': None, 'mac_address': None, 'hostname': None,
            'sync_mode': 'api', 'sync_enabled': True, 'sync_config': None, 'last_seen': None,
            'created_at': made, 'updated_at': made}


def _send_file(request, base: str, path: str, name: str, scope, user) -> Response:
    from oneirodex.utils.event_logging import log_system_event
    from oneirodex.utils.ranged_file import ranged_response
    from oneirodex.utils.security import open_plain_file_within

    try:
        handle = open_plain_file_within(base, path)
    except OSError:
        return _no(404, 'The file is not there any more')
    if request.method == 'GET' and not request.headers.get('range'):
        log_system_event(f'Handheld app download started: {name}', event_type='download',
                         event_level='information', audit_user=user.id)
    return ranged_response(request, handle, name, scope=scope)


def _send_game(request, game, scope, user) -> Response:
    from oneirodex.async_streaming import async_generate_zipstream_chunks
    from oneirodex.runtime_native.download_mutations import base_download_exclusions
    from oneirodex.utils import handheld_apps as apps
    from oneirodex.utils.download_pace import paced
    from oneirodex.utils.event_logging import log_system_event

    files = apps.files_of(game)
    chosen = [value for value in (first_query_value(request.query_params, 'file_ids') or '').split(',') if value]
    if chosen:
        files = [item for place, item in enumerate(files) if str(apps.file_id(game, place)) in chosen]
    if not files:
        return _no(404, 'This game has no files')
    if len(files) == 1:
        import os

        return _send_file(request, apps.base_of(game), files[0].path, os.path.basename(files[0].path), scope, user)
    if chosen:
        return _no(400, 'Ask for one file, or for all of them')
    name = quote(f'{apps.rom_name(game, files)}.zip', safe='')
    headers = {'Content-Disposition': f"attachment; filename*=UTF-8''{name}", 'Cache-Control': 'private, no-cache'}
    if request.method == 'HEAD':
        return Response(media_type='application/zip', headers=headers)
    log_system_event(f'Handheld app download started: {game.name}', event_type='download',
                     event_level='information', audit_user=user.id)
    chunks = async_generate_zipstream_chunks(game.full_disk_path, excluded_folders=base_download_exclusions())
    return StreamingResponse(
        paced(chunks, scope),
        media_type='application/zip', headers=headers)


def _saved(call):
    from oneirodex.utils.emulator_saves import SaveQuotaExceeded

    try:
        return call()
    except SaveQuotaExceeded as exc:
        return _no(507, str(exc))
    except RuntimeError as exc:
        return _no(403, str(exc))
    except ValueError as exc:
        return _no(400, str(exc))


def _answer(flask_app, request: Request, path: str, upload, scope):
    from oneirodex.utils import handheld_apps as apps

    if not apps.enabled():
        return _no(404, 'Not found')
    if path == 'heartbeat':
        return _heartbeat()
    if path == 'token':
        return _token(flask_app, request, upload or b'') if request.method == 'POST' else _no(405, 'Use POST')
    user, token = _member(flask_app, request, _credential(request.headers.get('authorization') or ''))
    parts, reading = path.split('/'), request.method in ('GET', 'HEAD')
    query, base = request.query_params, _base_url(request)
    head, number = parts[0], parts[1] if len(parts) > 1 else ''

    if head == 'saves':
        return _saves(flask_app, request, user, token, parts, upload)
    if head == 'devices':
        return _device(user, token) if number or not reading else [_device(user, token)]
    if not reading:
        return _no(405, 'These apps can read the library here, and keep saves. Nothing else is changed.')
    if path == 'users/me':
        return _me(user)
    if path == 'config':
        return {'PLATFORMS_BINDING': {}, 'PLATFORMS_VERSIONS': {}, 'EXCLUDED_PLATFORMS': [],
                'SKIP_HASH_CALCULATION': True, 'EJS_DEBUG': False, 'EJS_SETTINGS': {}, 'EJS_CONTROLS': {}}
    if path == 'platforms':
        return apps.platforms(user)
    if head == 'platforms' and len(parts) == 2:
        return apps.platform(user, number) or _no(404, 'Not found')
    if path == 'collections':
        return apps.collections(user)
    if head == 'collections' and len(parts) == 2 and number.isdigit():
        return next((row for row in apps.collections(user) if str(row['id']) == number), None) or _no(404, 'Not found')
    if path in ('collections/smart', 'collections/virtual', 'states', 'firmware', 'play-sessions'):
        return []
    if path == 'stats':
        rows = apps.platforms(user)
        return {'PLATFORMS': len(rows), 'ROMS': sum(row['rom_count'] for row in rows), 'SAVES': 0, 'STATES': 0,
                'SCREENSHOTS': 0, 'TOTAL_FILESIZE_BYTES': sum(row['fs_size_bytes'] for row in rows)}
    if path == 'roms':
        return apps.roms(flask_app, user, query, base)
    if head == 'roms' and number.isdigit():
        game = apps.game_by_number(flask_app, user, number)
        if game is None:
            return _no(404, 'Not found')
        if len(parts) == 2:
            return apps.rom(user, game, base)
        if len(parts) == 4 and parts[2] == 'content':
            return _send_game(request, game, scope, user)
        if len(parts) == 5 and parts[2:4] == ['files', 'content']:
            return _one_file(request, game, scope, user, name=parts[4])
    if head == 'roms' and len(parts) == 5 and number == 'files' and parts[3] == 'content' and parts[2].isdigit():
        game = apps.game_by_number(flask_app, user, int(parts[2]) // 1000)
        if game is not None:
            return _one_file(request, game, scope, user, place=int(parts[2]) % 1000)
    return _no(404, 'Not found')


def _one_file(request, game, scope, user, *, name: str | None = None, place: int | None = None):
    import os

    from oneirodex.utils import handheld_apps as apps

    files = apps.files_of(game)
    if place is not None:
        found = files[place:place + 1]
    else:
        found = [item for item in files if os.path.basename(item.path) == name]
    if not found:
        return _no(404, 'Not found')
    return _send_file(request, apps.base_of(game), found[0].path, os.path.basename(found[0].path), scope, user)


def _saves(flask_app, request, user, token, parts, upload):
    from oneirodex.utils import handheld_apps as apps
    from oneirodex.utils.emulator_saves import read_save_bytes

    query, reading = request.query_params, request.method in ('GET', 'HEAD')
    if len(parts) == 1:
        if reading:
            return apps.saves(flask_app, user, rom_id=query.get('rom_id'), system=query.get('platform_id'))
        game = apps.game_by_number(flask_app, user, query['rom_id']) if (query.get('rom_id') or '').isdigit() else None
        if request.method != 'POST':
            return _no(405, 'Use POST')
        if game is None:
            return _no(404, 'There is no such game')
    else:
        if parts[1] == 'delete':
            return _no(403, 'Saves are removed in Oneirodex, on the page of the game')
        found = apps.save_by_number(flask_app, user, parts[1]) if parts[1].isdigit() else None
        if found is None:
            return _no(404, 'Not found')
        row, game = found
        if len(parts) == 3 and parts[2] == 'content' and reading:
            try:
                data = read_save_bytes(row)
            except (OSError, ValueError):
                return _no(404, 'The file is not there any more')
            name = quote(apps._save(row, game, hashed=False)['file_name'], safe='')
            return Response(data, media_type='application/octet-stream', headers={
                'Content-Disposition': f"attachment; filename*=UTF-8''{name}", 'Cache-Control': 'no-store'})
        if len(parts) == 3 and parts[2] in ('downloaded', 'track', 'untrack') and request.method == 'POST':
            return apps._save(row, game, hashed=True)
        if len(parts) != 2:
            return _no(404, 'Not found')
        if reading:
            return apps._save(row, game, hashed=True)
        if request.method != 'PUT':
            return _no(405, 'Use PUT')
    if not upload:
        return _no(400, 'Send the save as saveFile')
    name, data = upload
    return _saved(lambda: apps.store(user, game, name, data, token.name))


async def _read_upload(request: Request):
    """The one file of a save upload, as ``(name, bytes)``."""
    from oneirodex.utils.emulator_saves import MAX_SAVE_BYTES

    from .bounded_multipart import InvalidContentLength, RequestBodyTooLarge, bounded_multipart_form

    try:
        # A picture of the screen may come along; it is read and left.
        form = await bounded_multipart_form(request, max_body_bytes=MAX_SAVE_BYTES + 6 * 1024 * 1024, max_files=2,
                                            max_fields=8, max_part_size=64 * 1024)
    except (RequestBodyTooLarge, InvalidContentLength):
        raise _Refused(413, 'The save is too large') from None
    except Exception:  # noqa: BLE001 - a broken form comes in several shapes
        raise _Refused(400, 'Send the save as saveFile') from None
    try:
        part = first_form_upload(form, 'saveFile')
        if part is None:
            return None
        return part.filename or 'save.srm', await part.read(MAX_SAVE_BYTES + 1)
    finally:
        await form.close()


def mount_handheld_apps(app: FastAPI, flask_app, *, database_scope=None, **_ignored) -> FastAPI:
    router = APIRouter()

    def scope():
        return database_scope(flask_app) if database_scope else nullcontext()

    @router.api_route(BASE + '/{path:path}', methods=['GET', 'HEAD', 'POST', 'PUT', 'DELETE'], include_in_schema=False)
    async def handheld_apps(path: str, request: Request):
        from starlette.concurrency import run_in_threadpool

        from .bounded_request_body import BODY_TOO_LARGE, read_bounded_body

        def check():
            with scope():
                _member(flask_app, request, _credential(request.headers.get('authorization') or ''))

        def handle(upload):
            with scope():
                return _answer(flask_app, request, path, upload, scope)

        try:
            upload = None
            if path == 'token':
                upload = await read_bounded_body(request, MAX_FORM)
                if upload is BODY_TOO_LARGE:
                    raise _Refused(413, 'Too large')
            elif path.split('/')[0] == 'saves' and request.method in ('POST', 'PUT') \
                    and 'multipart/' in (request.headers.get('content-type') or ''):
                await run_in_threadpool(check)  # nobody without a password gets to send megabytes
                upload = await _read_upload(request)
            answer = await run_in_threadpool(handle, upload)
        except _Refused as exc:
            return exc.response
        if isinstance(answer, Response):
            return answer
        return JSONResponse(answer, headers={'Cache-Control': 'no-store'})

    app.include_router(router)
    return app


# -- the member's page --------------------------------------------------------

def my_handheld_apps(ctx):
    """Whether apps can sign in here, and a new password for one."""
    from oneirodex.utils.handheld_apps import enabled
    from oneirodex.utils.retroarch_sync import create_device_password

    from .json_routes import ApiFailure, body_dict

    if ctx.method == 'GET':
        return {'enabled': enabled(), 'username': ctx.user.name, 'address': _base_url(ctx.request)}
    if not enabled():
        raise ApiFailure('Apps for handhelds are off on this server', 'forbidden')
    if ctx.token is not None:
        raise ApiFailure('Sign in to make a device password', 'forbidden')
    row, password = create_device_password(ctx.user, body_dict(ctx).get('name'), 'handheld')
    return {'id': row.id, 'name': row.name, 'username': ctx.user.name, 'password': password}, 201


def register_handheld_app_routes(routes) -> None:
    routes.add('/api/me/handheld-apps', ['GET', 'POST'], my_handheld_apps, role='user', write_scope='admin', max_body=512)
