"""Native FastAPI reads for administrator Operations panels."""
from __future__ import annotations

from contextlib import nullcontext

from fastapi import FastAPI, Request
from starlette.responses import Response

from .json_routes import JsonRoutes, refuse_json, refuse_to_login
from .query_compat import first_query_value
from .request_auth import request_auth_context
from .route_plumbing import json_error as _error


class AdminOpsReadData:
    def logs(self, limit):
        from sqlalchemy import select
        from sqlalchemy.orm import joinedload

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import SystemEvents

        rows = db.session.execute(
            select(SystemEvents).options(joinedload(SystemEvents.user))
            .order_by(SystemEvents.timestamp.desc()).limit(limit),
        ).scalars().all()
        return {'events': [
            {
                'id': row.id,
                'timestamp': row.timestamp.isoformat() if row.timestamp else None,
                'level': row.event_level,
                'type': row.event_type,
                'text': row.event_text,
                'user': row.user.name if row.user else None,
            }
            for row in rows
        ]}

    def summary(self, flask_app, database_scope=None):
        from oneirodex import app_start_time
        from oneirodex.utils.ops_summary import build_ops_summary

        return build_ops_summary(
            app_start_time, app=flask_app, config=flask_app.config,
            database_scope=database_scope,
        )

    def system(self, flask_app):
        from oneirodex import app_start_time
        from oneirodex.runtime_native.db_session import current_native_engine
        from oneirodex.utils.status import (
            get_active_users, get_config_values, get_database_info, get_system_info,
        )
        from oneirodex.utils.uptime import get_formatted_app_uptime, get_formatted_system_uptime
        from oneirodex.utils.ops_projections import log_summary, theme_asset_panel
        from oneirodex.utils.status import get_log_info

        system_info = get_system_info()
        system_info['System Uptime'] = get_formatted_system_uptime()
        system_info['Application Uptime'] = get_formatted_app_uptime(app_start_time)
        return {
            'system': system_info,
            'database': get_database_info(engine=current_native_engine()),
            'active_users': get_active_users(),
            'logs': log_summary(get_log_info()),
            'config': get_config_values(config=flask_app.config),
            'theme_assets': theme_asset_panel(flask_app.root_path),
        }

    def devices(self, limit, flask_app):
        from oneirodex.utils.ops_summary import list_client_devices

        return list_client_devices(limit=limit)

    def library_health(self, flask_app):
        from oneirodex.utils.library_health import build_library_health_pulse

        return build_library_health_pulse()

    def image_refresh_progress(self, game_uuid):
        # Preserve the legacy progress payload verbatim. In particular, a
        # cached ``status: error`` describes the refresh job, not the API call.
        from oneirodex import cache

        return cache.get(f'image_refresh_progress_{game_uuid}')

    def library_delete_progress(self, job_id):
        from oneirodex.utils.library_deletion import deletion_progress

        return deletion_progress.get(job_id)

    def library_deletion_progress(self):
        from oneirodex.utils.library_deletion import deletion_progress

        return deletion_progress

    def clear_logs(self, actor):
        from sqlalchemy import delete, func, select
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import SystemEvents
        from oneirodex.utils.event_logging import log_system_event

        count = db.session.execute(select(func.count(SystemEvents.id))).scalar() or 0
        db.session.execute(delete(SystemEvents))
        db.session.commit()
        log_system_event(
            f"System logs cleared by admin user '{actor.name}' (ID: {actor.id}). {count} logs were deleted.",
            event_type='admin_action', event_level='warning', audit_user=actor.id,
        )
        return {'message': f'Successfully cleared {count} system logs', 'deleted_count': count}

    def rollback(self):
        from oneirodex.runtime_native.db_session import native_db as db
        db.session.rollback()


def create_admin_ops_reads_router(
    flask_app, *, find_user, find_token, commit_token_touch,
    load_user_id=None, login_manager=None, data_access=None, database_scope=None,
):
    from oneirodex.utils.api_contract import api_ok_payload

    from .oidc_status import _login_redirect

    data = data_access or AdminOpsReadData()
    admin_denied = refuse_to_login(
        message='You must be an admin to access this page.', category='danger',
        include_next=False,
    )
    routes = JsonRoutes(
        flask_app, find_user=find_user, find_token=find_token,
        commit_token_touch=commit_token_touch, load_user_id=load_user_id,
        login_manager=login_manager, database_scope=database_scope,
        defaults={
            'role': 'admin', 'below_role': admin_denied,
            'missing_scope': refuse_json('This token does not have the admin scope', status=403),
            'envelope': False, 'no_store': False, 'errors': 'propagate',
            # The write routes here never read their body.
            'raw_body': True,
            'max_body': int(flask_app.config.get('MAX_CONTENT_LENGTH') or 128 * 1024 * 1024),
            'body_after_checks': True,
        },
    )
    router = routes.router

    def read(path, unavailable, produce):
        def handler(ctx):
            try:
                return produce(ctx)
            except Exception:  # noqa: BLE001 — ops panels must fail safely
                return _error(unavailable, 'unavailable')
        routes.add(path, ['GET'], handler)

    def logs(ctx):
        limit = _bounded_limit(first_query_value(ctx.request.query_params, 'limit'), 50, 200)
        return data.logs(limit)

    def devices(ctx):
        limit = _bounded_device_limit(first_query_value(ctx.request.query_params, 'limit'))
        return api_ok_payload(data.devices(limit, flask_app))

    def image_refresh_progress(ctx):
        payload = data.image_refresh_progress(ctx.path_params['game_uuid'])
        if payload is None:
            payload = api_ok_payload({'status': 'not_found', 'progress': 0})
        return payload

    def library_delete_progress(ctx):
        payload = data.library_delete_progress(ctx.path_params['job_id'])
        if payload is None:
            return _error('Job not found', 'not_found', body_status='not_found')
        return payload

    read('/admin/api/ops/logs', 'Recent events are unavailable', logs)
    read('/admin/api/ops/system', 'System snapshot is unavailable',
         lambda ctx: data.system(flask_app))
    read('/admin/api/ops/summary', 'Ops summary is unavailable',
         lambda ctx: data.summary(flask_app, database_scope))
    read('/admin/api/ops/devices', 'Device list is unavailable', devices)
    read('/admin/api/library/health', 'Library health is unavailable',
         lambda ctx: data.library_health(flask_app))
    read('/check_image_refresh_progress/{game_uuid}', 'Image refresh progress is unavailable',
         image_refresh_progress)
    read('/check_deletion_progress/{job_id}', 'Library deletion progress is unavailable',
         library_delete_progress)

    def clear_logs(ctx):
        try:
            return api_ok_payload(data.clear_logs(ctx.user))
        except Exception as exc:  # noqa: BLE001 — ops panels must fail safely
            data.rollback()
            from oneirodex.utils.event_logging import log_system_event

            try:
                log_system_event(
                    f'Failed to clear system logs: {str(exc)}',
                    event_type='admin_action',
                    event_level='error',
                    audit_user=ctx.user.id,
                )
            except Exception:  # noqa: BLE001 — retain the operation failure response
                pass
            return _error('Internal server error', 'internal')

    def clear_permission_errors(ctx):
        for key in ('permission_check_failed', 'permission_errors', 'permission_check_path'):
            ctx.auth.session_data.pop(key, None)
        return api_ok_payload()

    routes.add('/admin/api/system_logs/clear', ['DELETE'], clear_logs)
    routes.add('/admin/clear_permission_errors', ['POST'], clear_permission_errors)

    # A live event stream, so it stays written out by hand.
    @router.api_route('/delete_library_progress/{job_id}', methods=['GET', 'HEAD'])
    def library_deletion_sse(request: Request):
        scope = database_scope(flask_app) if database_scope else nullcontext()
        with scope:
            auth = request_auth_context(
                request, flask_app.config, find_user=find_user,
                find_token=find_token, commit_token_touch=commit_token_touch,
                load_user_id=load_user_id, login_manager=login_manager,
            )
            if auth.user is None:
                response = _login_redirect(flask_app, request, login_manager, auth)
            else:
                from oneirodex.utils.role_catalog import normalize_role

                if normalize_role(getattr(auth.user, 'role', None) or '') != 'admin':
                    response = admin_denied(routes, request, auth)
                elif auth.token is not None and not auth.has_scope('admin'):
                    response = _error('This token does not have the admin scope', 'forbidden', 403)
                else:
                    try:
                        import asyncio
                        import json

                        from starlette.responses import StreamingResponse

                        job_id = request.path_params['job_id']
                        progress = data.library_deletion_progress()

                        async def event_stream():
                            yield 'data: {"status": "connected", "message": "Progress tracking connected"}\n\n'
                            wait_count = 0
                            while job_id not in progress and wait_count < 20:
                                await asyncio.sleep(0.5)
                                wait_count += 1
                            if job_id not in progress:
                                yield 'data: {"status": "error", "message": "Progress data not found"}\n\n'
                                return
                            while job_id in progress:
                                progress_data = dict(progress[job_id])
                                yield f'data: {json.dumps(progress_data)}\n\n'
                                if progress_data.get('status') in {'completed', 'error'}:
                                    await asyncio.sleep(1)
                                    if job_id in progress:
                                        del progress[job_id]
                                    break
                                await asyncio.sleep(0.3)

                        response = StreamingResponse(
                            event_stream(), media_type='text/event-stream',
                        )
                        response.headers['Cache-Control'] = 'no-cache'
                        response.headers['Connection'] = 'keep-alive'
                        response.headers['X-Accel-Buffering'] = 'no'
                    except Exception:  # noqa: BLE001 — ops panels must fail safely
                        response = _error('Library deletion progress is unavailable', 'unavailable')
            if auth.should_set_session_cookie:
                from .oidc_status import _set_session_cookie

                _set_session_cookie(response, flask_app, auth)
        from oneirodex.utils.security_headers import security_header_values

        for key, value in security_header_values(flask_app.config).items():
            response.headers.setdefault(key, value)
        if request.method == 'HEAD':
            headers = dict(response.headers)
            headers.setdefault('content-length', str(len(getattr(response, 'body', b''))))
            return Response(content=b'', status_code=response.status_code, headers=headers)
        return response

    return router


def mount_admin_ops_reads_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_admin_ops_reads_router(flask_app, **kwargs))
    return app


def _bounded_limit(value, default, maximum):
    try:
        parsed = int(value) if value is not None else default
    except (TypeError, ValueError):
        parsed = default
    return max(1, min(parsed, maximum))


def _bounded_device_limit(value):
    """Preserve the legacy zero-as-default device limit while bounding reads."""
    try:
        parsed = int(value) if value is not None else 200
    except (TypeError, ValueError):
        parsed = 200
    if parsed == 0:
        parsed = 200
    return max(1, min(parsed, 1000))
