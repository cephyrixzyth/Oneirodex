"""Native member identity and shared icon-pack catalogue reads."""
from __future__ import annotations

from fastapi import APIRouter, FastAPI
from starlette.responses import JSONResponse, Response

from .acquire_status import _login_redirect
from .bounded_request_body import BODY_TOO_LARGE
from .json_routes import JsonRoutes, refuse_missing_scope_detail
from .request_auth import request_auth_context

_MAX_JSON_BODY_BYTES = 64 * 1024


class MemberMetaData:
    def username_exists(self, username):
        from sqlalchemy import func, select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import User

        return db.session.execute(
            select(User).filter(func.lower(User.name) == func.lower(username))
        ).scalars().first() is not None

    def icon_packs(self, user, *, static_url_path='/static'):
        from oneirodex.utils.icon_themes import icon_pack_css_url, list_icon_packs

        current = 'outline'
        if getattr(user, 'preferences', None):
            current = getattr(user.preferences, 'icon_pack', None) or 'outline'
        packs = list_icon_packs()
        for pack in packs:
            pack['css_url'] = icon_pack_css_url(
                pack['id'], static_url_path=static_url_path,
            )
        return {'packs': packs, 'current': current}


def create_member_meta_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    data = data_access or MemberMetaData()
    routes = JsonRoutes(flask_app, **wiring, defaults={
        'read_scope': None, 'envelope': False, 'no_store': False, 'errors': 'propagate',
        'signed_out': lambda routes, request, auth, scope=None: _login_redirect(
            flask_app, request, routes.login_manager, auth),
    }, authenticate=lambda *a, **k: request_auth_context(*a, **k))
    router = routes.router

    def icon_packs(ctx):
        return data.icon_packs(
            ctx.user,
            static_url_path=getattr(flask_app, 'static_url_path', None) or '/static',
        )

    routes.add('/api/current_user_role', ['GET'], lambda ctx: {'role': ctx.user.role})
    routes.add('/api/icon-packs', ['GET'], icon_packs)

    @router.options('/api/check_username')
    async def check_username_options():
        # Flask's automatic OPTIONS response preserves POST before OPTIONS.
        return Response(
            status_code=200,
            headers={'Allow': 'POST, OPTIONS'},
            media_type='text/html; charset=utf-8',
        )

    def check_username(ctx):
        from pydantic import ValidationError

        from oneirodex.schemas.user import CheckUsernameBody
        from oneirodex.utils.api_contract import api_error_payload
        from oneirodex.utils.validation import format_validation_errors

        payload = _json_object(ctx.request, ctx.body)
        if payload is BODY_TOO_LARGE:
            payload, status = api_error_payload(
                'Request body is too large.', code='payload_too_large',
            )
            return JSONResponse(payload, status_code=status)
        try:
            body = CheckUsernameBody.model_validate(payload)
        except ValidationError as exc:
            payload, status = api_error_payload(
                'Invalid request.', code='unprocessable',
                detail=format_validation_errors(exc),
            )
            return JSONResponse(payload, status_code=status)
        return {'exists': data.username_exists(body.username)}

    # Match Flask-WTF's before-request ordering: reject a browser write with
    # invalid CSRF before login_required can flash a login message. Otherwise
    # the CSRF 400 response accidentally persists that flash in a new session
    # cookie, even though the legacy route does not.
    routes.add(
        '/api/check_username', ['POST'], check_username,
        checks=('csrf', 'scope', 'signed_in', 'role'), write_scope='read:social',
        missing_scope=refuse_missing_scope_detail,
        max_body=_MAX_JSON_BODY_BYTES, raw_body=True, oversize='handler',
    )
    return router


def mount_member_meta_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_member_meta_router(flask_app, **kwargs))
    return app


def _json_object(request, raw_body):
    try:
        content_type = request.headers.get('content-type', '').split(';', 1)[0].strip().lower()
        if content_type != 'application/json' and not (
            content_type.startswith('application/') and content_type.endswith('+json')
        ):
            return {}
        if raw_body is BODY_TOO_LARGE:
            return BODY_TOO_LARGE
        import json

        payload = json.loads(raw_body or b'{}')
        return payload if isinstance(payload, dict) else {}
    except Exception:  # noqa: BLE001 — match Flask silent JSON handling
        return {}
