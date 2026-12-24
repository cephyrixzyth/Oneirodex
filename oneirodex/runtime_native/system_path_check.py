"""Native path-availability API with the legacy allowed-root policy."""
from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, FastAPI
from starlette.responses import JSONResponse

from .acquire_status import _login_redirect
from .json_routes import JsonRoutes
from .query_compat import first_query_value
from .route_plumbing import status_error as _error


class PathAvailabilityData:
    def allowed_bases(self, flask_app):
        from oneirodex.utils.security import get_allowed_base_directories

        return get_allowed_base_directories(flask_app)

    def validate(self, path, bases, logger=None):
        from oneirodex.utils.security import is_safe_path

        return is_safe_path(path, bases, logger=logger)

    def exists(self, path):
        return Path(path).resolve().exists()


def create_system_path_check_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    data = data_access or PathAvailabilityData()
    routes = JsonRoutes(flask_app, **wiring)

    def check_path_availability(ctx):
        path = (first_query_value(ctx.request.query_params, 'full_disk_path') or '').strip()
        if not path:
            return _error(400, 'bad_request', 'Path parameter required', available=False)
        try:
            bases = data.allowed_bases(flask_app)
            if not bases:
                flask_app.logger.error('No allowed base directories configured')
                return _error(500, 'internal', 'Service configuration error', available=False)
            safe, message = data.validate(path, bases, flask_app.logger)
            if not safe:
                return _error(403, 'forbidden', message, available=False)
            return JSONResponse({'available': bool(data.exists(path))})
        except (OSError, ValueError):
            flask_app.logger.warning('Path existence check failed for validated path')
            return _error(500, 'internal', 'Unable to check path', available=False)
        except Exception:
            flask_app.logger.exception('Path availability check failed')
            return _error(500, 'internal', 'Unable to check path', available=False)

    routes.add(
        '/api/check_path_availability', ['GET'], check_path_availability,
        read_scope=None, no_store=False, errors='propagate',
        signed_out=lambda routes, request, auth, scope=None: _login_redirect(
            flask_app, request, routes.login_manager, auth),
    )
    return routes.router



def mount_system_path_check_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_system_path_check_router(flask_app, **kwargs))
    return app
