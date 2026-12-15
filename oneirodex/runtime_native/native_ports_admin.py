"""Native FastAPI routes for librarian-added native ports (RECOMP-01).

GET lists the curated seed ports (read-only) and the household's own ports;
PUT replaces the household's list. Admin only; tokens need the admin scope.
"""
from __future__ import annotations

from contextlib import nullcontext
from typing import Any, Callable

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import JSONResponse

from .oidc_status import _login_redirect
from .request_auth import request_auth_context

_MAX_BODY_BYTES = 256 * 1024


class NativePortsAdminData:
    def platforms(self) -> list[str]:
        from oneirodex.platform import LibraryPlatform

        return [member.name for member in LibraryPlatform]

    def read(self) -> dict:
        from oneirodex.utils.native_ports import custom_ports, seed_ports

        seed = [
            {key: value for key, value in port.items() if not key.startswith('_')}
            for port in seed_ports()
        ]
        return {'seed': seed, 'custom': custom_ports(), 'platforms': self.platforms()}

    def save(self, items) -> list[dict]:
        from oneirodex.utils.native_ports import save_custom_ports

        return save_custom_ports(items, platforms=set(self.platforms()))


def create_native_ports_admin_router(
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
    router = APIRouter()
    data = data_access or NativePortsAdminData()

    @router.api_route('/api/admin/native-ports', methods=['GET', 'HEAD', 'PUT'])
    async def native_ports(request: Request):
        from starlette.concurrency import run_in_threadpool

        body = await request.body() if request.method == 'PUT' else b''
        return await run_in_threadpool(handle, request, body)

    def handle(request: Request, body: bytes):
        from oneirodex.utils.api_contract import api_error_payload, api_ok_payload
        from oneirodex.utils.role_catalog import normalize_role

        scope = database_scope(flask_app) if database_scope else nullcontext()
        with scope:
            auth = request_auth_context(
                request, flask_app.config, find_user=find_user, find_token=find_token,
                commit_token_touch=commit_token_touch, load_user_id=load_user_id,
                login_manager=login_manager,
            )
            response = None
            if request.method == 'PUT' and auth.token is None:
                from .csrf_compat import csrf_error_response

                response = csrf_error_response(request, auth.session_data, flask_app.config)
            if response is None:
                user = auth.user
                is_admin = (
                    user is not None
                    and bool(getattr(user, 'is_authenticated', True))
                    and normalize_role(getattr(user, 'role', None) or '') == 'admin'
                )
                if user is None:
                    response = _login_redirect(
                        flask_app, request, login_manager, auth,
                        message=getattr(login_manager, 'login_message', None),
                        category=getattr(login_manager, 'login_message_category', 'message'),
                        include_next=True,
                    )
                elif not is_admin:
                    payload, status = api_error_payload('Admin required', code='forbidden')
                    response = JSONResponse(payload, status_code=status)
                elif auth.token is not None and not auth.has_scope('admin'):
                    payload, status = api_error_payload(
                        'This token does not have the admin scope', code='forbidden',
                    )
                    response = JSONResponse(payload, status_code=status)
                elif request.method == 'PUT':
                    response = _save(data, body, api_error_payload, api_ok_payload)
                else:
                    response = JSONResponse(api_ok_payload(data.read()))

            from oneirodex.utils.security_headers import security_header_values

            for key, value in security_header_values(flask_app.config).items():
                response.headers.setdefault(key, value)
            response.headers['Cache-Control'] = 'no-store'
            if request.method == 'HEAD':
                response.body = b''
            return response

    return router


def _save(data, body: bytes, api_error_payload, api_ok_payload) -> JSONResponse:
    import json

    if len(body) > _MAX_BODY_BYTES:
        payload, status = api_error_payload('That list is too large.', code='payload_too_large')
        return JSONResponse(payload, status_code=status)
    try:
        parsed = json.loads(body or b'{}')
    except ValueError:
        parsed = None
    if not isinstance(parsed, dict) or 'custom' not in parsed:
        payload, status = api_error_payload('Send {"custom": [...]}', code='bad_request')
        return JSONResponse(payload, status_code=status)
    try:
        saved = data.save(parsed['custom'])
    except ValueError as exc:
        payload, status = api_error_payload(str(exc), code='bad_request')
        return JSONResponse(payload, status_code=status)
    return JSONResponse(api_ok_payload({'custom': saved}))


def mount_native_ports_admin_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_native_ports_admin_router(flask_app, **kwargs))
    return app
