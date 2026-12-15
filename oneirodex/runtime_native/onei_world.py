"""Native FastAPI read route for Onei's household city (chapter progress)."""
from __future__ import annotations

from contextlib import nullcontext
from typing import Any, Callable

from fastapi import APIRouter, FastAPI, Request

from .account_summary import _native_error, _native_success
from .acquire_status import _login_redirect
from .oidc_status import _set_session_cookie
from .request_auth import request_auth_context


class OneiWorldData:
    def state(self) -> dict:
        from oneirodex.utils.onei_world import world_state

        return world_state()


def create_onei_world_router(
    flask_app,
    *,
    find_user: Callable[[int], Any | None],
    find_token: Callable[[str], Any | None],
    commit_token_touch: Callable[[Any], None],
    load_user_id: Callable[[str], Any | None] | None = None,
    login_manager: Any | None = None,
    data_access=None,
    database_scope: Callable[[Any], Any] | None = None,
) -> APIRouter:
    """GET/HEAD for any signed-in member; tokens need read:library."""
    router = APIRouter()
    data = data_access or OneiWorldData()

    @router.api_route('/api/onei/world', methods=['GET', 'HEAD'])
    def onei_world(request: Request):
        scope = database_scope(flask_app) if database_scope else nullcontext()
        with scope:
            auth = request_auth_context(
                request,
                flask_app.config,
                find_user=find_user,
                find_token=find_token,
                commit_token_touch=commit_token_touch,
                load_user_id=load_user_id,
                login_manager=login_manager,
            )
            if auth.user is None:
                response = _login_redirect(flask_app, request, login_manager, auth)
            elif auth.token is not None and not auth.has_scope('read:library'):
                response = _native_error(
                    'This token does not have the required library scope', 'forbidden',
                    config=flask_app.config,
                )
            else:
                response = _native_success(data.state(), config=flask_app.config)
                if auth.should_set_session_cookie:
                    _set_session_cookie(response, flask_app, auth)

            from oneirodex.utils.security_headers import security_header_values

            for key, value in security_header_values(flask_app.config).items():
                response.headers.setdefault(key, value)
            response.headers['Cache-Control'] = 'private, no-store'
            if request.method == 'HEAD':
                response.body = b''
            return response

    return router


def mount_onei_world_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_onei_world_router(flask_app, **kwargs))
    return app
