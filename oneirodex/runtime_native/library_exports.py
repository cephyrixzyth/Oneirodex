"""Native FastAPI exports: ES-DE, Pegasus, RetroArch playlists and a spreadsheet."""
from __future__ import annotations

from contextlib import nullcontext
from typing import Any, Callable

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import JSONResponse, Response

from .oidc_status import _login_redirect, _set_session_cookie
from .request_auth import request_auth_context, require_bearer_scope
from .query_compat import first_query_value
from .off_loop import run_blocking


class LibraryExportData:
    def _games(self, user, platform):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game, Library
        from oneirodex.platform import LibraryPlatform
        from oneirodex.utils.library_acl import apply_game_access_filters
        from sqlalchemy.orm import joinedload

        query = apply_game_access_filters(db.session.query(Game), user)
        query = query.join(Library).options(joinedload(Game.library))
        if platform:
            requested = str(platform).strip().lower()
            member = next((item for item in LibraryPlatform if (
                item.name.lower() == requested or item.value.lower() == requested
            )), None)
            if member is None:
                return []
            query = query.filter(Library.platform == member)
        # No silent row cap: exports contain every authorized matching title.
        # yield_per bounds ORM buffering while the builders consume the rows.
        return query.order_by(Game.name.asc(), Game.uuid.asc()).yield_per(250)

    def _rows(self, games, flask_app):
        from oneirodex.utils.frontend_export import portable_export_path
        from oneirodex.utils.security import get_allowed_base_directories

        roots = get_allowed_base_directories(flask_app)

        def iter_rows():
            for game in games:
                yield {
                    'uuid': game.uuid,
                    'name': game.name,
                    'summary': getattr(game, 'summary', None) or '',
                    'path': portable_export_path(
                        getattr(game, 'full_disk_path', None) or '', library_roots=roots,
                    ) or game.name,
                    'cover_url': getattr(game, 'cover', None) or '',
                    'developer': '', 'publisher': '', 'genre': '',
                }

        return iter_rows(), roots

    def esde(self, user, platform, flask_app):
        from oneirodex.utils.frontend_export import build_es_de_gamelist

        games = self._games(user, platform or None)
        rows, roots = self._rows(games, flask_app)
        return build_es_de_gamelist(
            rows, system=platform or 'all', library_roots=roots,
        )

    def pegasus(self, user, platform, flask_app):
        from oneirodex.utils.frontend_export import build_pegasus_metadata

        collection = platform or 'Library'
        games = self._games(user, collection if collection != 'Library' else None)
        rows, roots = self._rows(games, flask_app)
        return build_pegasus_metadata(
            rows, collection=collection, library_roots=roots,
        )

    def retroarch(self, user, platform, folder):
        from oneirodex.utils.retroarch_playlists import as_zip, build

        return as_zip(build(self._games(user, platform or None), folder))

    def sheet(self, user, platform):
        from oneirodex.utils.library_sheet import build

        # Excel knows by the mark at the start that the file is UTF-8.
        return '\ufeff' + build(user, self._games(user, platform or None))


def create_library_export_router(
    flask_app, *, find_user: Callable[[int], Any | None],
    find_token: Callable[[str], Any | None], commit_token_touch: Callable[[Any], None],
    load_user_id=None, login_manager=None, data_access=None, database_scope=None,
) -> APIRouter:
    router = APIRouter()
    data = data_access or LibraryExportData()

    @router.api_route('/api/export/esde', methods=['GET', 'HEAD'])
    async def export_esde(request: Request):
        platform = (first_query_value(request.query_params, 'platform') or '').strip()
        return await _export(
            request, flask_app, data, 'esde', platform, find_user, find_token,
            commit_token_touch, load_user_id, login_manager, database_scope,
        )

    @router.api_route('/api/export/pegasus', methods=['GET', 'HEAD'])
    async def export_pegasus(request: Request):
        platform = (first_query_value(request.query_params, 'platform') or '').strip()
        return await _export(
            request, flask_app, data, 'pegasus', platform, find_user, find_token,
            commit_token_touch, load_user_id, login_manager, database_scope,
        )

    @router.api_route('/api/export/csv', methods=['GET', 'HEAD'])
    async def export_csv(request: Request):
        platform = (first_query_value(request.query_params, 'platform') or '').strip()
        return await _export(
            request, flask_app, data, 'csv', platform, find_user, find_token,
            commit_token_touch, load_user_id, login_manager, database_scope,
        )

    @router.api_route('/api/export/retroarch', methods=['GET', 'HEAD'])
    async def export_retroarch(request: Request):
        platform = (first_query_value(request.query_params, 'platform') or '').strip()
        return await _export(
            request, flask_app, data, 'retroarch', platform, find_user, find_token,
            commit_token_touch, load_user_id, login_manager, database_scope,
        )

    return router


async def _export(
    request, flask_app, data, format_name, platform, find_user, find_token,
    commit_token_touch, load_user_id, login_manager, database_scope,
):
    scope = database_scope(flask_app) if database_scope else nullcontext()
    with scope:
        auth = await run_blocking(request_auth_context,
            request, flask_app.config, find_user=find_user, find_token=find_token,
            commit_token_touch=commit_token_touch, load_user_id=load_user_id,
            login_manager=login_manager,
        )
        if auth.user is None:
            response = _login_redirect(flask_app, request, login_manager, auth)
        else:
            response = require_bearer_scope(auth, 'read:library')
        if auth.user is not None and response is None:
            try:
                if format_name == 'esde':
                    content = await run_blocking(data.esde, auth.user, platform, flask_app)
                    filename = f'gamelist-{platform or "all"}.xml'
                    media_type = 'application/xml'
                elif format_name == 'csv':
                    content = await run_blocking(data.sheet, auth.user, platform)
                    filename, media_type = 'oneirodex-library.csv', 'text/csv; charset=utf-8'
                elif format_name == 'retroarch':
                    folder = first_query_value(request.query_params, 'folder')
                    content = await run_blocking(data.retroarch, auth.user, platform, folder)
                    filename, media_type = 'oneirodex-retroarch-playlists.zip', 'application/zip'
                else:
                    content = await run_blocking(data.pegasus, auth.user, platform, flask_app)
                    collection = platform or 'Library'
                    filename = f'metadata-{collection}.pegasus.txt'
                    media_type = 'text/plain'
                response = Response(
                    content, media_type=media_type,
                    headers={'Content-Disposition': f'attachment; filename="{filename}"'},
                )
            except ValueError as exc:
                from oneirodex.utils.api_contract import api_error_payload
                payload, status = api_error_payload(str(exc), code='bad_request')
                response = JSONResponse(payload, status_code=status)
            except Exception:  # noqa: BLE001 — export errors use shared safe API shape
                from oneirodex.utils.api_contract import api_error_payload
                payload, status = api_error_payload('Failed to export library', code='internal')
                response = JSONResponse(payload, status_code=status)
        if auth.should_set_session_cookie:
            _set_session_cookie(response, flask_app, auth)
        from oneirodex.utils.security_headers import security_header_values
        for key, value in security_header_values(flask_app.config).items():
            response.headers.setdefault(key, value)
        if request.method == 'HEAD' and response.status_code == 200:
            response.body = b''
        return response


def mount_library_export_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_library_export_router(flask_app, **kwargs))
    return app
