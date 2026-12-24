"""Native FastAPI Acquire search and send actions."""
from __future__ import annotations

from fastapi import APIRouter, FastAPI
from pydantic import ValidationError
from starlette.responses import JSONResponse

from .acquire_status import _login_redirect
from .json_routes import JsonRoutes, refuse_json, refuse_missing_scope_detail
from .route_plumbing import json_error as _error


class AcquireActionData:
    def arr_enabled(self, *, config=None):
        from oneirodex.utils.module_status import arr_module_on

        return arr_module_on(config=config)

    def debrid_enabled(self):
        from oneirodex.utils.debrid_connectors import debrid_enabled

        return debrid_enabled()

    def search(self, query: str, *, current_label: str):
        from oneirodex.utils.acquire_scoring import (
            rank_acquire_hits, title_looks_like_newer_repack,
        )
        from oneirodex.utils.arr_connectors import search_indexers
        from oneirodex.utils.indexer_registry import indexer_status_summary

        hits = search_indexers(query)
        ranked = rank_acquire_hits([hit.to_dict() for hit in hits], query=query)
        if current_label:
            for row in ranked:
                row['newer_repack'] = title_looks_like_newer_repack(
                    str(row.get('title') or ''), current_label
                )
        return {'q': query, 'results': ranked, 'warnings': list(indexer_status_summary().get('warnings') or [])}

    def validate_url(self, url: str):
        from oneirodex.utils.security import validate_download_client_url

        return validate_download_client_url(url)

    def send(self, url: str, provider: str):
        from oneirodex.utils.arr_connectors import send_to_download_client
        from oneirodex.utils.debrid_connectors import (
            alldebrid_upload_magnet, premiumize_add_magnet,
            real_debrid_add_magnet, torbox_add_magnet,
        )

        if provider in ('qbittorrent', 'transmission', 'sabnzbd', 'nzbget', 'deluge'):
            return send_to_download_client(url, provider=provider)
        if provider == 'real_debrid':
            return real_debrid_add_magnet(url)
        if provider == 'alldebrid':
            return alldebrid_upload_magnet(url)
        if provider == 'premiumize':
            return premiumize_add_magnet(url)
        if provider == 'torbox':
            return torbox_add_magnet(url)
        raise ValueError('Unknown provider')

    def safe_error(self, exc, *, indexer=False):
        from oneirodex.utils.arr_connectors import client_error_message

        return client_error_message(exc, noun='indexer') if indexer else client_error_message(exc)


def create_acquire_actions_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    data = data_access or AcquireActionData()
    routes = JsonRoutes(flask_app, **wiring, defaults={
        'signed_out': _signed_out, 'envelope': False, 'no_store': False, 'errors': 'propagate',
    })

    def acquire_search(ctx):
        request = ctx.request
        if not data.arr_enabled(config=flask_app.config):
            return _error('Arr module disabled', 'forbidden')
        query = (_first(request, 'q') or '').strip()
        current_label = (_first(request, 'current') or '').strip()
        if not query:
            return _error('q required', 'bad_request')
        try:
            return JSONResponse(data.search(query, current_label=current_label))
        except Exception as exc:
            return _error(data.safe_error(exc, indexer=True), 'bad_gateway')

    def acquire_download(ctx):
        body, response = _validated(ctx.body)
        if response is not None:
            return response
        url = (body.url or body.magnet or '').strip()
        provider = (body.provider or 'qbittorrent').strip().lower()
        ok, checked = data.validate_url(url)
        if not ok:
            return _error(checked, 'bad_request')
        url = checked
        if provider in ('qbittorrent', 'transmission', 'sabnzbd', 'nzbget', 'deluge'):
            enabled = data.arr_enabled(config=flask_app.config)
            unavailable_message = 'Arr module disabled'
        elif provider in ('real_debrid', 'alldebrid', 'premiumize', 'torbox'):
            enabled = data.debrid_enabled()
            unavailable_message = 'Debrid disabled'
        else:
            return _error('Unknown provider', 'bad_request')
        if not enabled:
            return _error(unavailable_message, 'forbidden')
        try:
            result = data.send(url, provider)
        except Exception as exc:
            return _error(data.safe_error(exc), 'bad_gateway')
        return _success({'provider': provider, 'result': result})

    routes.add(
        '/api/acquire/search', ['GET'], acquire_search, role='user',
        below_role=refuse_json('Acquire search is not available on child accounts'),
        missing_scope=refuse_missing_scope_detail,
    )
    # A token needs the admin scope here; the old handler never capped the body
    # below the app-wide ceiling and read a malformed one as empty.
    routes.add(
        '/api/acquire/download', ['POST'], acquire_download, role='librarian',
        csrf='always', write_scope='admin',
        below_role=refuse_json('Librarian or admin required'),
        missing_scope=refuse_json('Librarian or admin required'),
        raw_body=True,
        max_body=int(flask_app.config.get('MAX_CONTENT_LENGTH') or 128 * 1024 * 1024),
        body_after_checks=True,
    )
    return routes.router


def mount_acquire_actions_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_acquire_actions_router(flask_app, **kwargs))
    return app


def _signed_out(routes, request, auth, scope=None):
    return _login_redirect(routes.flask_app, request, routes.login_manager, auth)


def _validated(raw_body):
    import json

    from oneirodex.schemas.acquire import AcquireDownloadBody
    from oneirodex.utils.api_contract import api_error_payload
    from oneirodex.utils.validation import format_validation_errors

    try:
        raw = json.loads(raw_body or b'{}')
    except (TypeError, ValueError):
        raw = {}
    try:
        body = AcquireDownloadBody.model_validate(raw if isinstance(raw, dict) else {})
    except ValidationError as exc:
        payload, status = api_error_payload(
            'Invalid request.', code='unprocessable',
            detail=format_validation_errors(exc),
        )
        return None, JSONResponse(payload, status_code=status)
    return body, None


def _first(request, key):
    values = request.query_params.getlist(key)
    return values[0] if values else None


def _success(payload):
    from oneirodex.utils.api_contract import api_ok_payload

    return JSONResponse(api_ok_payload(payload))
