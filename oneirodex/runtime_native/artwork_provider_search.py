"""Native read-only artwork provider searches."""
from __future__ import annotations

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import JSONResponse

from .json_routes import JsonRoutes, refuse_json, refuse_to_login
from .query_compat import first_query_value


class ArtworkProviderSearchData:
    """Thin adapter over the existing provider registry and search helpers."""

    def provider(self, provider_id: str):
        from oneirodex.utils.providers import get_provider

        return get_provider(provider_id)

    def pcgamingwiki(self, query: str) -> dict:
        from oneirodex.utils.providers.giantbomb import pcgamingwiki_enrichment

        return pcgamingwiki_enrichment(query)


def create_artwork_provider_search_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    data = data_access or ArtworkProviderSearchData()
    routes = JsonRoutes(flask_app, **wiring, defaults={
        'envelope': False, 'no_store': False, 'errors': 'propagate',
    })
    admin_only = {
        'role': 'admin',
        'below_role': refuse_to_login(
            message='You must be an admin to access this page.', category='danger',
            include_next=False,
        ),
        'missing_scope': refuse_json('This token does not have the admin scope'),
    }

    def error(message: str, code: str, **extra):
        from oneirodex.utils.api_contract import api_error_payload

        payload, status = api_error_payload(message, code=code)
        payload.update(extra)
        return JSONResponse(payload, status_code=status)

    def query_and_limit(request: Request):
        params = request.query_params
        query = (params.get('q') or params.get('query') or '').strip()
        try:
            limit = min(int(params.get('limit') or 20), 50)
        except (TypeError, ValueError):
            limit = 20
        return query, limit

    def search_route(provider_id: str, *, kind: bool = False,
                     disabled_message: str | None = None, meta_quest: bool = False):
        def search(ctx):
            request = ctx.request
            query, limit = query_and_limit(request)
            if not query:
                return error('Query parameter q is required', 'bad_request')
            art_kind = None
            if kind:
                from oneirodex.utils.image_kinds import (
                    STEAMGRIDDB_SEARCH_KINDS, normalize_image_kind,
                )

                art_kind = normalize_image_kind(
                    first_query_value(request.query_params, 'image_type')
                    or first_query_value(request.query_params, 'art_kind')
                    or first_query_value(request.query_params, 'kind'),
                    default='cover',
                )
                if art_kind not in STEAMGRIDDB_SEARCH_KINDS:
                    return error('image_type must be cover, logo, or hero', 'bad_request')
            try:
                provider = data.provider(provider_id)
                if not provider.is_enabled():
                    if meta_quest:
                        return error(
                            'Meta/Quest search requires IGDB credentials.',
                            'unavailable', provider=provider.id,
                            hint=provider.config_hint(),
                        )
                    return error(
                        disabled_message or 'Provider is not configured.',
                        'unavailable', provider=provider.id,
                    )
                results = (
                    provider.search_artwork(query, limit=limit, art_kind=art_kind)
                    if kind else provider.search_covers(query, limit=limit)
                )
                payload = {
                    'provider': provider.id,
                    'query': query,
                    'results': [item.to_dict() for item in results],
                }
                if kind:
                    payload['image_type'] = art_kind
                if meta_quest:
                    payload['ownership_only'] = True
                return payload
            except Exception as exc:
                from oneirodex.utils.providers import ProviderDisabledError

                if isinstance(exc, ProviderDisabledError):
                    return error(exc.message, 'unavailable', provider=exc.provider_id)
                if isinstance(exc, RuntimeError):
                    return error(
                        'Artwork provider request failed', 'bad_gateway', provider=provider_id
                    )
                raise

        routes.add(f'/api/providers/{provider_id}/search', ['GET'], search, **admin_only)

    search_route(
        'steamgriddb', kind=True,
        disabled_message='SteamGridDB is not configured. Set STEAMGRIDDB_API_KEY.',
    )
    search_route(
        'igdb',
        disabled_message='IGDB is not configured. Set IGDB client ID/secret in Integrations.',
    )
    search_route(
        'giantbomb',
        disabled_message='GiantBomb is not configured. Set GIANTBOMB_API_KEY.',
    )
    search_route('meta_quest', meta_quest=True)

    def pcgamingwiki_search(ctx):
        query, _limit = query_and_limit(ctx.request)
        if not query:
            return error('Query parameter q is required', 'bad_request')
        try:
            return data.pcgamingwiki(query)
        except RuntimeError:
            return error('Artwork provider request failed', 'bad_gateway', provider='pcgamingwiki')

    # Any signed-in caller, and a token needs no particular scope.
    routes.add('/api/providers/pcgamingwiki/search', ['GET'], pcgamingwiki_search, read_scope=None)
    return routes.router


def mount_artwork_provider_search_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_artwork_provider_search_router(flask_app, **kwargs))
    return app
