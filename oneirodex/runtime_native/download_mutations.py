"""Native download request and orphan-version actions with adapter boundaries."""
from __future__ import annotations

from contextlib import nullcontext
import os
import re
from typing import Any, Callable

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import JSONResponse

from .oidc_status import _login_redirect, _set_session_cookie
from .request_auth import request_auth_context
from .query_compat import first_query_value
from .off_loop import run_blocking

_UUID_RE = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', re.I)


def base_download_exclusions():
    from oneirodex.utils.global_settings import global_settings_row

    settings = global_settings_row()
    return {
        str(getattr(settings, field, '') or default).casefold()
        for field, default in (('update_folder_name', 'updates'), ('extras_folder_name', 'extras'))
    }


class DownloadMutationData:
    def game(self, game_uuid):
        from sqlalchemy import select
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game
        return db.session.execute(select(Game).filter_by(uuid=game_uuid)).scalars().first()

    def path_size(self, path):
        from oneirodex.utils.functions import get_path_size
        return get_path_size(path)

    def log_download_started(self, game, user):
        from oneirodex.utils.event_logging import log_system_event
        log_system_event(f'User initiated download for game: {game.name}',
                         event_type='game', event_level='information', audit_user=user.id)

    def can_access(self, user, game):
        from oneirodex.utils.library_acl import user_can_access_game
        return bool(user_can_access_game(user, game))

    def cleanup_orphans(self, game):
        from oneirodex.utils.game_versions import cleanup_orphan_versions
        return cleanup_orphan_versions(game)

    def log_cleanup(self, game, result, *, error=False):
        from oneirodex.utils.event_logging import log_system_event
        level = 'error' if error else 'information'
        message = (f'Error cleaning orphan versions for {game.uuid}' if error else
                   f'Orphan version cleanup for {game.name}: removed={len(result["removed"])} kept={len(result["kept"])}')
        log_system_event(message, event_type='game', event_level=level)

    def resolve_version(self, game, *, kind, version_uuid):
        from oneirodex.utils.game_versions import resolve_version_file
        return resolve_version_file(game, kind=kind, version_uuid=version_uuid)

    def exists(self, path):
        return os.path.isfile(path) or os.path.isdir(path)

    def allowed_bases(self, app):
        from oneirodex.utils.security import get_allowed_base_directories
        return get_allowed_base_directories(app)

    def safe_path(self, path, allowed_bases):
        from oneirodex.utils.security import is_safe_path
        return is_safe_path(path, allowed_bases)

    def zip_path(self, game, file_location, *, kind, zip_hint):
        if not os.path.isdir(file_location):
            return file_location
        # Version selections are already scoped to the requested update or
        # extra. Preserve the whole directory even when the base is absent.
        if kind != 'base':
            return file_location
        # A base game can have no library path yet. Only inspect the base
        # directory when one is present.
        if game.full_disk_path and os.path.normpath(file_location) != os.path.normpath(game.full_disk_path):
            return file_location
        excluded = base_download_exclusions()
        single_file = None
        with os.scandir(file_location) as entries:
            for entry in entries:
                name = entry.name.casefold()
                if entry.is_dir(follow_symlinks=False):
                    if name not in excluded:
                        return file_location
                    continue
                if entry.is_file(follow_symlinks=False) and not (
                    name.endswith(('.nfo', '.sfv', '.sha256')) or name in ('file_id.diz', 'oneirodex.json')
                ):
                    if single_file is not None:
                        return file_location
                    single_file = entry.path
        return single_file or file_location

    def create_request(self, game, user, *, file_location, zip_file_path, kind='base', version_uuid=None):
        from sqlalchemy import select
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import DownloadRequest
        from oneirodex.utils.event_bus import publish_download_event
        from oneirodex.utils.event_logging import log_system_event

        existing = db.session.execute(select(DownloadRequest).filter_by(
            user_id=user.id, file_location=file_location,
        )).scalars().first()
        if existing:
            if existing.zip_file_path != zip_file_path:
                existing.zip_file_path = zip_file_path
                db.session.commit()
            return existing
        download_size = game.size if kind == 'base' else self.path_size(file_location)
        row = DownloadRequest(
            user_id=user.id, game_uuid=game.uuid, status='available',
            download_size=download_size,
            file_location=file_location, zip_file_path=zip_file_path,
        )
        db.session.add(row)
        if kind == 'base' and file_location == game.full_disk_path:
            game.times_downloaded += 1
        elif kind in ('update', 'extra') and version_uuid:
            from oneirodex.models import GameExtra, GameUpdate
            model = GameUpdate if kind == 'update' else GameExtra
            version = db.session.execute(
                select(model).filter_by(uuid=version_uuid, game_uuid=game.uuid)
            ).scalars().first()
            if version is not None:
                version.times_downloaded = int(version.times_downloaded or 0) + 1
        db.session.commit()
        try:
            publish_download_event(row.id, 'available', game_uuid=game.uuid,
                                   game_name=game.name, user_id=row.user_id)
        except Exception:
            pass
        log_system_event(f'API download request created for game: {game.name}',
                         event_type='game', event_level='information', audit_user=user.id)
        return row


def create_download_mutation_router(
    flask_app, *, find_user: Callable[[int], Any | None],
    find_token: Callable[[str], Any | None], commit_token_touch: Callable[[Any], None],
    load_user_id: Callable[[str], Any | None] | None = None,
    login_manager: Any | None = None, data_access=None,
    database_scope: Callable[[Any], Any] | None = None,
) -> APIRouter:
    router = APIRouter()
    opts = dict(flask_app=flask_app, data=data_access or DownloadMutationData(),
                find_user=find_user, find_token=find_token,
                commit_token_touch=commit_token_touch, load_user_id=load_user_id,
                login_manager=login_manager, database_scope=database_scope)

    @router.post('/api/games/{game_uuid}/versions/cleanup_orphans')
    def cleanup_orphans(game_uuid: str, request: Request):
        return _run(request, **opts, game_uuid=game_uuid, operation='cleanup')

    @router.post('/api/downloads/games/{game_uuid}')
    async def create_download(game_uuid: str, request: Request):
        return await _run_download(request, **opts, game_uuid=game_uuid)

    return router


def mount_download_mutation_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_download_mutation_router(flask_app, **kwargs))
    return app


def _auth_and_csrf(request, flask_app, find_user, find_token, commit_token_touch,
                   load_user_id, login_manager, *, check_csrf=True):
    from .csrf_compat import csrf_error_response
    auth = request_auth_context(
        request, flask_app.config, find_user=find_user, find_token=find_token,
        commit_token_touch=commit_token_touch, load_user_id=load_user_id,
        login_manager=login_manager,
    )
    # A verified bearer credential is explicit and is not ambient browser
    # authority. Cookie and remember-cookie writes still require CSRF.
    csrf = None if not check_csrf or auth.source == 'bearer' else csrf_error_response(
        request, auth.session_data, flask_app.config,
    )
    if csrf is not None:
        return None, csrf
    return auth, None


def _run(request, *, flask_app, data, find_user, find_token, commit_token_touch,
         load_user_id, login_manager, database_scope, game_uuid, operation):
    scope = database_scope(flask_app) if database_scope else nullcontext()
    with scope:
        auth, csrf = _auth_and_csrf(request, flask_app, find_user, find_token,
                                     commit_token_touch, load_user_id, login_manager)
        if csrf is not None:
            response = csrf
        else:
            from oneirodex.utils.api_contract import api_error_payload, api_ok_payload
            from oneirodex.utils.role_catalog import normalize_role, role_at_least
            if auth.user is None:
                response = _login_redirect(flask_app, request, login_manager, auth,
                    message=getattr(login_manager, 'login_message', None),
                    category=getattr(login_manager, 'login_message_category', 'message'), include_next=True)
            elif normalize_role(getattr(auth.user, 'role', None)) == 'child' or not role_at_least(auth.user.role, 'librarian') or (auth.token is not None and not auth.has_scope('admin')):
                payload, status = api_error_payload('Librarian or admin required', code='forbidden')
                response = JSONResponse(payload, status_code=status)
            elif not _UUID_RE.fullmatch(game_uuid):
                payload, status = api_error_payload('Invalid game UUID', code='bad_request')
                response = JSONResponse(payload, status_code=status)
            else:
                game = data.game(game_uuid)
                if game is None:
                    payload, status = api_error_payload('Game not found', code='not_found')
                    response = JSONResponse(payload, status_code=status)
                elif not data.can_access(auth.user, game):
                    payload, status = api_error_payload('Access denied', code='forbidden')
                    response = JSONResponse(payload, status_code=status)
                else:
                    try:
                        result = data.cleanup_orphans(game)
                        data.log_cleanup(game, result)
                        response = JSONResponse(api_ok_payload(result))
                    except Exception:
                        from oneirodex.runtime_native.db_session import native_db as db
                        db.session.rollback()
                        data.log_cleanup(game, {}, error=True)
                        payload, status = api_error_payload('Failed to clean orphan versions', code='internal')
                        response = JSONResponse(payload, status_code=status)
            if auth.should_set_session_cookie:
                _set_session_cookie(response, flask_app, auth)
    return _finish(response, request, flask_app)


async def _run_download(request, *, flask_app, data, find_user, find_token,
                        commit_token_touch, load_user_id, login_manager,
                        database_scope, game_uuid):
    scope = database_scope(flask_app) if database_scope else nullcontext()
    with scope:
        auth, csrf = await run_blocking(_auth_and_csrf, request, flask_app, find_user, find_token,
                                     commit_token_touch, load_user_id, login_manager)
        if csrf is not None:
            response = csrf
        else:
            from oneirodex.utils.api_contract import api_error_payload, api_ok_payload
            if auth.user is None:
                response = _login_redirect(flask_app, request, login_manager, auth,
                    message=getattr(login_manager, 'login_message', None),
                    category=getattr(login_manager, 'login_message_category', 'message'), include_next=True)
            elif not auth.has_scope('write:download'):
                payload, status = api_error_payload('Missing scope: write:download', code='forbidden', detail={'required_scope': 'write:download'})
                response = JSONResponse(payload, status_code=status)
            elif not _UUID_RE.fullmatch(game_uuid):
                payload, status = api_error_payload('Invalid game UUID', code='bad_request')
                response = JSONResponse(payload, status_code=status)
            else:
                game = await run_blocking(data.game, game_uuid)
                if game is None:
                    payload, status = api_error_payload('Game not found', code='not_found')
                    response = JSONResponse(payload, status_code=status)
                elif not await run_blocking(data.can_access, auth.user, game):
                    payload, status = api_error_payload('Access denied', code='forbidden')
                    response = JSONResponse(payload, status_code=status)
                else:
                    await run_blocking(data.log_download_started, game, auth.user)
                    body = await _read_json(request)
                    kind = (body.get('kind') or first_query_value(request.query_params, 'kind') or 'base') if body else (first_query_value(request.query_params, 'kind') or 'base')
                    kind = kind.strip().lower() if isinstance(kind, str) else 'base'
                    version_uuid = ((body.get('version_uuid') or body.get('version_id')) if body else None) or first_query_value(request.query_params, 'version_uuid') or first_query_value(request.query_params, 'version_id')
                    try:
                        file_location, zip_hint, resolved = await run_blocking(data.resolve_version, game, kind=kind, version_uuid=version_uuid)
                    except ValueError as exc:
                        payload, status = api_error_payload(str(exc), code='bad_request')
                        response = JSONResponse(payload, status_code=status)
                    except LookupError as exc:
                        payload, status = api_error_payload(str(exc), code='not_found')
                        response = JSONResponse(payload, status_code=status)
                    else:
                        if file_location is None or not str(file_location).strip() or not await run_blocking(data.exists, file_location):
                            payload, status = api_error_payload(
                                'Version file is missing on disk', code='not_found', status=410,
                                body_code='path_missing', hint=('This install path is gone. Use game details → Remove missing versions (librarian+) or re-scan after restoring files.'),
                                path_missing=True, downloadable=False,
                            )
                            response = JSONResponse(payload, status_code=status)
                        else:
                            bases = await run_blocking(data.allowed_bases, flask_app)
                            if not bases:
                                payload, status = api_error_payload('Server configuration error', code='internal')
                                response = JSONResponse(payload, status_code=status)
                            elif not (await run_blocking(data.safe_path, file_location, bases))[0]:
                                payload, status = api_error_payload('Access denied', code='forbidden')
                                response = JSONResponse(payload, status_code=status)
                            else:
                                zip_target = file_location if kind == 'base' else zip_hint
                                zip_path = await run_blocking(data.zip_path, game, zip_target, kind=kind,
                                                         zip_hint=zip_target)
                                try:
                                    row = await run_blocking(data.create_request, game, auth.user,
                                        file_location=file_location, zip_file_path=zip_path,
                                        kind=kind, version_uuid=resolved)
                                    stream_url = f'/download_zip/{row.id}'
                                    companion_zip = body.get('representation') == 'companion_zip' if body else False
                                    response = JSONResponse(api_ok_payload({
                                        'download_id': row.id, 'status': row.status,
                                        'stream_url': stream_url + ('?representation=companion_zip' if companion_zip else ''),
                                        **({'representation': 'companion_zip'} if companion_zip else {}),
                                        'kind': kind if kind in ('base', 'update', 'extra', 'port') else 'base',
                                        'version_uuid': resolved,
                                    }))
                                except Exception:
                                    from oneirodex.runtime_native.db_session import native_db as db
                                    db.session.rollback()
                                    payload, status = api_error_payload('Failed to create download request', code='internal')
                                    response = JSONResponse(payload, status_code=status)
            if auth.should_set_session_cookie:
                _set_session_cookie(response, flask_app, auth)
    return _finish(response, request, flask_app)


async def _read_json(request):
    import json
    try:
        if int(request.headers.get('content-length') or '0') > 16 * 1024:
            return None
        raw = bytearray()
        async for chunk in request.stream():
            raw.extend(chunk)
            if len(raw) > 16 * 1024:
                return None
        value = json.loads(raw)
        return value if isinstance(value, dict) else None
    except (ValueError, UnicodeDecodeError):
        return None


def _finish(response, request, flask_app):
    from oneirodex.utils.security_headers import security_header_values
    response.headers.setdefault('Cache-Control', 'no-store')
    for key, value in security_header_values(flask_app.config).items():
        response.headers.setdefault(key, value)
    return response
