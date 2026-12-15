"""Small JSON endpoints on the native app with the shared auth rules.

The harvest features add many little member and admin endpoints. Each one
needs the same steps: resolve the session or bearer token, check CSRF on a
write, check the token scope, check the role, read a bounded JSON body, run the
handler off the event loop inside the database scope, and answer with the API
envelope plus the security headers. ``JsonRoutes.add`` does those steps once.

A handler is a plain function ``handler(ctx) -> dict | (dict, status)`` and may
raise :class:`ApiFailure`. It runs in a worker thread, so blocking database
calls are fine there.
"""
from __future__ import annotations

import json
from contextlib import nullcontext
from dataclasses import dataclass, field
from typing import Any, Callable

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import JSONResponse, Response

from .bounded_request_body import BODY_TOO_LARGE, read_bounded_body
from .oidc_status import _login_redirect
from .request_auth import request_auth_context

DEFAULT_MAX_BODY = 64 * 1024
_WRITE_METHODS = frozenset({'POST', 'PUT', 'PATCH', 'DELETE'})


class ApiFailure(Exception):
    """A handled error: becomes the API error envelope with this code."""

    def __init__(self, message: str, code: str = 'bad_request', detail: Any = None):
        super().__init__(message)
        self.message = message
        self.code = code
        self.detail = detail


@dataclass
class JsonContext:
    request: Request
    user: Any
    token: Any
    method: str
    path_params: dict
    query: dict
    body: Any = None
    flask_app: Any = None
    extra: dict = field(default_factory=dict)


class JsonRoutes:
    """Collects JSON endpoints for one feature and mounts them together."""

    def __init__(self, flask_app, *, find_user: Callable[[int], Any | None],
                 find_token: Callable[[str], Any | None],
                 commit_token_touch: Callable[[Any], None],
                 load_user_id: Callable[[str], Any | None] | None = None,
                 login_manager: Any | None = None,
                 database_scope: Callable[[Any], Any] | None = None, **_ignored):
        self.flask_app = flask_app
        self.find_user = find_user
        self.find_token = find_token
        self.commit_token_touch = commit_token_touch
        self.load_user_id = load_user_id
        self.login_manager = login_manager
        self.database_scope = database_scope
        self.router = APIRouter()

    def add(self, path: str, methods: list[str], handler: Callable[[JsonContext], Any], *,
            role: str = 'child', read_scope: str | None = 'read:library',
            write_scope: str | None = 'write:library', max_body: int = DEFAULT_MAX_BODY,
            anonymous: bool = False, csrf: bool = True, raw_body: bool = False):
        """Register one endpoint.

        ``csrf=False`` is only for anonymous, cookie-free device endpoints whose
        handlers never act as the session user (device pairing start/claim).
        ``raw_body=True`` hands the handler the request bytes instead of JSON.
        """
        if not csrf and not anonymous:
            raise ValueError('csrf=False is only allowed on anonymous routes')
        routes = self

        async def endpoint(request: Request):
            from starlette.concurrency import run_in_threadpool

            body = b''
            if request.method in _WRITE_METHODS:
                # Stop reading at this route's limit: several routes here are
                # anonymous, and nothing has checked the caller yet.
                body = await read_bounded_body(request, max_body)
            return await run_in_threadpool(routes._handle, request, body, handler,
                                           role, read_scope, write_scope, max_body, anonymous,
                                           csrf, raw_body)

        endpoint.__name__ = 'json_' + path.strip('/').replace('/', '_').replace('{', '').replace('}', '')
        allowed = list(methods)
        if 'GET' in allowed and 'HEAD' not in allowed:
            allowed.append('HEAD')
        self.router.add_api_route(path, endpoint, methods=allowed)
        return handler

    def mount(self, app: FastAPI):
        app.include_router(self.router)
        return app

    # -- request handling -------------------------------------------------

    def _handle(self, request, body, handler, role, read_scope, write_scope, max_body, anonymous,
                csrf=True, raw_body=False):
        from oneirodex.utils.api_contract import api_error_payload, api_ok_payload

        flask_app = self.flask_app
        scope = self.database_scope(flask_app) if self.database_scope else nullcontext()
        with scope:
            auth = request_auth_context(
                request, flask_app.config, find_user=self.find_user, find_token=self.find_token,
                commit_token_touch=self.commit_token_touch, load_user_id=self.load_user_id,
                login_manager=self.login_manager,
            )
            response = None
            method = request.method.upper()
            is_write = method in _WRITE_METHODS

            def error(message, code, status=None, detail=None):
                payload, resolved = api_error_payload(message, code=code, status=status, detail=detail)
                return JSONResponse(payload, status_code=resolved)

            if is_write and auth.token is None and csrf:
                from .csrf_compat import csrf_error_response

                response = csrf_error_response(request, auth.session_data, flask_app.config)
            user = auth.user
            if response is None and user is None and not anonymous:
                response = _login_redirect(
                    flask_app, request, self.login_manager, auth,
                    message=getattr(self.login_manager, 'login_message', None),
                    category=getattr(self.login_manager, 'login_message_category', 'message'),
                    include_next=True,
                )
            if response is None and user is not None:
                from oneirodex.utils.role_catalog import role_at_least

                if role != 'child' and not role_at_least(getattr(user, 'role', None), role):
                    response = error('Forbidden', 'forbidden')
                elif auth.token is not None:
                    needed = 'admin' if role == 'admin' else (write_scope if is_write else read_scope)
                    if needed and not auth.has_scope(needed):
                        response = error(f'Missing scope: {needed}', 'forbidden')
            parsed = None
            if response is None and is_write:
                if body is BODY_TOO_LARGE or len(body) > max_body:
                    response = error('Request body is too large.', 'payload_too_large')
                elif raw_body:
                    parsed = body
                elif body:
                    try:
                        parsed = json.loads(body)
                    except ValueError:
                        response = error('Send a JSON body.', 'bad_request')
                else:
                    parsed = {}
            if response is None:
                ctx = JsonContext(
                    request=request, user=user, token=auth.token, method=method,
                    path_params=dict(request.path_params),
                    query={key: value for key, value in request.query_params.items()},
                    body=parsed, flask_app=flask_app,
                )
                try:
                    result = handler(ctx)
                    status = 200
                    if isinstance(result, tuple):
                        result, status = result
                    if isinstance(result, Response):
                        response = result
                    else:
                        response = JSONResponse(api_ok_payload(result or {}), status_code=status)
                except ApiFailure as exc:
                    _rollback()
                    response = error(exc.message, exc.code, detail=exc.detail)
                except Exception:  # noqa: BLE001 -- never leak internals
                    _rollback()
                    import logging

                    logging.getLogger(__name__).exception('JSON route failed: %s', request.url.path)
                    response = error('An error occurred while processing your request', 'internal')

            if auth.should_set_session_cookie:
                from .oidc_status import _set_session_cookie

                _set_session_cookie(response, flask_app, auth)
            from oneirodex.utils.security_headers import security_header_values

            for key, value in security_header_values(flask_app.config).items():
                response.headers.setdefault(key, value)
            response.headers.setdefault('Cache-Control', 'no-store')
            if method == 'HEAD':
                response.body = b''
            return response


def _rollback():
    try:
        from oneirodex.runtime_native.db_session import native_db as db

        db.session.rollback()
    except Exception:  # noqa: BLE001
        pass


def require_game(ctx: JsonContext, game_uuid: str | None = None):
    """The game this member may see, else ApiFailure(not_found)."""
    from sqlalchemy import select

    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.models import Game
    from oneirodex.utils.library_acl import user_can_access_game

    uuid = game_uuid or ctx.path_params.get('game_uuid')
    game = db.session.execute(select(Game).filter_by(uuid=uuid)).scalars().first() if uuid else None
    if game is None or not user_can_access_game(ctx.user, game):
        raise ApiFailure('Game not found', 'not_found')
    return game


def body_dict(ctx: JsonContext) -> dict:
    if not isinstance(ctx.body, dict):
        raise ApiFailure('Send a JSON object.', 'bad_request')
    return ctx.body
