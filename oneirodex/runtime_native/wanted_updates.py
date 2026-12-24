"""Native FastAPI routes for the member wanted-update list."""
from __future__ import annotations

from fastapi import APIRouter, FastAPI
from starlette.responses import JSONResponse

from .acquire_status import _login_redirect
from .bounded_request_body import BODY_TOO_LARGE
from .json_routes import JsonRoutes, refuse_missing_scope_detail
from .route_plumbing import status_error as _error


class WantedUpdateData:
    uses_explicit_app = True

    flask_app = None

    def list(self, user_id: int):
        from oneirodex.utils.wanted_updates import list_wanted

        return list_wanted(user_id, app=self.flask_app)

    def add(self, user_id: int, body):
        from oneirodex.utils.wanted_updates import add_wanted

        return add_wanted(
            user_id, game_uuid=body.game_uuid,
            kind=body.kind or 'update', label=body.label,
            store=body.store, store_id=body.store_id, app=self.flask_app,
        )

    def fulfill(self, user_id: int, body) -> int:
        from oneirodex.utils.wanted_updates import mark_fulfilled

        return mark_fulfilled(
            user_id, body.game_uuid, kind=body.kind, app=self.flask_app,
        )

    def game_access(self, user, game_uuid: str) -> tuple[bool, bool]:
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game
        from oneirodex.utils.library_acl import user_can_access_game

        game = db.session.execute(select(Game).filter_by(uuid=game_uuid)).scalars().first()
        if game is None:
            return False, False
        return True, bool(user_can_access_game(user, game))


def create_wanted_updates_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    data = data_access or WantedUpdateData()
    if getattr(data, 'uses_explicit_app', False):
        data.flask_app = flask_app
    routes = JsonRoutes(flask_app, **wiring, defaults={
        'envelope': False, 'no_store': False, 'errors': 'propagate',
        'signed_out': lambda routes, request, auth, scope=None: _login_redirect(
            flask_app, request, routes.login_manager, auth),
    })
    # Writes check the token scope first, then CSRF, then that someone is signed
    # in; the body is parsed leniently by ``_validated``.
    write = {
        'checks': ('scope', 'csrf', 'signed_in', 'role'),
        'raw_body': True, 'oversize': 'handler',
    }

    def add_wanted(ctx):
        body, response = _validated(ctx, 'add')
        if response is not None:
            return response
        found, allowed = data.game_access(ctx.user, body.game_uuid)
        if not found:
            return _error(404, 'not_found', 'Game not found')
        if not allowed:
            return _error(403, 'forbidden', 'You do not have access to that game')
        try:
            item = data.add(ctx.user.id, body)
        except ValueError as exc:
            return _error(400, 'bad_request', str(exc))
        from oneirodex.utils.api_contract import api_ok_payload

        return JSONResponse(api_ok_payload({'item': item}), status_code=201)

    def fulfill_wanted(ctx):
        body, response = _validated(ctx, 'fulfill')
        if response is not None:
            return response
        from oneirodex.utils.api_contract import api_ok_payload

        return JSONResponse(api_ok_payload({'updated': data.fulfill(ctx.user.id, body)}))

    routes.add('/api/updates/wanted', ['GET'], lambda ctx: {'items': data.list(ctx.user.id)},
               missing_scope=refuse_missing_scope_detail)
    routes.add('/api/updates/wanted', ['POST'], add_wanted, **write)
    routes.add('/api/updates/wanted/fulfill', ['POST'], fulfill_wanted, **write)
    return routes.router


def mount_wanted_updates_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_wanted_updates_router(flask_app, **kwargs))
    return app


def _validated(ctx, operation):
    import json

    from pydantic import ValidationError

    from oneirodex.schemas.wanted import AddWantedBody, FulfillWantedBody
    from oneirodex.utils.api_contract import api_error_payload
    from oneirodex.utils.validation import format_validation_errors

    model = AddWantedBody if operation == 'add' else FulfillWantedBody
    try:
        content_type = ctx.request.headers.get('content-type', '').split(';', 1)[0].strip().lower()
        is_json = content_type == 'application/json' or (
            content_type.startswith('application/') and content_type.endswith('+json')
        )
        if is_json:
            if ctx.body is BODY_TOO_LARGE:
                payload, status = api_error_payload(
                    'Request body is too large.', code='payload_too_large',
                )
                return None, JSONResponse(payload, status_code=status)
            raw = json.loads(ctx.body or b'{}')
        else:
            raw = {}
    except (TypeError, ValueError):
        raw = {}
    try:
        body = model.model_validate(raw if isinstance(raw, dict) else {})
    except ValidationError as exc:
        payload, status = api_error_payload(
            'Invalid request.', code='unprocessable', detail=format_validation_errors(exc),
        )
        return None, JSONResponse(payload, status_code=status)
    return body, None
