"""The steps every hand-written native route shares.

``JsonRoutes`` (``json_routes.py``) does all of a small JSON endpoint in one
place. Routes that are written out by hand, because they answer with pages,
redirects, files or older response shapes, still need the same few steps:
resolve who is calling, answer with the API error envelope, and finish the
response with the session cookie and security headers. Those steps live here
once instead of as a private copy in each route module.
"""
from __future__ import annotations

from functools import wraps
import sys

from starlette.responses import JSONResponse

from .request_auth import request_auth_context


def resolve_auth(request, flask_app, find_user, find_token, commit_token_touch,
                 load_user_id=None, login_manager=None):
    """Resolve the session or bearer token behind ``request``."""
    return request_auth_context(
        request, flask_app.config, find_user=find_user, find_token=find_token,
        commit_token_touch=commit_token_touch, load_user_id=load_user_id,
        login_manager=login_manager,
    )


def json_error(message, code, status=None, **fields):
    """The API error envelope as a response; ``status`` defaults from ``code``."""
    from oneirodex.utils.api_contract import api_error_payload

    payload, resolved = api_error_payload(message, code=code, status=status, **fields)
    return JSONResponse(payload, status_code=resolved)


def status_error(status, code, message, **fields):
    """:func:`json_error` for callers that lead with the HTTP status."""
    return json_error(message, code, status, **fields)


def finish_response(response, flask_app, request=None, auth=None):
    """Add the session cookie when it changed, the security headers, and an
    empty body for HEAD. Returns ``response``."""
    if auth is not None and auth.should_set_session_cookie:
        from .oidc_status import _set_session_cookie

        _set_session_cookie(response, flask_app, auth)
    from oneirodex.utils.security_headers import security_header_values

    for key, value in security_header_values(flask_app.config).items():
        response.headers.setdefault(key, value)
    if request is not None and request.method == 'HEAD':
        response.body = b''
    return response


def closes_scope_on_error(handler):
    """For handlers that open the database scope in ``_authorize`` and close it
    in ``_finish``: an error between the two would leave the scope, and its
    database connection, open. ``_authorize`` records it on
    ``request.state.open_scope``."""
    @wraps(handler)
    async def wrapped(**kwargs):  # FastAPI passes every argument by name
        try:
            return await handler(**kwargs)
        except BaseException:
            scope = getattr(kwargs['request'].state, 'open_scope', None)
            if scope is not None:
                scope.__exit__(*sys.exc_info())
            raise
    return wrapped
