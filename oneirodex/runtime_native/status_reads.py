"""Native FastAPI read-only status endpoints for Storage and malware scan."""
from __future__ import annotations

from contextlib import nullcontext
from typing import Any, Callable

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import Response

from .oidc_status import _login_redirect
from .request_auth import request_auth_context


class StorageStatusData:
    def status(self, *, config=None) -> dict:
        from oneirodex.utils.hardlinks import build_storage_status

        app_config = config or {}
        helpers = _flag(app_config.get('ENABLE_HARDLINK_HELPERS'))
        apply_allowed = helpers and _flag(app_config.get('ALLOW_HARDLINK_APPLY'))
        return build_storage_status(
            helpers_enabled=helpers,
            allow_apply=apply_allowed,
            games_path=app_config.get('DATA_FOLDER_GAMES') or '',
        )


class MalwareScanStatusData:
    def status(self, *, config=None) -> dict:
        from oneirodex.utils.malware_scan import module_status

        return module_status(config=config)


def create_status_reads_router(
    flask_app,
    *,
    find_user: Callable[[int], Any | None],
    find_token: Callable[[str], Any | None],
    commit_token_touch: Callable[[Any], None],
    load_user_id: Callable[[str], Any | None] | None = None,
    login_manager: Any | None = None,
    storage_data=None,
    malware_data=None,
    database_scope: Callable[[Any], Any] | None = None,
) -> APIRouter:
    """Build two native status reads with their existing auth boundaries."""
    router = APIRouter()
    storage = storage_data or StorageStatusData()
    malware = malware_data or MalwareScanStatusData()

    def auth_context(request: Request):
        return request_auth_context(
            request,
            flask_app.config,
            find_user=find_user,
            find_token=find_token,
            commit_token_touch=commit_token_touch,
            load_user_id=load_user_id,
            login_manager=login_manager,
        )

    def secure(response: Response, request: Request):
        from oneirodex.utils.security_headers import security_header_values

        for key, value in security_header_values(flask_app.config).items():
            response.headers.setdefault(key, value)
        if request.method == 'HEAD':
            response.body = b''
        return response

    def admin_denied_response(auth, request: Request):
        from oneirodex.utils.role_catalog import normalize_role

        user = auth.user
        is_admin = (
            bool(getattr(user, 'is_authenticated', True))
            and normalize_role(getattr(user, 'role', None) or '') == 'admin'
        )
        if is_admin and auth.token is not None and not auth.has_scope('admin'):
            from oneirodex.utils.api_contract import api_error_payload
            from starlette.responses import JSONResponse

            payload, status = api_error_payload(
                'This token does not have the admin scope', code='forbidden'
            )
            return JSONResponse(payload, status_code=status)
        if not is_admin:
            return _login_redirect(
                flask_app, request, login_manager, auth,
                message='You must be an admin to access this page.',
                category='danger',
                include_next=False,
            )
        return None

    def response_for(request: Request, data, *, admin_only: bool):
        scope = database_scope(flask_app) if database_scope else nullcontext()
        with scope:
            auth = auth_context(request)
            if auth.user is None:
                response = _login_redirect(
                    flask_app, request, login_manager, auth,
                    message=getattr(login_manager, 'login_message', None),
                    category=getattr(login_manager, 'login_message_category', 'message'),
                    include_next=True,
                )
            else:
                response = admin_denied_response(auth, request) if admin_only else None
                if response is None:
                    from starlette.responses import JSONResponse

                    response = JSONResponse(data.status(config=flask_app.config))
            return secure(response, request)

    @router.api_route('/api/storage/status', methods=['GET', 'HEAD'])
    def storage_status(request: Request):
        return response_for(request, storage, admin_only=True)

    @router.api_route('/api/admin/malware-scan/status', methods=['GET', 'HEAD'])
    def malware_scan_status(request: Request):
        return response_for(request, malware, admin_only=True)

    return router


def mount_status_reads_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_status_reads_router(flask_app, **kwargs))
    return app


def _flag(value) -> bool:
    return str(value or '').lower() in {'1', 'true', 'yes', 'on'}
