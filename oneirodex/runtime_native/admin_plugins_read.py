"""Native admin reads for the local plugin catalogue."""
from __future__ import annotations

from fastapi import APIRouter, FastAPI

from .json_routes import ApiFailure, JsonRoutes, refuse_json, refuse_to_login
from .query_compat import first_query_value


class AdminPluginsData:
    def list(self, category=None):
        from oneirodex.utils.plugins import list_plugins
        return list_plugins(category=category)

    def get(self, plugin_id):
        from oneirodex.utils.plugins import get_plugin
        return get_plugin(plugin_id)


def create_admin_plugins_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    data = data_access or AdminPluginsData()
    routes = JsonRoutes(flask_app, **wiring, defaults={
        'role': 'admin', 'envelope': False, 'no_store': False, 'errors': 'propagate',
        'below_role': refuse_to_login(
            message='You must be an admin to access this page.', category='danger',
            include_next=False,
        ),
        'missing_scope': refuse_json('This token does not have the admin scope'),
    })

    def plugin_list(ctx):
        return {'plugins': data.list(first_query_value(ctx.request.query_params, 'category'))}

    def plugin_detail(ctx):
        item = data.get(ctx.path_params['plugin_id'])
        if item is None:
            raise ApiFailure('Not found', 'not_found')
        return item

    routes.add('/api/plugins', ['GET'], plugin_list)
    routes.add('/api/plugins/{plugin_id}', ['GET'], plugin_detail)
    return routes.router


def mount_admin_plugins_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_admin_plugins_router(flask_app, **kwargs))
    return app
