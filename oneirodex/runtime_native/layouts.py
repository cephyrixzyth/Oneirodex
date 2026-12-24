"""Native FastAPI APIs for admin and per-member game-detail layouts."""
from __future__ import annotations

import json
from contextlib import nullcontext
from typing import Any, Callable

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import JSONResponse

from .bounded_request_body import BODY_TOO_LARGE
from .csrf_compat import csrf_error_response
from .json_routes import JsonRoutes, refuse_json, refuse_missing_scope_detail, refuse_to_login
from .oidc_status import _login_redirect, _set_session_cookie
from .request_auth import request_auth_context
from .response_compat import flask_route_not_found_response

_LAYOUT_JSON_MAX_BYTES = 64 * 1024


def _layout_json(ctx):
    """The body as a JSON object; anything else, or bad JSON, reads as empty.

    Returns ``BODY_TOO_LARGE`` for a body over the limit.
    """
    try:
        # A malformed Content-Length is handled like invalid JSON.
        int(ctx.request.headers.get('content-length') or 0)
        if ctx.body is BODY_TOO_LARGE:
            return BODY_TOO_LARGE
        payload = json.loads(ctx.body or b'{}')
    except (TypeError, ValueError):
        return {}
    return payload if isinstance(payload, dict) else {}


class LayoutData:
    def get_admin(self):
        from oneirodex.utils.detail_layouts import get_detail_layout

        return get_detail_layout()

    def save_admin(self, payload):
        from oneirodex.utils.detail_layouts import save_detail_layout

        return save_detail_layout(payload)

    def get_mine(self, user_id):
        from oneirodex.utils.detail_layouts import get_user_detail_layout, user_has_detail_override

        return {
            'layout': get_user_detail_layout(user_id),
            'is_override': user_has_detail_override(user_id),
        }

    def save_mine(self, user_id, payload):
        from oneirodex.utils.detail_layouts import save_user_detail_layout

        return {'layout': save_user_detail_layout(user_id, payload), 'is_override': True}

    def clear_mine(self, user_id):
        from oneirodex.utils.detail_layouts import clear_user_detail_layout

        return {'layout': clear_user_detail_layout(user_id), 'is_override': False}

    def presets(self, user_id):
        from oneirodex.utils.detail_layouts import list_layout_presets

        return {'presets': list_layout_presets(user_id)}

    def create_preset(self, user_id, name, layout):
        from oneirodex.utils.detail_layouts import save_layout_preset

        return save_layout_preset(user_id, name, layout)

    def delete_preset(self, user_id, preset_id):
        from oneirodex.utils.detail_layouts import delete_layout_preset

        return delete_layout_preset(user_id, preset_id)


def create_layout_router(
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
    data = data_access or LayoutData()
    routes = JsonRoutes(
        flask_app, find_user=find_user, find_token=find_token,
        commit_token_touch=commit_token_touch, load_user_id=load_user_id,
        login_manager=login_manager, database_scope=database_scope,
        defaults={
            'read_scope': None, 'max_body': _LAYOUT_JSON_MAX_BYTES, 'raw_body': True,
            'oversize': 'handler',
            'envelope': False, 'no_store': False, 'errors': 'propagate',
        },
    )
    router = routes.router
    # Member writes: a token without the write scope is refused first.
    member_write = {
        'checks': ('scope', 'csrf', 'signed_in', 'role'),
        'missing_scope': refuse_missing_scope_detail,
    }

    def finish(response, request, auth):
        if auth.should_set_session_cookie:
            _set_session_cookie(response, flask_app, auth)
        from oneirodex.utils.security_headers import security_header_values

        for key, value in security_header_values(flask_app.config).items():
            response.headers.setdefault(key, value)
        if request.method == 'HEAD':
            response.body = b''
        return response

    def auth_error(request, auth, *, write: bool, admin: bool):
        if auth.user is None:
            return _login_redirect(
                flask_app, request, login_manager, auth,
                message=getattr(login_manager, 'login_message', None),
                category=getattr(login_manager, 'login_message_category', 'message'),
                include_next=True,
            )
        if admin:
            from oneirodex.utils.role_catalog import normalize_role

            if normalize_role(getattr(auth.user, 'role', None)) != 'admin':
                return _login_redirect(
                    flask_app, request, login_manager, auth,
                    message='You must be an admin to access this page.',
                    category='danger', include_next=False,
                )
            if auth.token is not None and not auth.has_scope('admin'):
                from oneirodex.utils.api_contract import api_error_payload

                body, status = api_error_payload(
                    'This token does not have the admin scope', code='forbidden',
                )
                return JSONResponse(body, status_code=status)
        return None

    def auth_scope(request):
        return database_scope(flask_app) if database_scope else nullcontext()

    def csrf_first(request, auth):
        if auth.token is not None:
            return None
        from .request_auth import _lifetime_seconds
        from .session_compat import load_session_cookie

        cookie_name = str(flask_app.config.get('SESSION_COOKIE_NAME') or 'session')
        session_data = load_session_cookie(
            request.cookies.get(cookie_name), flask_app.config.get('SECRET_KEY'),
            max_age=_lifetime_seconds(
                flask_app.config.get('PERMANENT_SESSION_LIFETIME', 31_536_000)
            ),
            fallback_secret_keys=flask_app.config.get('SECRET_KEY_FALLBACKS') or (),
        )
        return csrf_error_response(request, session_data, flask_app.config)

    def finish_without_auth(response):
        from oneirodex.utils.security_headers import security_header_values

        for key, value in security_header_values(flask_app.config).items():
            response.headers.setdefault(key, value)
        return response

    def make_auth(request):
        return request_auth_context(
            request, flask_app.config, find_user=find_user, find_token=find_token,
            commit_token_touch=commit_token_touch, load_user_id=load_user_id,
            login_manager=login_manager,
        )

    def error(message, code, *, detail=None):
        from oneirodex.utils.api_contract import api_error_payload

        body, status = api_error_payload(message, code=code, detail=detail)
        return JSONResponse(body, status_code=status)

    def write_scope_error(auth):
        if auth.token is None or auth.has_scope('write:library'):
            return None
        return error(
            'Missing scope: write:library', 'forbidden',
            detail={'required_scope': 'write:library'},
        )

    def too_large():
        return error('Request body is too large.', 'payload_too_large')

    def get_admin_layout(ctx):
        try:
            return data.get_admin()
        except Exception:  # noqa: BLE001 — keep persistence detail private
            return error('Could not load detail layout', 'internal')

    def put_admin_layout(ctx):
        payload = _layout_json(ctx)
        if payload is BODY_TOO_LARGE:
            return too_large()
        try:
            return data.save_admin(payload)
        except ValueError as exc:
            return error(str(exc), 'bad_request')
        except Exception:  # noqa: BLE001 — keep persistence detail private
            return error('Could not save detail layout', 'internal')

    def get_my_layout(ctx):
        try:
            return data.get_mine(ctx.user.id)
        except Exception:  # noqa: BLE001 — keep persistence detail private
            return error('Could not load detail layout', 'internal')

    def put_my_layout(ctx):
        payload = _layout_json(ctx)
        if payload is BODY_TOO_LARGE:
            return too_large()
        try:
            return data.save_mine(ctx.user.id, payload)
        except ValueError as exc:
            return error(str(exc), 'bad_request')
        except Exception:  # noqa: BLE001 — keep persistence detail private
            return error('Could not save detail layout', 'internal')

    def delete_my_layout(ctx):
        try:
            return data.clear_mine(ctx.user.id)
        except Exception:  # noqa: BLE001 — keep persistence detail private
            return error('Could not reset detail layout', 'internal')

    def get_layout_presets(ctx):
        try:
            return data.presets(ctx.user.id)
        except Exception:  # noqa: BLE001 — keep persistence detail private
            return error('Could not load detail presets', 'internal')

    def create_layout_preset(ctx):
        from pydantic import ValidationError

        from oneirodex.schemas.layouts import CreateLayoutPresetBody
        from oneirodex.utils.validation import format_validation_errors

        payload = _layout_json(ctx)
        if payload is BODY_TOO_LARGE:
            return too_large()
        try:
            body = CreateLayoutPresetBody.model_validate(payload)
        except ValidationError as exc:
            return error('Invalid request.', 'unprocessable', detail=format_validation_errors(exc))
        try:
            return data.create_preset(ctx.user.id, body.name, body.layout), 201
        except ValueError as exc:
            return error(str(exc), 'bad_request')
        except Exception:  # noqa: BLE001 — keep persistence detail private
            return error('Could not save detail preset', 'internal')

    routes.add('/api/layouts/detail', ['GET'], get_admin_layout)
    routes.add(
        '/api/layouts/detail', ['PUT'], put_admin_layout, role='admin',
        below_role=refuse_to_login(
            message='You must be an admin to access this page.', category='danger',
            include_next=False,
        ),
        missing_scope=refuse_json('This token does not have the admin scope'),
    )
    routes.add('/api/layouts/detail/mine', ['GET'], get_my_layout)
    routes.add('/api/layouts/detail/mine', ['PUT'], put_my_layout, **member_write)
    routes.add('/api/layouts/detail/mine', ['DELETE'], delete_my_layout, **member_write)
    routes.add('/api/layouts/detail/presets', ['GET'], get_layout_presets)
    routes.add('/api/layouts/detail/presets', ['POST'], create_layout_preset, **member_write)

    @router.delete('/api/layouts/detail/presets/{preset_id}')
    def delete_layout_preset(request: Request, preset_id: str):
        if not preset_id.isdecimal():
            return flask_route_not_found_response(flask_app, request)
        preset_id = int(preset_id)
        with auth_scope(request):
            auth = make_auth(request)
            response = write_scope_error(auth)
            if response is None:
                response = csrf_first(request, auth)
            if response is None:
                response = auth_error(request, auth, write=False, admin=False)
            if response is None:
                try:
                    if not data.delete_preset(auth.user.id, preset_id):
                        response = error('Preset not found', 'not_found')
                    else:
                        response = JSONResponse({'deleted': preset_id})
                except Exception:  # noqa: BLE001 — keep persistence detail private
                    response = error('Could not delete detail preset', 'internal')
            return finish(response, request, auth)

    return router


def mount_layout_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_layout_router(flask_app, **kwargs))
    return app
