"""Small JSON endpoints on the native app with the shared auth rules.

The harvest features add many little member and admin endpoints. Each one
needs the same steps: resolve the session or bearer token, check CSRF on a
write, check the token scope, check the role, read a bounded JSON body, run the
handler off the event loop inside the database scope, and answer with the API
envelope plus the security headers. ``JsonRoutes.add`` does those steps once.

A handler is a plain function ``handler(ctx) -> dict | (dict, status)`` and may
raise :class:`ApiFailure`. It runs in a worker thread, so blocking database
calls are fine there.

Routes that predate this module refuse callers in their own words (a redirect
to the sign-in page for a signed-in non-admin, "Admin required", a CSRF error
page). ``add`` takes those as options, each defaulting to this module's own
answer, so such a route keeps what it says while the checks themselves run
here: see ``ROUTE_DEFAULTS`` and the ``refuse_*`` helpers below.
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
from .unstorable_values import MESSAGE as UNSTORABLE_MESSAGE, is_unstorable, json_has_nul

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
    #: The resolved request auth (session data, token, scopes).
    auth: Any = None


# -- how a route says no ----------------------------------------------------
#
# A refusal is ``refuse(routes, request, auth, scope=None) -> Response``.

def refuse_json(message: str, code: str = 'forbidden', status: int | None = None, **fields):
    """Refuse with the API error envelope. ``{scope}`` in the message is filled in."""
    def refuse(routes, request, auth, scope=None):
        from oneirodex.utils.api_contract import api_error_payload

        text = message.format(scope=scope) if '{scope}' in message else message
        payload, resolved = api_error_payload(text, code=code, status=status, **fields)
        return JSONResponse(payload, status_code=resolved)
    return refuse


_LOGIN_DEFAULT = object()


def refuse_to_login(*, message: Any = _LOGIN_DEFAULT, category: str | None = None,
                    include_next: bool = True):
    """Refuse the way a page does: to the sign-in page, or 403 JSON on API paths."""
    def refuse(routes, request, auth, scope=None):
        kwargs: dict[str, Any] = {'include_next': include_next}
        if message is not _LOGIN_DEFAULT:
            kwargs['message'] = message
        if category is not None:
            kwargs['category'] = category
        return _login_redirect(routes.flask_app, request, routes.login_manager, auth, **kwargs)
    return refuse


def refuse_missing_scope_detail(routes, request, auth, scope=None):
    """``Missing scope: <scope>`` with the scope repeated in ``detail``."""
    from .request_auth import require_bearer_scope

    return require_bearer_scope(auth, scope)


#: Every option ``JsonRoutes.add`` accepts, with this module's own answer.
ROUTE_DEFAULTS: dict[str, Any] = {
    # who may call
    'role': 'child',                # lowest role allowed
    'anonymous': False,             # True: signed-out callers reach the handler
    'read_scope': 'read:library',   # token scope for GET/HEAD (None: any token)
    'write_scope': 'write:library',  # token scope for writes (None: any token)
    'admin_scope': 'admin',         # token scope when role='admin' (None: use the two above)
    # CSRF on writes: True = browser sessions, 'always' = bearer callers too, False = never
    'csrf': True,
    'csrf_error': 'json',           # 'html': the plain 400 page older admin routes answer with
    # the order the checks run in
    'checks': ('csrf', 'signed_in', 'role', 'scope'),
    # how each check refuses (None: this module's own answer)
    'signed_out': None,             # default: to the sign-in page, with ?next=
    'below_role': None,             # default: 403 "Forbidden"
    'missing_scope': None,          # default: 403 "Missing scope: <scope>"
    # the request body
    'max_body': DEFAULT_MAX_BODY,
    'raw_body': False,              # True: ctx.body is the bytes
    'body_after_checks': False,     # True: nothing is read until the caller has passed the checks
    'oversize': 'refuse',           # 'handler': ctx.body is BODY_TOO_LARGE and the handler answers
    # the response
    'envelope': True,               # False: a returned dict is sent as it is
    'no_store': True,               # False: leave Cache-Control to the handler
    'errors': 'envelope',           # 'propagate': an unexpected error reaches the app's handler
}
_CHECKS = frozenset(ROUTE_DEFAULTS['checks'])


class JsonRoutes:
    """Collects JSON endpoints for one feature and mounts them together."""

    def __init__(self, flask_app, *, find_user: Callable[[int], Any | None],
                 find_token: Callable[[str], Any | None],
                 commit_token_touch: Callable[[Any], None],
                 load_user_id: Callable[[str], Any | None] | None = None,
                 login_manager: Any | None = None,
                 database_scope: Callable[[Any], Any] | None = None,
                 defaults: dict[str, Any] | None = None,
                 authenticate: Callable[..., Any] | None = None, **_ignored):
        unknown = set(defaults or ()) - set(ROUTE_DEFAULTS)
        if unknown:
            raise TypeError(f'Unknown route option(s): {sorted(unknown)}')
        #: Options every route added here starts from, before its own.
        self.defaults = dict(defaults or {})
        #: Resolves the caller. A module whose tests swap its own
        #: ``request_auth_context`` passes a call through that name.
        self.authenticate = authenticate or request_auth_context
        self.flask_app = flask_app
        self.find_user = find_user
        self.find_token = find_token
        self.commit_token_touch = commit_token_touch
        self.load_user_id = load_user_id
        self.login_manager = login_manager
        self.database_scope = database_scope
        self.router = APIRouter()

    def add(self, path: str, methods: list[str], handler: Callable[[JsonContext], Any],
            **options):
        """Register one endpoint. Options are the keys of ``ROUTE_DEFAULTS``.

        ``csrf=False`` is only for anonymous, cookie-free device endpoints whose
        handlers never act as the session user (device pairing start/claim).
        ``raw_body=True`` hands the handler the request bytes instead of JSON.
        """
        unknown = set(options) - set(ROUTE_DEFAULTS)
        if unknown:
            raise TypeError(f'Unknown route option(s): {sorted(unknown)}')
        policy = {**ROUTE_DEFAULTS, **self.defaults, **options}
        if not policy['csrf'] and not policy['anonymous']:
            raise ValueError('csrf=False is only allowed on anonymous routes')
        if policy['csrf'] not in (True, False, 'always'):
            raise ValueError("csrf is True, False or 'always'")
        checks = tuple(policy['checks'])
        if set(checks) != _CHECKS or len(checks) != len(_CHECKS):
            raise ValueError(f'checks must be an order of {sorted(_CHECKS)}')
        routes = self
        max_body = policy['max_body']

        async def endpoint(request: Request):
            from starlette.concurrency import run_in_threadpool

            body = None if policy['body_after_checks'] else b''
            if body is not None and request.method in _WRITE_METHODS:
                # Stop reading at this route's limit: several routes here are
                # anonymous, and nothing has checked the caller yet.
                body = await read_bounded_body(request, max_body)
            return await run_in_threadpool(routes._handle, request, body, handler, policy)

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

    def _handle(self, request, body, handler, policy):
        from oneirodex.utils.api_contract import api_error_payload, api_ok_payload

        flask_app = self.flask_app
        role = policy['role']
        max_body = policy['max_body']
        scope = self.database_scope(flask_app) if self.database_scope else nullcontext()
        with scope:
            auth = self.authenticate(
                request, flask_app.config, find_user=self.find_user, find_token=self.find_token,
                commit_token_touch=self.commit_token_touch, load_user_id=self.load_user_id,
                login_manager=self.login_manager,
            )
            method = request.method.upper()
            is_write = method in _WRITE_METHODS
            user = auth.user

            def error(message, code, status=None, detail=None):
                payload, resolved = api_error_payload(message, code=code, status=status, detail=detail)
                return JSONResponse(payload, status_code=resolved)

            def check_csrf():
                if not is_write or not policy['csrf']:
                    return None
                if auth.token is not None and policy['csrf'] != 'always':
                    return None
                from .csrf_compat import csrf_error_response, csrf_html_error_response

                refused = csrf_error_response(request, auth.session_data, flask_app.config)
                if refused is not None and policy['csrf_error'] == 'html':
                    refused = csrf_html_error_response(refused)
                return refused

            def check_signed_in():
                if user is not None or policy['anonymous']:
                    return None
                if policy['signed_out'] is not None:
                    return policy['signed_out'](self, request, auth)
                return _login_redirect(
                    flask_app, request, self.login_manager, auth,
                    message=getattr(self.login_manager, 'login_message', None),
                    category=getattr(self.login_manager, 'login_message_category', 'message'),
                    include_next=True,
                )

            def check_role():
                if user is None or role == 'child':
                    return None
                from oneirodex.utils.role_catalog import role_at_least

                if role_at_least(getattr(user, 'role', None), role):
                    return None
                if policy['below_role'] is not None:
                    return policy['below_role'](self, request, auth)
                return error('Forbidden', 'forbidden')

            def check_scope():
                if user is None or auth.token is None:
                    return None
                needed = policy['write_scope'] if is_write else policy['read_scope']
                if role == 'admin' and policy['admin_scope'] is not None:
                    needed = policy['admin_scope']
                if not needed or auth.has_scope(needed):
                    return None
                if policy['missing_scope'] is not None:
                    return policy['missing_scope'](self, request, auth, scope=needed)
                return error(f'Missing scope: {needed}', 'forbidden')

            run_check = {'csrf': check_csrf, 'signed_in': check_signed_in,
                         'role': check_role, 'scope': check_scope}
            response = None
            for name in policy['checks']:
                response = run_check[name]()
                if response is not None:
                    break
            parsed = None
            if response is None and is_write and body is None:
                from anyio import from_thread

                body = from_thread.run(read_bounded_body, request, max_body)
            if response is None and is_write:
                too_large = body is BODY_TOO_LARGE or len(body) > max_body
                if too_large and policy['oversize'] == 'handler':
                    parsed = BODY_TOO_LARGE
                elif too_large:
                    response = error('Request body is too large.', 'payload_too_large')
                elif policy['raw_body']:
                    parsed = body
                elif body:
                    try:
                        parsed = json.loads(body)
                    except ValueError:
                        response = error('Send a JSON body.', 'bad_request')
                    if b'\\u0000' in body and json_has_nul(parsed):
                        response = error(UNSTORABLE_MESSAGE, 'bad_request')
                else:
                    parsed = {}
            if response is None:
                ctx = JsonContext(
                    request=request, user=user, token=auth.token, method=method,
                    path_params=dict(request.path_params),
                    query={key: value for key, value in request.query_params.items()},
                    body=parsed, flask_app=flask_app, auth=auth,
                )
                try:
                    result = handler(ctx)
                    status = 200
                    if isinstance(result, tuple):
                        result, status = result
                    if isinstance(result, Response):
                        response = result
                    elif policy['envelope']:
                        response = JSONResponse(api_ok_payload(result or {}), status_code=status)
                    else:
                        response = JSONResponse(result, status_code=status)
                except ApiFailure as exc:
                    _rollback()
                    response = error(exc.message, exc.code, detail=exc.detail)
                except Exception as exc:  # noqa: BLE001 -- never leak internals
                    _rollback()
                    if policy['errors'] == 'propagate':
                        raise
                    import logging

                    logging.getLogger(__name__).exception('JSON route failed: %s', request.url.path)
                    if is_unstorable(exc):
                        response = error(UNSTORABLE_MESSAGE, 'bad_request')
                    else:
                        response = error('An error occurred while processing your request', 'internal')

            if auth.should_set_session_cookie:
                from .oidc_status import _set_session_cookie

                _set_session_cookie(response, flask_app, auth)
            from oneirodex.utils.security_headers import security_header_values

            for key, value in security_header_values(flask_app.config).items():
                response.headers.setdefault(key, value)
            if policy['no_store']:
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
