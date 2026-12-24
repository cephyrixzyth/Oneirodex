"""Native FastAPI read routes for member filter catalogues."""
from __future__ import annotations

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from .acquire_status import _login_redirect
from .json_routes import JsonRoutes, refuse_missing_scope_detail


class FilterReadData:
    def __init__(self, flask_app):
        self.flask_app = flask_app

    def bundle(self, user):
        from oneirodex.utils.cache import cache
        from oneirodex.models import GameMode, Genre, PlayerPerspective, Theme
        from oneirodex.utils.filter_catalog import (
            igdb_platforms_payload,
            libraries_payload,
            library_platforms_payload,
            ownership_store_options,
            taxonomy_list,
        )

        cache_key = f'filters_bundle_u{user.id}'
        cached = cache.get(cache_key)
        if cached is not None:
            return cached
        static_url = str(self.flask_app.static_url_path or '/static').rstrip('/')
        app_root = str(self.flask_app.config.get('APPLICATION_ROOT') or '').rstrip('/')
        static_url = f'{app_root}{static_url}/newstyle/default_library.jpg'
        payload = {
            'libraries': libraries_payload(user, fallback_image_url=static_url),
            'libraryPlatforms': library_platforms_payload(
                user, include_completion=False,
            ),
            'igdbPlatforms': igdb_platforms_payload(),
            'genres': taxonomy_list(Genre),
            'themes': taxonomy_list(Theme),
            'gameModes': taxonomy_list(GameMode),
            'playerPerspectives': taxonomy_list(PlayerPerspective),
            'ownershipStores': ownership_store_options(),
        }
        cache.set(cache_key, payload, timeout=60)
        return payload

    def library_platforms(self, user, *, include_completion: bool):
        from oneirodex.utils.filter_catalog import library_platforms_payload

        return library_platforms_payload(user, include_completion=include_completion)

    def taxonomy(self, name: str):
        from oneirodex.models import GameMode, Genre, PlayerPerspective, Theme
        from oneirodex.utils.filter_catalog import igdb_platforms_payload, taxonomy_list

        if name == 'igdb_platforms':
            return igdb_platforms_payload()
        model = {
            'genres': Genre,
            'themes': Theme,
            'game_modes': GameMode,
            'player_perspectives': PlayerPerspective,
        }[name]
        return taxonomy_list(model)


def create_filter_reads_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    data = data_access if data_access is not None else FilterReadData(flask_app)
    routes = JsonRoutes(flask_app, **wiring, defaults={
        'signed_out': lambda routes, request, auth, scope=None: _login_redirect(
            flask_app, request, routes.login_manager, auth),
        'missing_scope': refuse_missing_scope_detail,
        'envelope': False, 'no_store': False, 'errors': 'propagate',
    })

    def filters_bundle(ctx):
        try:
            return data.bundle(ctx.user)
        except Exception:  # noqa: BLE001 — keep filter failures private
            return _api_error('Database error retrieving filters', 'internal')

    def library_platforms(ctx):
        raw = _first_query_value(ctx.request, 'include_completion') or '0'
        include_completion = raw in ('1', 'true', 'yes')
        try:
            return data.library_platforms(ctx.user, include_completion=include_completion)
        except Exception:  # noqa: BLE001 — keep filter failures private
            return _api_error('Database error retrieving library platforms', 'internal')

    def taxonomy(catalogue):
        def read(ctx):
            try:
                return JSONResponse(data.taxonomy(catalogue))
            except SQLAlchemyError as exc:
                from oneirodex.utils.event_logging import log_system_event

                log_system_event(
                    f'Database error fetching {catalogue}: {exc}',
                    event_type='filters_api', event_level='error',
                )
                if catalogue == 'igdb_platforms':
                    message = 'Database error retrieving igdb platforms'
                else:
                    message = f'Database error retrieving {catalogue}'
                return _api_error(message, 'internal')
            except Exception as exc:  # noqa: BLE001 — do not return DB driver details
                from oneirodex.utils.event_logging import log_system_event

                log_system_event(
                    f'Unexpected error fetching {catalogue}: {exc}',
                    event_type='filters_api', event_level='error',
                )
                message = (
                    'Database error retrieving igdb platforms'
                    if catalogue == 'igdb_platforms'
                    else f'Error retrieving {catalogue}'
                )
                return _api_error(message, 'internal')
        return read

    routes.add('/api/filters/bundle', ['GET'], filters_bundle)
    routes.add('/api/library_platforms', ['GET'], library_platforms)
    for catalogue in ('genres', 'themes', 'game_modes', 'player_perspectives', 'igdb_platforms'):
        routes.add(f'/api/{catalogue}', ['GET'], taxonomy(catalogue), read_scope=None)
    return routes.router


def mount_filter_reads_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_filter_reads_router(flask_app, **kwargs))
    return app


def _api_error(message: str, code: str):
    from oneirodex.utils.api_contract import api_error_payload
    from starlette.responses import JSONResponse

    payload, status = api_error_payload(message, code=code)
    return JSONResponse(payload, status_code=status)


def _first_query_value(request: Request, name: str) -> str | None:
    values = request.query_params.getlist(name)
    return values[0] if values else None
