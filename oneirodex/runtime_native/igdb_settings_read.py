"""Native admin read for IGDB credentials with secret presence only."""
from __future__ import annotations

from contextlib import nullcontext
from typing import Any, Callable

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import JSONResponse

from .oidc_status import _login_redirect
from .request_auth import request_auth_context
from .off_loop import run_blocking


KEYRING_MISSING_MESSAGE = (
    'The secret could not be saved because the credential key ring is not set up. '
    'Oneirodex encrypts API secrets with that key ring: mount it at '
    '/run/secrets/oneirodex-store-credential-keyring.json (Unraid: the "Store credential '
    'key ring" path), restart, and save again.'
)


def _save_failure_message(exc: Exception) -> str:
    """Name a missing key ring instead of a bare "Could not save"."""
    from oneirodex.utils.store_credentials import StoreCredentialKeyUnavailable

    if isinstance(exc, StoreCredentialKeyUnavailable):
        return KEYRING_MISSING_MESSAGE
    return 'Could not save IGDB settings'


class IgdbSettingsData:
    def read(self) -> dict:
        from oneirodex.utils.global_settings import global_settings_row
        from oneirodex.utils.igdb_settings import igdb_public_state

        return {'settings': igdb_public_state(global_settings_row())}

    def existing_secret_length(self) -> int:
        from oneirodex.utils.global_settings import global_settings_row
        from oneirodex.utils.secret_store import read_global_secret

        settings = global_settings_row()
        return len((read_global_secret(settings, 'igdb_client_secret') or '') if settings else '')

    def save(self, payload: dict) -> dict:
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.utils.cache import cache
        from oneirodex.utils.global_settings import global_settings_row, global_settings_row_or_create
        from oneirodex.utils.igdb_settings import igdb_public_state
        from oneirodex.utils.secret_store import write_global_secret

        from oneirodex.utils.igdb_api import forget_access_tokens

        settings = global_settings_row() or global_settings_row_or_create()
        previous_id = settings.igdb_client_id
        settings.igdb_client_id = payload['igdb_client_id'].strip()
        secret = payload['igdb_client_secret'].strip()
        if secret:
            write_global_secret(settings, 'igdb_client_secret', secret)
        db.session.commit()
        cache.delete('global_settings')
        forget_access_tokens(previous_id or '')
        forget_access_tokens(settings.igdb_client_id)
        return {'settings': igdb_public_state(settings)}

    def save_legacy(self, payload):
        """Preserve the v1.1.8 admin form POST while the JSON API stays strict."""
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.utils.global_settings import global_settings_row_or_create
        from oneirodex.utils.secret_store import write_global_secret

        from oneirodex.utils.igdb_api import forget_access_tokens

        def _text(value):
            # Pasted credentials often carry a trailing space or newline, which
            # Twitch rejects as a wrong secret.
            return value.strip() if isinstance(value, str) else value

        settings = global_settings_row_or_create()
        previous_id = settings.igdb_client_id
        settings.igdb_client_id = _text(payload.get('igdb_client_id'))
        secret = _text(payload.get('igdb_client_secret'))
        if secret:
            write_global_secret(settings, 'igdb_client_secret', secret)
        db.session.commit()
        forget_access_tokens(previous_id or '')
        forget_access_tokens(settings.igdb_client_id or '')

    def test_connection(self) -> dict | bool | None:
        from datetime import datetime, timezone

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.utils.global_settings import global_settings_row
        from oneirodex.utils.igdb_api import make_igdb_api_request
        from oneirodex.utils.igdb_settings import igdb_public_state
        from oneirodex.utils.secret_store import has_global_secret

        settings = global_settings_row()
        if not settings or not settings.igdb_client_id or not has_global_secret(settings, 'igdb_client_secret'):
            return None
        result = make_igdb_api_request(
            'https://api.igdb.com/v4/games', 'fields name; limit 1;'
        )
        if not isinstance(result, list):
            from oneirodex.utils.igdb_api import credential_error_text

            return credential_error_text(result.get('error') if isinstance(result, dict) else '')
        settings.igdb_last_tested = datetime.now(timezone.utc)
        db.session.commit()
        return {'settings': igdb_public_state(settings)}

    def test_connection_legacy(self) -> dict | bool | None:
        """Preserve the response contract of the v1.1.8 connection button."""
        from datetime import datetime, timezone

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.utils.global_settings import global_settings_row
        from oneirodex.utils.igdb_api import make_igdb_api_request
        from oneirodex.utils.secret_store import has_global_secret

        settings = global_settings_row()
        if not settings or not settings.igdb_client_id or not has_global_secret(settings, 'igdb_client_secret'):
            return None
        result = make_igdb_api_request(
            'https://api.igdb.com/v4/games', 'fields name; limit 1;'
        )
        if not isinstance(result, list):
            from oneirodex.utils.igdb_api import credential_error_text

            return credential_error_text(result.get('error') if isinstance(result, dict) else '')
        settings.igdb_last_tested = datetime.now(timezone.utc)
        db.session.commit()
        return {
            'status': 'success',
            'message': 'IGDB API test successful',
        }


def create_igdb_settings_router(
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
    data = data_access or IgdbSettingsData()

    @router.api_route('/api/admin/igdb/settings', methods=['GET', 'HEAD', 'PUT'])
    @router.api_route('/api/admin/igdb/test', methods=['POST'])
    @router.api_route('/admin/integrations/igdb/save', methods=['POST'])
    @router.api_route('/admin/integrations/igdb/test', methods=['POST'])
    @router.api_route('/admin/igdb_settings', methods=['POST'])
    @router.api_route('/admin/test_igdb', methods=['POST'])
    async def igdb_settings(request: Request):
        scope = database_scope(flask_app) if database_scope else nullcontext()
        with scope:
            csrf_response = None
            if request.method in ('PUT', 'POST'):
                from .csrf_compat import csrf_error_response
                from .request_auth import _lifetime_seconds
                from .session_compat import load_session_cookie

                cookie_name = str(flask_app.config.get('SESSION_COOKIE_NAME') or 'session')
                session_data = load_session_cookie(
                    request.cookies.get(cookie_name),
                    flask_app.config.get('SECRET_KEY'),
                    max_age=_lifetime_seconds(
                        flask_app.config.get('PERMANENT_SESSION_LIFETIME', 31_536_000)
                    ),
                    fallback_secret_keys=flask_app.config.get('SECRET_KEY_FALLBACKS') or (),
                )
                csrf_response = csrf_error_response(request, session_data, flask_app.config)
            auth = None
            if csrf_response is None:
                auth = await run_blocking(request_auth_context,
                    request, flask_app.config,
                    find_user=find_user, find_token=find_token,
                    commit_token_touch=commit_token_touch,
                    load_user_id=load_user_id, login_manager=login_manager,
                )
            from oneirodex.utils.api_contract import api_error_payload, api_ok_payload
            from oneirodex.utils.role_catalog import normalize_role

            if csrf_response is not None:
                response = csrf_response
            else:
                assert auth is not None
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
                    response = _login_redirect(
                        flask_app, request, login_manager, auth,
                        message='You must be an admin to access this page.',
                        category='danger', include_next=False,
                    )
                elif auth.token is not None and not auth.has_scope('admin'):
                    payload, status = api_error_payload(
                        'This token does not have the admin scope', code='forbidden'
                    )
                    response = JSONResponse(payload, status_code=status)
                elif request.url.path == '/admin/igdb_settings':
                    from .legacy_json_compat import (
                        LegacyJSONError,
                        legacy_json_error_response,
                        legacy_unexpected_error_response,
                        parse_legacy_json,
                    )

                    try:
                        body = await parse_legacy_json(request)
                    except LegacyJSONError as exc:
                        response = legacy_json_error_response(request, exc)
                    else:
                        if not isinstance(body, dict):
                            response = legacy_unexpected_error_response(request)
                        else:
                            try:
                                legacy_save = getattr(data, 'save_legacy', None)
                                if legacy_save is None:
                                    await run_blocking(data.save, body)
                                else:
                                    legacy_save(body)
                                response = JSONResponse(api_ok_payload({
                                    'status': 'success',
                                    'message': 'IGDB settings updated successfully',
                                }))
                            except Exception as exc:
                                from oneirodex.runtime_native.db_session import native_db as db
                                import logging

                                db.session.rollback()
                                logging.getLogger(__name__).warning(
                                    'IGDB settings form save failed (%s)', type(exc).__name__,
                                )
                                payload, status = api_error_payload(
                                    _save_failure_message(exc), code='internal',
                                )
                                response = JSONResponse(payload, status_code=status)
                elif request.url.path == '/admin/integrations/igdb/save':
                    try:
                        body = await request.json()
                    except Exception:
                        body = None
                    from oneirodex.utils.igdb_settings import validate_igdb_data

                    try:
                        payload = validate_igdb_data(body)
                        settings_state = (await run_blocking(data.read)).get('settings') or {}
                        client_id = payload['igdb_client_id'].strip()
                        client_secret = payload['igdb_client_secret'].strip()
                        secret_length = getattr(data, 'existing_secret_length', None)
                        existing_secret_length = (
                            int(secret_length()) if callable(secret_length)
                            else 20 if settings_state.get('secret_present') else 0
                        )
                        effective_secret_length = len(client_secret) or existing_secret_length
                        if len(client_id) < 20 or effective_secret_length < 20:
                            raise ValueError(
                                'Client ID and Secret must be at least 20 characters long'
                            )
                        payload = {
                            'igdb_client_id': client_id,
                            'igdb_client_secret': client_secret,
                        }
                        await run_blocking(data.save, payload)
                        response = JSONResponse(api_ok_payload({
                            'message': 'IGDB settings saved successfully',
                        }))
                    except ValueError as exc:
                        from oneirodex.utils.store_credentials import StoreCredentialKeyUnavailable

                        if isinstance(exc, StoreCredentialKeyUnavailable):
                            from oneirodex.runtime_native.db_session import native_db as db

                            db.session.rollback()
                            payload, status = api_error_payload(KEYRING_MISSING_MESSAGE, code='internal')
                        else:
                            payload, status = api_error_payload(str(exc), code='bad_request')
                        response = JSONResponse(payload, status_code=status)
                    except Exception:
                        from oneirodex.runtime_native.db_session import native_db as db
                        import logging

                        db.session.rollback()
                        logging.getLogger(__name__).warning('IGDB settings form save failed')
                        payload, status = api_error_payload('Could not save IGDB settings', code='internal')
                        response = JSONResponse(payload, status_code=status)
                elif request.method == 'POST':
                    try:
                        legacy_test = request.url.path in {
                            '/admin/test_igdb', '/admin/integrations/igdb/test',
                        }
                        integration_test = request.url.path == '/admin/integrations/igdb/test'
                        test_connection = (
                            getattr(data, 'test_connection_legacy', data.test_connection)
                            if legacy_test else data.test_connection
                        )
                        result = test_connection()
                        if result is None:
                            payload, status = api_error_payload(
                                'IGDB settings not configured' if request.url.path == '/admin/test_igdb' else
                                'IGDB settings not configured. Please save your settings first.'
                                if integration_test else
                                'Save a client ID and secret before testing the connection',
                                code='bad_request',
                            )
                            response = JSONResponse(payload, status_code=status)
                        elif result is False or isinstance(result, str):
                            reason = result if isinstance(result, str) else ''
                            payload, status = api_error_payload(
                                (f'Invalid API response: {reason}' if reason else 'Invalid API response')
                                if legacy_test else
                                (reason or 'IGDB connection failed. Check the saved credentials and provider access.'),
                                code='internal' if legacy_test else 'bad_gateway',
                            )
                            response = JSONResponse(payload, status_code=status)
                        else:
                            if legacy_test:
                                success = {'message': result['message']} if integration_test else result
                                response = JSONResponse(api_ok_payload(success))
                            else:
                                response = JSONResponse(api_ok_payload({
                                    **result, 'message': 'IGDB connection successful.',
                                }))
                    except Exception:
                        from oneirodex.runtime_native.db_session import native_db as db
                        import logging

                        db.session.rollback()
                        logging.getLogger(__name__).warning('IGDB connection test failed')
                        legacy_test = request.url.path in {
                            '/admin/test_igdb', '/admin/integrations/igdb/test',
                        }
                        integration_test = request.url.path == '/admin/integrations/igdb/test'
                        payload, status = api_error_payload(
                            'The IGDB connection test failed.' if integration_test else
                            'IGDB API test failed' if legacy_test else 'IGDB connection test failed',
                            code='internal' if legacy_test else 'bad_gateway',
                        )
                        response = JSONResponse(payload, status_code=status)
                elif request.method == 'PUT':
                    try:
                        body = await request.json()
                    except Exception:
                        body = None
                    from oneirodex.utils.igdb_settings import validate_igdb_data

                    try:
                        payload = validate_igdb_data(body)
                    except ValueError as exc:
                        error, status = api_error_payload(str(exc), code='bad_request')
                        response = JSONResponse(error, status_code=status)
                    else:
                        try:
                            response = JSONResponse(api_ok_payload(await run_blocking(data.save, payload)))
                        except Exception as exc:
                            from oneirodex.runtime_native.db_session import native_db as db
                            import logging

                            db.session.rollback()
                            logging.getLogger(__name__).warning(
                                'IGDB settings API save failed (%s)', type(exc).__name__,
                            )
                            error, status = api_error_payload(
                                _save_failure_message(exc), code='internal'
                            )
                            response = JSONResponse(error, status_code=status)
                        else:
                            if auth.should_set_session_cookie:
                                from .acquire_status import _set_session_cookie

                                _set_session_cookie(response, flask_app, auth)
                else:
                    try:
                        response = JSONResponse(api_ok_payload(await run_blocking(data.read)))
                    except Exception:
                        import logging

                        logging.getLogger(__name__).warning('IGDB settings API load failed')
                        error, status = api_error_payload(
                            'Could not load IGDB settings', code='internal'
                        )
                        response = JSONResponse(error, status_code=status)

        from oneirodex.utils.security_headers import security_header_values

        response.headers.setdefault('Cache-Control', 'no-store')
        for key, value in security_header_values(flask_app.config).items():
            response.headers.setdefault(key, value)
        if request.method == 'HEAD':
            response.body = b''
        return response

    return router


def mount_igdb_settings_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_igdb_settings_router(flask_app, **kwargs))
    return app
