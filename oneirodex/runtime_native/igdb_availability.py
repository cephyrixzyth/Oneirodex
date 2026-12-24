"""FastAPI read for checking whether an IGDB id is already in the library."""
from __future__ import annotations

from fastapi import FastAPI
from starlette.responses import JSONResponse

from .json_routes import JsonRoutes
from .query_compat import first_query_value


class IgdbAvailabilityData:
    def exists(self, igdb_id: int) -> bool:
        from oneirodex.utils.game_core import check_existing_game_by_igdb_id

        return check_existing_game_by_igdb_id(igdb_id) is not None

    def cover_url(self, igdb_id: int):
        from oneirodex.utils.igdb_api import get_cover_thumbnail_url

        return get_cover_thumbnail_url(igdb_id)


def _igdb_id(ctx):
    raw = first_query_value(ctx.request.query_params, 'igdb_id')
    try:
        return int(raw) if raw is not None else None
    except (TypeError, ValueError):
        return None


def create_igdb_availability_router(flask_app, *, data_access=None, **wiring):
    from .acquire_status import _login_redirect

    data = data_access or IgdbAvailabilityData()
    routes = JsonRoutes(flask_app, **wiring, defaults={
        'read_scope': None, 'envelope': False, 'no_store': False, 'errors': 'propagate',
        'signed_out': lambda routes, request, auth, scope=None: _login_redirect(
            flask_app, request, routes.login_manager, auth),
    })

    def check_igdb_id(ctx):
        igdb_id = _igdb_id(ctx)
        if igdb_id is None:
            from oneirodex.utils.api_contract import api_error_payload

            payload, status = api_error_payload(
                'Invalid request', code='bad_request', available=False,
            )
            return JSONResponse(payload, status_code=status)
        try:
            return {'available': not data.exists(igdb_id)}
        except Exception:  # noqa: BLE001 — keep database details private
            return _api_error('Could not check the IGDB id.', 'internal', None)

    def get_cover_thumbnail(ctx):
        igdb_id = _igdb_id(ctx)
        if igdb_id is None or igdb_id < 0:
            return _api_error('Invalid input. The ID must be numeric.', 'bad_request', 400)
        try:
            cover_url = data.cover_url(igdb_id)
        except Exception:  # noqa: BLE001 — no provider internals in client error
            cover_url = None
        if cover_url:
            return {'cover_url': cover_url}
        return _api_error('Cover URL could not be retrieved.', 'not_found', 404)

    routes.add('/api/check_igdb_id', ['GET'], check_igdb_id)
    routes.add('/api/get_cover_thumbnail', ['GET'], get_cover_thumbnail)
    return routes.router


def _api_error(message, code, status):
    from oneirodex.utils.api_contract import api_error_payload

    payload, response_status = api_error_payload(message, code=code, status=status)
    return JSONResponse(payload, status_code=response_status)


def mount_igdb_availability_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_igdb_availability_router(flask_app, **kwargs))
    return app
