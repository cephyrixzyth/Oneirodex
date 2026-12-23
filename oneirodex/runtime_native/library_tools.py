"""Native read-only subset of the legacy library-tools API.

Disk walks and parsing are exposed through ``LibraryToolsData`` so route tests
can use in-memory fakes and never touch the user's library.
"""
from __future__ import annotations

from .form_compat import first_form_upload, first_form_value
from .bounded_request_body import BODY_TOO_LARGE, read_bounded_body
from contextlib import nullcontext
from typing import Any, Callable

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import JSONResponse

from .request_auth import request_auth_context
from .query_compat import first_query_value
from .off_loop import run_blocking
from .route_plumbing import finish_response as _finish, status_error as _error

LIBRARY_TOOLS_JSON_MAX_BYTES = 64 * 1024


class LibraryToolsData:
    """Adapters for database reads and filesystem/library inspection."""

    def allowed_bases(self, app):
        from oneirodex.utils.security import get_allowed_base_directories
        return get_allowed_base_directories(app)

    def library(self, app, library_uuid):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Library
        return db.session.get(Library, library_uuid)

    def allowed_extensions(self, app):
        from sqlalchemy import select
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import AllowedFileType
        return [row.value for row in db.session.execute(
            select(AllowedFileType).order_by(AllowedFileType.value.asc())
        ).scalars().all()]

    def resolve_scan_path(self, app, folder, root):
        from oneirodex.utils.library_roots import resolve_scan_path
        return resolve_scan_path(folder, root, app)

    def safe_path(self, app, path):
        from oneirodex.utils.security import is_safe_path
        return is_safe_path(path, self.allowed_bases(app))

    def readable_directory(self, path):
        import os
        return os.path.isdir(path) and os.access(path, os.R_OK)

    def scan_mode(self, app, path, requested):
        from oneirodex.utils.services.scan_orchestration import resolve_scan_mode_for_path
        return resolve_scan_mode_for_path(path, requested)

    def games_in_folder(self, app, path, library):
        from oneirodex.utils.functions import (
            load_scanning_filter_patterns, load_skip_dir_patterns,
            load_skip_dir_regex_patterns,
        )
        from oneirodex.utils.gamenames import get_game_names_from_folder
        insensitive, sensitive = load_scanning_filter_patterns()
        return get_game_names_from_folder(
            path, insensitive, sensitive,
            scan_depth=getattr(library, 'scan_depth', 1) or 1,
            skip_dir_patterns=load_skip_dir_patterns(),
            skip_dir_regexes=load_skip_dir_regex_patterns(),
        )

    def games_in_files(self, app, path, extensions):
        from oneirodex.utils.functions import load_scanning_filter_patterns
        from oneirodex.utils.gamenames import get_game_names_from_files
        insensitive, sensitive = load_scanning_filter_patterns()
        return get_game_names_from_files(path, extensions, insensitive, sensitive)

    def propose_leaf_libraries(self, root):
        from oneirodex.utils.propose_leaf_libraries import propose_leaf_libraries
        return propose_leaf_libraries(root)

    def import_preview(self, text_or_data, *, csv_format, allowed_bases):
        from oneirodex.utils.import_leaf_libraries import preview_from_csv, preview_from_json
        if csv_format:
            return preview_from_csv(text_or_data, allowed_bases=allowed_bases)
        return preview_from_json(text_or_data, allowed_bases=allowed_bases)

    def libraries_and_games(self, app):
        from sqlalchemy import select
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game, Library
        libraries = db.session.execute(select(Library)).scalars().all()
        return [(library, db.session.execute(
            select(Game).filter_by(library_uuid=library.uuid)
        ).scalars().all()) for library in libraries]

    def proposal_path(self, path):
        from oneirodex.utils.match_proposal import resolve_proposal_path
        return resolve_proposal_path(path)

    def read_proposal(self, path):
        import json
        try:
            with open(path, encoding='utf-8') as handle:
                payload = json.load(handle)
        except (OSError, json.JSONDecodeError):
            return None
        return (payload or {}).get('proposal')

    def iter_game_folders(self, root):
        from oneirodex.utils.library_doctor import iter_game_folders
        return iter_game_folders(root)

    def doctor_dry_run(self, roots, *, template, limit):
        from oneirodex.utils.library_doctor import doctor_dry_run
        return doctor_dry_run(roots, template=template, limit=limit)

    def disk_health(self, app, library_uuid):
        from oneirodex.utils.disk_health import disk_health_report
        return disk_health_report(self.allowed_bases(app), library_uuid)


def create_library_tools_router(
    flask_app, *, find_user: Callable[[int], Any | None],
    find_token: Callable[[str], Any | None], commit_token_touch: Callable[[Any], None],
    load_user_id: Callable[[str], Any | None] | None = None, login_manager=None,
    data_access=None, database_scope: Callable[[Any], Any] | None = None,
) -> APIRouter:
    router = APIRouter()
    opts = dict(
        flask_app=flask_app, data=data_access or LibraryToolsData(),
        find_user=find_user, find_token=find_token, commit_token_touch=commit_token_touch,
        load_user_id=load_user_id, login_manager=login_manager,
        database_scope=database_scope,
    )

    @router.api_route('/api/library_tools/manual_identify/preview', methods=['GET', 'HEAD'])
    async def manual_identify_preview(request: Request):
        return await _run(request, **opts, handler=_manual_preview)

    @router.api_route('/api/library_tools/propose_leaf_libraries', methods=['GET', 'POST', 'HEAD'])
    async def propose_leaf_libraries(request: Request):
        return await _run(request, **opts, handler=_propose_leaf)

    @router.options('/api/library_tools/propose_leaf_libraries')
    async def propose_leaf_libraries_options():
        # Match Flask's generated, unauthenticated OPTIONS response and method order.
        from starlette.responses import HTMLResponse

        return HTMLResponse('', status_code=200, headers={'Allow': 'HEAD, GET, OPTIONS, POST'})

    @router.api_route('/api/library_tools/import_leaf_libraries/preview', methods=['POST'])
    async def import_leaf_libraries_preview(request: Request):
        return await _run(request, **opts, handler=_import_preview)

    @router.api_route('/api/library_tools/proposals', methods=['GET', 'HEAD'])
    async def proposals(request: Request):
        return await _run(request, **opts, handler=_proposals)

    @router.api_route('/api/library_tools/proposals/scan_roots', methods=['POST'])
    async def scan_proposals(request: Request):
        return await _run(request, **opts, handler=_scan_proposals)

    @router.options('/api/library_tools/proposals/scan_roots')
    async def scan_proposals_options():
        # Match Flask's automatically generated, unauthenticated OPTIONS route.
        from starlette.responses import HTMLResponse

        return HTMLResponse('', status_code=200, headers={'Allow': 'OPTIONS, POST'})

    @router.api_route('/api/library_tools/disk_health', methods=['GET', 'HEAD'])
    async def disk_health(request: Request):
        return await _run(request, **opts, handler=_disk_health)

    @router.api_route('/api/library_tools/doctor/dry_run', methods=['POST'])
    async def doctor_dry_run(request: Request):
        return await _run(request, **opts, handler=_doctor_dry_run)

    return router


def mount_library_tools_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_library_tools_router(flask_app, **kwargs))
    return app


async def _run(request, *, flask_app, data, find_user, find_token,
               commit_token_touch, load_user_id, login_manager, database_scope, handler):
    scope = database_scope(flask_app) if database_scope else nullcontext()
    with scope:
        auth = await run_blocking(request_auth_context,
            request, flask_app.config, find_user=find_user, find_token=find_token,
            commit_token_touch=commit_token_touch, load_user_id=load_user_id,
            login_manager=login_manager,
        )
        response = None
        if request.method in ('POST', 'PUT', 'PATCH', 'DELETE'):
            from .csrf_compat import csrf_error_response
            response = csrf_error_response(request, auth.session_data, flask_app.config)
        if response is None and auth.user is None:
            response = _login_redirect(flask_app, request, login_manager, auth)
        if response is None:
            from oneirodex.utils.role_catalog import normalize_role
            role = normalize_role(getattr(auth.user, 'role', None))
            if role != 'admin':
                response = _admin_redirect(flask_app, request, login_manager, auth)
            elif auth.token is not None and not auth.has_scope('admin'):
                response = _error(403, 'forbidden', 'This token does not have the admin scope')
            else:
                try:
                    response = await handler(request, flask_app, data)
                except Exception:
                    response = _error(500, 'internal', 'An error occurred while processing your request')
        if auth.should_set_session_cookie:
            from .oidc_status import _set_session_cookie
            _set_session_cookie(response, flask_app, auth)
        _finish(response, flask_app, request)
        return response


async def _manual_preview(request, app, data):
    import os
    library_uuid = (first_query_value(request.query_params, 'library_uuid') or '').strip()
    library = await run_blocking(data.library, app, library_uuid) if library_uuid else None
    if not library:
        return _error(400, 'bad_request', 'Choose a valid library')
    folder, error = await run_blocking(data.resolve_scan_path,
        app, first_query_value(request.query_params, 'folder') or '', first_query_value(request.query_params, 'root') or '',
    )
    if error:
        return _error(400, 'bad_request', 'The selected scan location is unavailable')
    safe, path_error = await run_blocking(data.safe_path, app, folder)
    if not safe:
        return _error(403, 'forbidden', path_error or 'Unsafe path')
    if not await run_blocking(data.readable_directory, folder):
        return _error(400, 'bad_request', 'The selected folder does not exist or cannot be read')
    mode = await run_blocking(data.scan_mode, app, folder, first_query_value(request.query_params, 'scan_mode') or 'auto')
    if mode == 'folders':
        games = await run_blocking(data.games_in_folder, app, folder, library)
    else:
        extensions = await run_blocking(data.allowed_extensions, app)
        if not extensions:
            return _error(422, 'unprocessable', 'No supported game file types are configured')
        games = await run_blocking(data.games_in_files, app, folder, extensions)
    return _ok({
        'library_uuid': library.uuid, 'library_name': library.name,
        'folder': os.path.normpath(folder), 'scan_mode': mode,
        'games': games, 'count': len(games), 'read_only': True,
    }, headers={'Cache-Control': 'no-store'})


async def _disk_health(request, app, data):
    """INSP-23: identical files, loose files and missing paths. Report only."""
    from starlette.concurrency import run_in_threadpool

    library_uuid = (first_query_value(request.query_params, 'library_uuid') or '').strip() or None
    if library_uuid and not await run_in_threadpool(data.library, app, library_uuid):
        return _error(400, 'bad_request', 'Choose a valid library')
    report = await run_in_threadpool(data.disk_health, app, library_uuid)
    return _ok(report, headers={'Cache-Control': 'no-store'})


async def _propose_leaf(request, app, data):
    import os
    body = {}
    if request.method == 'POST':
        raw_body = await read_bounded_body(request, LIBRARY_TOOLS_JSON_MAX_BYTES)
        if raw_body is BODY_TOO_LARGE:
            return _error(413, 'payload_too_large', 'Request body is too large')
        try:
            import json
            body = json.loads(raw_body or b'{}')
        except Exception:
            body = {}
    root = str(body.get('root') or body.get('path') or first_query_value(request.query_params, 'root')
               or first_query_value(request.query_params, 'path') or '').strip() if isinstance(body, dict) else ''
    if not root:
        return _error(400, 'bad_request', 'root path required')
    safe, error = await run_blocking(data.safe_path, app, root)
    if not safe:
        return _error(403, 'forbidden', error or 'Unsafe path')
    if not await run_blocking(data.readable_directory, root):
        return _error(400, 'bad_request', 'root is not a directory')
    candidates = await run_blocking(data.propose_leaf_libraries, root)
    return _ok({'root': os.path.normpath(root), 'candidates': candidates,
                'count': len(candidates), 'auto_create': False})


async def _import_preview(request, app, data):
    from starlette.datastructures import UploadFile
    bases = await run_blocking(data.allowed_bases, app)
    content_type = request.headers.get('content-type', '')
    if 'multipart/form-data' in content_type:
        from .bounded_multipart import (
            InvalidContentLength, RequestBodyTooLarge, bounded_multipart_form,
        )

        max_upload = int(app.config.get('MAX_CONTENT_LENGTH') or 32 * 1024 * 1024)
        try:
            form = await bounded_multipart_form(
                request,
                max_body_bytes=max_upload + 64 * 1024,
                max_files=1,
                max_fields=8,
                max_part_size=max_upload,
            )
        except (InvalidContentLength, RequestBodyTooLarge):
            return _error(413, 'payload_too_large', 'Upload is too large', auto_create=False)
        upload = first_form_upload(form, 'file')
        if isinstance(upload, UploadFile) and upload.filename:
            filename = upload.filename.lower()
            raw = await upload.read(max_upload + 1)
            if len(raw) > max_upload:
                await form.close()
                return _error(413, 'payload_too_large', 'Upload is too large', auto_create=False)
            try:
                text = raw.decode('utf-8-sig')
            except UnicodeDecodeError:
                await form.close()
                return _error(400, 'bad_request', 'File must be UTF-8 text', auto_create=False)
            try:
                result = await run_blocking(data.import_preview,
                    text, csv_format=filename.endswith('.csv') or str(first_form_value(form, 'format') or '').lower() == 'csv',
                    allowed_bases=bases,
                )
            finally:
                await form.close()
            return JSONResponse(result)
        csv_text = first_form_value(form, 'csv') or first_form_value(form, 'text')
        if csv_text:
            try:
                result = await run_blocking(data.import_preview, csv_text, csv_format=True, allowed_bases=bases)
            finally:
                await form.close()
            return JSONResponse(result)
        await form.close()
        return _error(400, 'bad_request', 'JSON body or file upload required', auto_create=False)
    max_json = int(app.config.get('MAX_CONTENT_LENGTH') or 32 * 1024 * 1024)
    raw_body = await read_bounded_body(request, max_json)
    if raw_body is BODY_TOO_LARGE:
        return _error(413, 'payload_too_large', 'Request body is too large', auto_create=False)
    try:
        import json
        payload = json.loads(raw_body or b'{}')
    except Exception:
        return _error(400, 'bad_request', 'JSON body or file upload required', auto_create=False)
    return JSONResponse(await run_blocking(data.import_preview, payload, csv_format=False, allowed_bases=bases))


async def _proposals(_request, app, data):
    found = []
    for library, games in await run_blocking(data.libraries_and_games, app):
        for game in games:
            path = getattr(game, 'full_disk_path', None) or ''
            safe, _ = await run_blocking(data.safe_path, app, path)
            if not safe:
                continue
            proposal_path = await run_blocking(data.proposal_path, path)
            if proposal_path:
                found.append({
                    'game_uuid': game.uuid, 'game_name': game.name, 'path': path,
                    'proposal': await run_blocking(data.read_proposal, proposal_path),
                    'library_uuid': library.uuid, 'library_name': library.name,
                })
    return _ok({'proposals': found})


async def _scan_proposals(request, app, data):
    raw_body = await read_bounded_body(request, LIBRARY_TOOLS_JSON_MAX_BYTES)
    if raw_body is BODY_TOO_LARGE:
        return _error(413, 'payload_too_large', 'Request body is too large')
    try:
        import json
        payload = json.loads(raw_body or b'{}')
    except Exception:
        payload = None
    from pydantic import ValidationError
    from oneirodex.schemas.library_tools import ScanRootsBody
    from oneirodex.utils.validation import format_validation_errors

    try:
        body = ScanRootsBody.model_validate(payload)
    except ValidationError as exc:
        return _error(422, 'unprocessable', 'Invalid request.',
                      detail=format_validation_errors(exc))
    roots = body.roots
    found = []
    for root in roots:
        if not isinstance(root, str) or not (await run_blocking(data.safe_path, app, root))[0]:
            continue
        for folder in await run_blocking(data.iter_game_folders, root):
            safe, _ = await run_blocking(data.safe_path, app, folder)
            if not safe:
                continue
            proposal_path = await run_blocking(data.proposal_path, folder)
            if proposal_path:
                found.append({'path': folder, 'proposal': await run_blocking(data.read_proposal, proposal_path)})
    return _ok({'proposals': found})


async def _doctor_dry_run(request, app, data):
    raw_body = await read_bounded_body(request, LIBRARY_TOOLS_JSON_MAX_BYTES)
    if raw_body is BODY_TOO_LARGE:
        return _error(413, 'payload_too_large', 'Request body is too large')
    try:
        import json
        payload = json.loads(raw_body or b'{}')
    except Exception:
        payload = None
    from pydantic import ValidationError
    from oneirodex.schemas.library_tools import DoctorDryRunBody
    from oneirodex.utils.validation import format_validation_errors

    try:
        body = DoctorDryRunBody.model_validate(payload if payload is not None else {})
    except ValidationError as exc:
        return _error(422, 'unprocessable', 'Invalid request.',
                      detail=format_validation_errors(exc))
    roots = [root for root in body.roots
             if isinstance(root, str) and (await run_blocking(data.safe_path, app, root))[0]]
    if not roots:
        return _error(403, 'forbidden', 'No safe roots')
    rows = await run_blocking(data.doctor_dry_run, roots, template=body.template or '{title}',
                               limit=body.limit)
    return _ok({'rows': rows, 'count': len(rows)})


def _ok(payload=None, *, headers=None):
    from oneirodex.utils.api_contract import api_ok_payload
    return JSONResponse(api_ok_payload(payload or {}), headers=headers)


def _login_redirect(app, request, login_manager, auth):
    from .oidc_status import _login_redirect as redirect
    return redirect(app, request, login_manager, auth, include_next=True)


def _admin_redirect(app, request, login_manager, auth):
    from .oidc_status import _login_redirect as redirect
    return redirect(app, request, login_manager, auth, message='You must be an admin to access this page.',
                    category='danger', include_next=False)
