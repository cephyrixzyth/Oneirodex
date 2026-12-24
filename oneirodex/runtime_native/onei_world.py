"""Native FastAPI read route for Onei's household city (chapter progress)."""
from __future__ import annotations

from fastapi import APIRouter, FastAPI

from .account_summary import _native_error, _native_success
from .acquire_status import _login_redirect
from .json_routes import JsonRoutes


class OneiWorldData:
    def state(self) -> dict:
        from oneirodex.utils.onei_world import world_state

        return world_state()


def _private(response):
    response.headers['Cache-Control'] = 'private, no-store'
    return response


def create_onei_world_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    """GET/HEAD for any signed-in member; tokens need read:library."""
    data = data_access or OneiWorldData()
    routes = JsonRoutes(flask_app, **wiring)
    routes.add(
        '/api/onei/world', ['GET'],
        lambda ctx: _private(_native_success(data.state(), config=flask_app.config)),
        signed_out=lambda routes, request, auth, scope=None: _private(
            _login_redirect(flask_app, request, routes.login_manager, auth)),
        missing_scope=lambda routes, request, auth, scope=None: _private(_native_error(
            'This token does not have the required library scope', 'forbidden',
            config=flask_app.config,
        )),
        errors='propagate',
    )
    return routes.router


def mount_onei_world_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_onei_world_router(flask_app, **kwargs))
    return app
