"""Native FastAPI notification inbox and preference APIs."""
from __future__ import annotations

from fastapi import APIRouter, FastAPI
from starlette.responses import JSONResponse

from .bounded_request_body import BODY_TOO_LARGE
from .json_routes import JsonRoutes, refuse_json, refuse_missing_scope_detail, refuse_to_login

_PREFERENCE_FIELDS = (
    'notify_friend_requests', 'notify_activity', 'notify_mentions',
    'notify_chat', 'notify_free_games', 'email_notify_social',
    'email_digest_daily', 'share_activity',
)
NOTIFICATION_READ_BODY_MAX_BYTES = 64 * 1024
NOTIFICATION_READ_IDS_MAX = 500


class NotificationData:
    """Adapter around the existing notification helpers and preference row."""

    def list(self, user_id: int, *, limit: int, unread_only: bool) -> dict:
        from oneirodex.utils.notifications import list_notifications, unread_count

        rows = list_notifications(user_id, limit=limit, unread_only=unread_only)
        return {
            'notifications': rows,
            'unread_count': unread_count(user_id),
            'empty': len(rows) == 0,
        }

    def mark_read(self, user_id: int, ids: list[int], *, all_read: bool) -> dict:
        from oneirodex.utils.notifications import mark_read, unread_count

        count = mark_read(user_id, ids, all_read=all_read)
        return {'marked': count, 'unread_count': unread_count(user_id)}

    def preferences(self, user):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import UserPreference

        prefs = user.preferences
        if prefs is None:
            prefs = UserPreference(user_id=user.id)
            db.session.add(prefs)
            db.session.commit()
        return prefs

    def update_preferences(self, user, payload: dict):
        from oneirodex.runtime_native.db_session import native_db as db

        prefs = self.preferences(user)
        for key in _PREFERENCE_FIELDS:
            if key in payload:
                setattr(prefs, key, bool(payload[key]))
        db.session.commit()

    def bus_status(self):
        from oneirodex.utils.notification_bus import status_summary

        return status_summary()

    def emit_test(self):
        from oneirodex.utils.notification_bus import emit

        return emit(
            kind='test', title='Oneirodex test notification',
            body='If you can read this, the notification bus reaches your device.',
        )

    def publish_test_event(self, user):
        from oneirodex.utils.event_bus import event_bus

        event = event_bus.publish(
            'test', message='ping', user=user.name, visibility_user_id=user.id,
        )
        return event.to_dict()


def create_notifications_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    data = data_access or NotificationData()
    # Bearer credentials do not ride ambient browser cookies. The legacy
    # scope-guarded notification APIs therefore rely on write:social for token
    # writes while browser sessions continue to require Flask-WTF CSRF.
    routes = JsonRoutes(flask_app, **wiring, defaults={
        'read_scope': 'read:social', 'write_scope': 'write:social',
        'missing_scope': refuse_missing_scope_detail,
        'max_body': NOTIFICATION_READ_BODY_MAX_BYTES, 'raw_body': True, 'oversize': 'handler',
        'envelope': False, 'no_store': False, 'errors': 'propagate',
    })

    def list_notifications(ctx):
        unread_values = ctx.request.query_params.getlist('unread')
        limit_values = ctx.request.query_params.getlist('limit')
        unread = (unread_values[0] if unread_values else '').lower() in ('1', 'true', 'yes')
        try:
            limit = int(limit_values[0]) if limit_values and limit_values[0] else 40
        except (TypeError, ValueError):
            limit = 40
        limit = min(100, max(1, limit))
        return data.list(ctx.user.id, limit=limit, unread_only=unread)

    def mark_notifications_read(ctx):
        from oneirodex.utils.api_contract import api_ok_payload

        if _too_large(ctx.body):
            return _api_error(
                'Request body is too large.', 'payload_too_large',
                limit=NOTIFICATION_READ_BODY_MAX_BYTES,
            )
        payload = _notification_write_json_object(ctx.body)
        if payload is None:
            return _api_error(
                'Something went wrong on our end. The error has been logged.', 'internal',
            )
        all_read = bool(payload.get('all'))
        ids = payload.get('ids') if isinstance(payload.get('ids'), list) else []
        if len(ids) > NOTIFICATION_READ_IDS_MAX:
            return _api_error(
                'Too many notification IDs.', 'payload_too_large',
                limit=NOTIFICATION_READ_IDS_MAX, requested=len(ids),
            )
        cleaned = []
        for value in ids:
            try:
                cleaned.append(int(value))
            except (TypeError, ValueError, OverflowError):
                continue
        return api_ok_payload(data.mark_read(ctx.user.id, cleaned, all_read=all_read))

    def notification_preferences(ctx):
        from oneirodex.utils.api_contract import api_ok_payload

        if ctx.method == 'POST':
            # A write needs read:social (checked before this) and write:social.
            response = _require_scope(ctx.auth, 'write:social')
            if response is not None:
                return response
            if _too_large(ctx.body):
                return _api_error(
                    'Request body is too large.', 'payload_too_large',
                    limit=NOTIFICATION_READ_BODY_MAX_BYTES,
                )
            payload = _notification_write_json_object(ctx.body, allow_membership_only=True)
            if payload is None:
                return _api_error(
                    'Something went wrong on our end. The error has been logged.', 'internal',
                )
            data.update_preferences(ctx.user, payload)
            return api_ok_payload()
        if ctx.method == 'HEAD':
            # Flask's legacy handler only selected the preference projection
            # for GET. Automatic HEAD called the view with method=HEAD, fell
            # through the empty update branch, and returned the standard
            # success envelope.
            return api_ok_payload()
        prefs = data.preferences(ctx.user)
        return {
            key: bool(getattr(prefs, key, True if key != 'email_digest_daily' else False))
            for key in _PREFERENCE_FIELDS
        }

    def notify_bus_test(ctx):
        from oneirodex.utils.api_contract import api_ok_payload

        status = data.bus_status()
        if not status.get('configured'):
            return _api_error(
                'No notification endpoint configured (NOTIFY_APPRISE_URLS / NOTIFY_NTFY_URL).',
                'bad_request', **status,
            )
        return api_ok_payload({'sent': data.emit_test(), **status})

    routes.add('/api/notifications', ['GET'], list_notifications)
    routes.add('/api/notifications/read', ['POST'], mark_notifications_read)
    routes.add(
        '/api/notifications/preferences', ['GET', 'POST'], notification_preferences,
        write_scope='read:social',
    )
    routes.add(
        '/api/admin/notify-bus/test', ['POST'], notify_bus_test, role='admin',
        below_role=refuse_to_login(
            message='You must be an admin to access this page.', category='danger',
            include_next=False,
        ),
        missing_scope=refuse_json('This token does not have the admin scope'),
    )
    routes.add(
        '/api/events/publish_test', ['POST'],
        lambda ctx: data.publish_test_event(ctx.user), role='admin',
        below_role=refuse_json('Admin required'), missing_scope=refuse_json('Admin required'),
    )
    return routes.router


def mount_notifications_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_notifications_router(flask_app, **kwargs))
    return app


def _require_scope(auth, scope: str):
    if auth.has_scope(scope):
        return None
    from oneirodex.utils.api_contract import api_error_payload
    from starlette.responses import JSONResponse

    payload, status = api_error_payload(
        f'Missing scope: {scope}', code='forbidden',
        detail={'required_scope': scope},
    )
    return JSONResponse(payload, status_code=status)


def _api_error(message: str, code: str, **fields):
    from oneirodex.utils.api_contract import api_error_payload

    payload, status = api_error_payload(message, code=code, **fields)
    return JSONResponse(payload, status_code=status)


def _too_large(body) -> bool:
    return body is BODY_TOO_LARGE or len(body) > NOTIFICATION_READ_BODY_MAX_BYTES


def _notification_write_json_object(
    raw_body: bytes, *, allow_membership_only: bool = False,
) -> dict | None:
    """Preserve the legacy outcomes for malformed notification write bodies.

    The old routes silently accepted empty/malformed JSON. Their truthy
    non-object outcomes differed by operation: preference membership tests
    accept arrays/strings, while integer/bool values and all non-object
    mark-read payloads fail. ``None`` signals that the caller must return the
    same generic internal-error envelope without allowing a TypeError to escape.
    """
    import json

    try:
        payload = json.loads(raw_body or b'{}')
    except (TypeError, ValueError):
        return {}
    if not payload:
        return {}
    if isinstance(payload, dict):
        return payload
    if allow_membership_only and isinstance(payload, (list, str)):
        if any(key in payload for key in _PREFERENCE_FIELDS):
            return None
        return {}
    return None
