"""The language of a page: `/api/i18n.js` runs before the web apps start."""
from __future__ import annotations

import gzip
import hashlib
import logging
from contextlib import nullcontext
from functools import lru_cache

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import Response

from .query_compat import first_query_value
from .request_auth import request_auth_context

_logger = logging.getLogger(__name__)
COOKIE = 'gt_locale'


def server_default_locale() -> str | None:
    """The language an admin set for people who have not picked one."""
    from oneirodex.utils.global_settings import global_settings_row

    settings = getattr(global_settings_row(), 'settings', None)
    return (settings or {}).get('defaultLanguage') or None


@lru_cache(maxsize=32)
def _built(locale: str, app: str) -> tuple[bytes, bytes, str]:
    from oneirodex.utils.translations import catalog_script

    body = catalog_script(locale, app)
    return body, gzip.compress(body, 6, mtime=0), f'"{hashlib.sha256(body).hexdigest()[:20]}"'


def create_i18n_script_router(
    flask_app, *, find_user, find_token, commit_token_touch,
    load_user_id=None, login_manager=None, database_scope=None,
) -> APIRouter:
    router = APIRouter()

    @router.api_route('/api/i18n.js', methods=['GET', 'HEAD'])
    def i18n_script(request: Request):
        from oneirodex.utils.locale_core import normalize_locale, resolve_locale

        saved = server_default = None
        try:
            with database_scope(flask_app) if database_scope else nullcontext():
                auth = request_auth_context(
                    request, flask_app.config, find_user=find_user, find_token=find_token,
                    commit_token_touch=commit_token_touch, load_user_id=load_user_id,
                    login_manager=login_manager,
                )
                if auth.user is not None:
                    saved = getattr(getattr(auth.user, 'preferences', None), 'locale', None)
                server_default = server_default_locale()
        except Exception:  # noqa: BLE001 — a page without its database still needs words
            _logger.debug('Could not read the saved language', exc_info=True)
        if saved is None:
            # The sign-in page keeps the language last picked in this browser.
            saved = request.cookies.get(COOKIE) or None
        locale = normalize_locale(resolve_locale(
            saved, server_default=server_default,
            accept_language=request.headers.get('accept-language'),
        ))
        app = 'admin' if first_query_value(request.query_params, 'app') == 'admin' else 'member'
        body, packed, etag = _built(locale, app)
        headers = {
            'Cache-Control': 'private, no-cache',
            'Vary': 'Cookie, Accept-Language, Accept-Encoding',
            'ETag': etag,
        }
        from oneirodex.utils.security_headers import security_header_values

        for key, value in security_header_values(flask_app.config).items():
            headers.setdefault(key, value)
        if etag in request.headers.get('if-none-match', ''):
            return Response(status_code=304, headers=headers)
        if 'gzip' in request.headers.get('accept-encoding', ''):
            headers['Content-Encoding'] = 'gzip'
            body = packed
        headers['Content-Length'] = str(len(body))
        return Response(
            b'' if request.method == 'HEAD' else body, headers=headers,
            media_type='text/javascript',
        )

    return router


def mount_i18n_script_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_i18n_script_router(flask_app, **kwargs))
    return app
