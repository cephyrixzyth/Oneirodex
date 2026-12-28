"""Native FastAPI routes for member game requests / wishlist."""
from __future__ import annotations

from datetime import datetime, timezone
from contextlib import nullcontext
from typing import Any, Callable

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import JSONResponse

from .acquire_status import _login_redirect
from .bounded_request_body import BODY_TOO_LARGE
from .json_routes import JsonRoutes, refuse_json
from .oidc_status import _set_session_cookie
from .request_auth import require_bearer_scope
from .route_plumbing import resolve_auth as _auth, status_error as _error

_MAX_JSON_BODY_BYTES = 64 * 1024


class WishlistData:
    def list(self, user, *, include_all: bool):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import GameRequest

        query = select(GameRequest).order_by(GameRequest.created_at.desc())
        if include_all:
            query = query.limit(200)
        else:
            query = query.filter_by(user_id=user.id).limit(100)
        return [row.to_dict() for row in db.session.execute(query).scalars().all()]

    def create(self, user, title: str, notes: str | None, system: str | None = None):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import GameRequest
        from oneirodex.utils import request_rules
        from oneirodex.utils.event_logging import log_system_event

        title = title[:255]
        system = (system or '').strip() or None
        if system is not None and not request_rules.is_system(system):
            return None, None, (400, 'bad_request', 'Choose a system from the list')
        existing = db.session.execute(select(GameRequest).filter_by(
            user_id=user.id, title=title, status='pending'
        )).scalars().first()
        if existing:
            return existing.to_dict(), 200, None
        full = request_rules.limit_reached(user)
        if full:
            return None, None, (429, 'rate_limited', full)
        row = GameRequest(
            user_id=user.id, title=title, system=system,
            notes=(notes or '')[:4000] or None, status='pending',
        )
        if request_rules.approves(user, system):
            row.status, row.resolved_at = 'approved', datetime.now(timezone.utc)
        db.session.add(row)
        db.session.commit()
        log_system_event(
            f'Wishlist request created: {row.title}',
            event_type='game', event_level='information', audit_user=user.id,
        )
        return row.to_dict(), 201, None

    def cancel(self, user, request_id: int, *, librarian: bool):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import GameRequest

        row = db.session.get(GameRequest, request_id)
        if row is None:
            return None, (404, 'not_found', 'Request not found')
        if row.user_id != user.id and not librarian:
            return None, (403, 'forbidden', 'That request belongs to someone else')
        if row.status != 'pending' and not librarian:
            return None, (400, 'bad_request', 'Only pending requests can be cancelled')
        db.session.delete(row)
        db.session.commit()
        return {'id': request_id}, None

    def resolve(self, user, request_id: int, body):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game, GameRequest, User
        from oneirodex.utils.event_logging import log_system_event

        row = db.session.get(GameRequest, request_id)
        if row is None:
            return None, (404, 'not_found', 'Request not found')
        status = body.status
        if status not in {'approved', 'rejected', 'fulfilled', 'pending'}:
            return None, (400, 'bad_request', 'That status is not one this request can move to')
        linked = (body.linked_game_uuid or '').strip() or None
        if linked:
            game = db.session.execute(select(Game).filter_by(uuid=linked)).scalars().first()
            if game is None:
                return None, (404, 'not_found', 'linked_game_uuid does not match a game')
            row.linked_game_uuid = linked
            if status == 'pending':
                status = 'fulfilled'
        row.status = status
        if status == 'pending':
            row.resolved_at = None
            row.resolved_by_user_id = None
        else:
            row.resolved_at = datetime.now(timezone.utc)
            row.resolved_by_user_id = user.id
        if body.notes is not None:
            note = (body.notes or '').strip()
            if note:
                row.notes = ((row.notes or '') + f'\n[staff] {note}').strip()[:4000]
        db.session.commit()
        log_system_event(
            f'Wishlist request {row.id} → {status}',
            event_type='game', event_level='information', audit_user=user.id,
        )
        if status == 'fulfilled':
            requester = db.session.get(User, row.user_id)
            try:
                from oneirodex.utils.notifications import notify_admins

                notify_admins(
                    kind='wishlist',
                    title=f'Wishlist fulfilled: {row.title}',
                    body=(f'Fulfilled for {requester.name}.' if requester
                          else 'A wishlist request was fulfilled.'),
                    link=f'/game_details/{row.linked_game_uuid}' if row.linked_game_uuid else '/wishlist',
                    payload={
                        'request_id': row.id,
                        'linked_game_uuid': row.linked_game_uuid,
                        'requester_name': requester.name if requester else None,
                    },
                )
            except Exception:
                pass
            if requester is not None:
                from oneirodex.utils.milestones import notify_wishlist_arrived

                notify_wishlist_arrived(requester.id, row.title, row.linked_game_uuid)
        return row.to_dict(), None


def create_wishlist_router(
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
    data = data_access or WishlistData()

    @router.api_route('/api/requests', methods=['GET', 'HEAD'])
    def list_requests(request: Request):
        scope = database_scope(flask_app) if database_scope else nullcontext()
        with scope:
            auth = _auth(request, flask_app, find_user, find_token, commit_token_touch,
                         load_user_id, login_manager)
            if auth.user is None:
                response = _login_redirect(flask_app, request, login_manager, auth)
            else:
                response = require_bearer_scope(auth, 'read:library')
                if response is None:
                    all_values = request.query_params.getlist('all')
                    include_all = (
                        bool(all_values) and all_values[0] == '1'
                        and _librarian(auth.user, auth.token)
                    )
                    response = JSONResponse({'requests': data.list(auth.user, include_all=include_all)})
                    if auth.should_set_session_cookie:
                        _set_session_cookie(response, flask_app, auth)
            _finalize(response, flask_app, request)
            return response

    routes = JsonRoutes(
        flask_app, find_user=find_user, find_token=find_token,
        commit_token_touch=commit_token_touch, load_user_id=load_user_id,
        login_manager=login_manager, database_scope=database_scope,
        defaults={
            'envelope': False, 'no_store': False, 'errors': 'propagate',
            'raw_body': True, 'oversize': 'handler', 'max_body': _MAX_JSON_BODY_BYTES,
            'signed_out': lambda routes, request, auth, scope=None: _login_redirect(
                flask_app, request, routes.login_manager, auth),
        },
    )
    # Member writes check the token scope first, then CSRF, then sign-in.
    member_write = {'checks': ('scope', 'csrf', 'signed_in', 'role')}

    def create_request(ctx):
        body, response = _validated(ctx, 'create')
        if response is not None:
            return response
        payload, status, refusal = data.create(ctx.user, body.title, body.notes, body.system)
        return _error(*refusal) if refusal else JSONResponse(payload, status_code=status)

    def cancel_request(ctx):
        payload, refusal = data.cancel(
            ctx.user, ctx.path_params['request_id'],
            librarian=_librarian(ctx.user, ctx.token),
        )
        if refusal:
            return _error(*refusal)
        from oneirodex.utils.api_contract import api_ok_payload

        return JSONResponse(api_ok_payload(payload))

    def resolve_request(ctx):
        if not _librarian(ctx.user, ctx.token):
            return _error(403, 'forbidden', 'Librarian or admin required')
        body, response = _validated(ctx, 'resolve')
        if response is not None:
            return response
        payload, refusal = data.resolve(ctx.user, ctx.path_params['request_id'], body)
        return _error(*refusal) if refusal else JSONResponse(payload)

    routes.add(
        '/api/requests', ['POST'], create_request, role='user', **member_write,
        below_role=refuse_json('Wishlist requests are not available for this account'),
    )
    routes.add('/api/requests/{request_id:int}', ['DELETE'], cancel_request, **member_write)
    # Resolving checks CSRF for token callers too; who may resolve is _librarian's rule.
    routes.add('/api/requests/{request_id:int}', ['PATCH'], resolve_request,
               csrf='always', write_scope=None)
    router.include_router(routes.router)
    return router


def mount_wishlist_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_wishlist_router(flask_app, **kwargs))
    return app


def _librarian(user, token):
    from oneirodex.utils.role_catalog import role_at_least

    return (
        bool(getattr(user, 'is_authenticated', True))
        and role_at_least(getattr(user, 'role', None), 'librarian')
        and (token is None or token.has_scope('admin'))
    )


def _validated(ctx, operation):
    import json

    from pydantic import ValidationError

    from oneirodex.schemas.wishlist import CreateWishlistRequestBody, ResolveWishlistRequestBody
    from oneirodex.utils.api_contract import api_error_payload
    from oneirodex.utils.validation import format_validation_errors

    model = CreateWishlistRequestBody if operation == 'create' else ResolveWishlistRequestBody
    if ctx.body is BODY_TOO_LARGE:
        return None, _error(413, 'payload_too_large', 'Request body is too large.')
    try:
        raw = json.loads(ctx.body or b'{}')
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


def _finalize(response, flask_app, request):
    from oneirodex.utils.security_headers import security_header_values

    for key, value in security_header_values(flask_app.config).items():
        response.headers.setdefault(key, value)
    if request.method == 'HEAD':
        response.body = b''
