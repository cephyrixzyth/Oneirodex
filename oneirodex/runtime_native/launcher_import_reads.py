"""Native authenticated read for supported launcher import formats."""
from __future__ import annotations

from fastapi import APIRouter, FastAPI

from .json_routes import JsonRoutes


class LauncherImportReadData:
    def formats(self):
        from oneirodex.utils.launcher_imports import FORMATS
        return [{'id': item.key, 'name': item.name, 'store': item.store}
                for item in FORMATS.values()]


def create_launcher_import_read_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    data = data_access or LauncherImportReadData()
    routes = JsonRoutes(flask_app, **wiring)
    routes.add(
        '/api/imports/launchers', ['GET'], lambda ctx: {'launchers': data.formats()},
        read_scope=None, no_store=False, errors='propagate',
    )
    return routes.router


def mount_launcher_import_read_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_launcher_import_read_router(flask_app, **kwargs))
    return app
