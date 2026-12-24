"""Native read-only artwork and patch-catalog provider listings."""
from __future__ import annotations

from fastapi import APIRouter, FastAPI

from .json_routes import JsonRoutes, refuse_json, refuse_to_login


class ProviderCatalogData:
    """Adapter for provider registries and the patch-catalog config snapshot."""

    def artwork_providers(self) -> list[dict]:
        from oneirodex.utils.providers import list_providers

        return list_providers()

    def patch_catalog(self, config: dict) -> dict:
        from oneirodex.utils.patch_catalog.registry import list_patch_providers

        enabled = str(config.get('ENABLE_PATCH_CATALOG', '')).lower() in (
            '1', 'true', 'yes', 'on'
        )
        return {
            'module_enabled': enabled,
            'catalog_path': (config.get('PATCH_CATALOG_PATH') or '') or None,
            'providers': list_patch_providers(),
        }


def create_provider_catalog_reads_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    data = data_access or ProviderCatalogData()
    routes = JsonRoutes(flask_app, **wiring, defaults={
        'role': 'admin', 'envelope': False, 'no_store': False, 'errors': 'propagate',
        'below_role': refuse_to_login(
            message='You must be an admin to access this page.', category='danger',
            include_next=False,
        ),
        'missing_scope': refuse_json('This token does not have the admin scope'),
    })

    routes.add('/api/providers', ['GET'], lambda ctx: {'providers': data.artwork_providers()})
    # Keep the legacy raw payload (no api_ok envelope) and field names.
    routes.add('/api/patch-catalog/providers', ['GET'],
               lambda ctx: data.patch_catalog(flask_app.config))
    return routes.router



def mount_provider_catalog_reads_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_provider_catalog_reads_router(flask_app, **kwargs))
    return app
