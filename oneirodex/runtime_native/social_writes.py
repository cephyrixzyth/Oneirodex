"""Native FastAPI friend-request, accept, reject, block and remove APIs."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, FastAPI
from starlette.responses import JSONResponse

from .acquire_status import _login_redirect
from .bounded_request_body import BODY_TOO_LARGE
from .json_routes import JsonRoutes, refuse_missing_scope_detail
from .route_plumbing import status_error as _error

_MAX_JSON_BODY_BYTES = 64 * 1024


class SocialWriteData:
    def request(self, user, payload: dict):
        from sqlalchemy import or_, select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import User, UserFriendship
        from oneirodex.utils.notifications import notify_friend_request

        username = (payload.get('username') or payload.get('name') or '').strip()
        friend_id = payload.get('user_id')
        target = None
        if friend_id is not None:
            try:
                target = db.session.get(User, int(friend_id))
            except (TypeError, ValueError, OverflowError):
                target = None
        elif username:
            target = db.session.execute(
                select(User).where(User.name == username)
            ).scalars().first()
        opaque = {
            'sent': False,
            'message': 'If that username exists, a friend request was sent.',
        }
        if not target:
            return opaque, 200, None
        if target.id == user.id:
            return None, 400, (400, 'bad_request', 'Cannot friend yourself')
        existing = db.session.execute(select(UserFriendship).where(or_(
            (UserFriendship.user_id == user.id) & (UserFriendship.friend_user_id == target.id),
            (UserFriendship.user_id == target.id) & (UserFriendship.friend_user_id == user.id),
        ))).scalars().first()
        if existing:
            if existing.status == 'blocked':
                return opaque, 200, None
            return {
                'friendship': existing.to_dict(), 'existing': True, 'sent': False,
            }, 200, None
        row = UserFriendship(
            user_id=user.id, friend_user_id=target.id, status='pending',
        )
        db.session.add(row)
        db.session.commit()
        db.session.refresh(row)
        try:
            notify_friend_request(target, user)
        except Exception:
            pass
        return {'friendship': row.to_dict(), 'sent': True}, 201, None

    def reject(self, user, friendship_id: int):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import UserFriendship

        row = db.session.get(UserFriendship, friendship_id)
        if row is None or row.friend_user_id != user.id or row.status != 'pending':
            return None, (404, 'not_found', 'Not found')
        db.session.delete(row)
        db.session.commit()
        return None, None

    def block(self, user, friendship_id: int):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import UserFriendship

        row = db.session.get(UserFriendship, friendship_id)
        if row is None or (row.user_id != user.id and row.friend_user_id != user.id):
            return None, (404, 'not_found', 'Not found')
        if row.status == 'blocked' and row.user_id != user.id:
            return None, (404, 'not_found', 'Not found')
        row.status = 'blocked'
        row.updated_at = datetime.now(timezone.utc)
        if row.friend_user_id == user.id:
            row.user_id, row.friend_user_id = row.friend_user_id, row.user_id
        db.session.commit()
        return {'friendship': row.to_dict()}, None

    def accept(self, user, friendship_id: int):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import User, UserFriendship
        from oneirodex.utils.notifications import notify_friend_accepted

        row = db.session.get(UserFriendship, friendship_id)
        if row is None or row.friend_user_id != user.id or row.status == 'blocked':
            return None, (404, 'not_found', 'Not found')
        row.status = 'accepted'
        row.updated_at = datetime.now(timezone.utc)
        db.session.commit()
        requester = db.session.get(User, row.user_id)
        if requester:
            try:
                notify_friend_accepted(requester, user)
            except Exception:
                pass
        return {'friendship': row.to_dict()}, None

    def delete(self, user, friendship_id: int):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import UserFriendship

        row = db.session.get(UserFriendship, friendship_id)
        if row is None or (row.user_id != user.id and row.friend_user_id != user.id):
            return None, (404, 'not_found', 'Not found')
        if row.status == 'blocked' and row.user_id != user.id:
            return None, (404, 'not_found', 'Not found')
        db.session.delete(row)
        db.session.commit()
        return None, None


def create_social_writes_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    data = data_access or SocialWriteData()
    routes = JsonRoutes(flask_app, **wiring, defaults={
        'write_scope': 'write:social', 'missing_scope': refuse_missing_scope_detail,
        'raw_body': True, 'oversize': 'handler', 'max_body': _MAX_JSON_BODY_BYTES,
        'no_store': False, 'errors': 'propagate',
        'signed_out': lambda routes, request, auth, scope=None: _login_redirect(
            flask_app, request, routes.login_manager, auth),
    })

    def request_friend(ctx):
        if ctx.body is BODY_TOO_LARGE:
            return _error(413, 'payload_too_large', 'Request body is too large.')
        payload = _json_object(ctx.body)
        if payload is None:
            return _error(
                500, 'internal',
                'Something went wrong on our end. The error has been logged.',
            )
        result, status, refusal = data.request(ctx.user, payload)
        return _error(*refusal) if refusal else _success(result, status=status)

    def mutate(operation):
        def handler(ctx):
            result, refusal = getattr(data, operation)(ctx.user, ctx.path_params['friendship_id'])
            return _error(*refusal) if refusal else _success(result or {})
        return handler

    routes.add('/api/social/friends', ['POST'], request_friend)
    routes.add('/api/social/friends/{friendship_id:int}/reject', ['POST'], mutate('reject'))
    routes.add('/api/social/friends/{friendship_id:int}/block', ['POST'], mutate('block'))
    routes.add('/api/social/friends/{friendship_id:int}/accept', ['POST'], mutate('accept'))
    routes.add('/api/social/friends/{friendship_id:int}', ['DELETE'], mutate('delete'))
    return routes.router


def mount_social_writes_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_social_writes_router(flask_app, **kwargs))
    return app


def _json_object(raw_body: bytes) -> dict | None:
    import json

    try:
        payload = json.loads(raw_body or b'{}')
    except (TypeError, ValueError):
        return {}
    if isinstance(payload, dict):
        return payload
    # Preserve the legacy endpoint's empty-input success and generic internal
    # error for truthy non-object bodies without allowing its attribute error
    # to escape the native route.
    return None if payload else {}


def _success(payload, *, status=200):
    from oneirodex.utils.api_contract import api_ok_payload

    return JSONResponse(api_ok_payload(payload), status_code=status)

