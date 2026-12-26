"""Two-factor sign-in and passkeys: the sign-in steps and the account page.

    POST /api/auth/second-factor       {"code"} after a password was accepted
    POST /api/auth/passkey/options     what the browser needs to ask for a passkey
    POST /api/auth/passkey             the browser's answer; signs in
    GET  /api/me/security              what is on for this account
    POST /api/me/security/{action}     start, confirm, off, recovery-codes, passkey-options, passkey
    DELETE /api/me/security/passkeys/{id}
    DELETE /api/admin/users/{id}/second-factor   let a locked-out member back in

Half-finished steps live in the signed session cookie for five minutes.
"""
from __future__ import annotations

import time

from starlette.responses import JSONResponse

from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict

_PENDING = '_second_factor'
_PASSKEY = '_passkey'


def remember_password_step(session_data, user) -> None:
    """The password was right; what is left is the code."""
    session_data[_PENDING] = {'user': user.id, 'at': int(time.time())}


def _take(session_data, key) -> dict | None:
    from oneirodex.utils.second_factor import PENDING_SECONDS

    value = session_data.pop(key, None)
    if not isinstance(value, dict) or time.time() - value.get('at', 0) > PENDING_SECONDS:
        return None
    return value


def _call(fn, *args):
    from oneirodex.utils.second_factor import SecondFactorError

    try:
        return fn(*args)
    except SecondFactorError as exc:
        raise ApiFailure(str(exc), exc.code) from None


def _pause_key(ctx: JsonContext, what: str) -> str:
    """Refuse when ``what`` was tried wrongly too often; else the key to count under."""
    from oneirodex.utils import login_rate_limit as limiter

    from .auth_login import _paused_message

    key = f'second_factor:{what}'
    if limiter.is_rate_limited(key):
        raise ApiFailure(_paused_message(limiter.retry_after_seconds(key)), 'rate_limited')
    return key


def _signed_in(ctx: JsonContext, user, how: str):
    from datetime import datetime, timezone

    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.event_logging import log_system_event

    from .auth_login import _ok, _safe_next, _write_remember_cookie, start_session

    log_system_event(f'User {user.name} logged in successfully ({how}).', event_type='login',
                     event_level='information', audit_user='system')
    user.lastlogin = datetime.now(timezone.utc)
    db.session.commit()
    session_data = ctx.auth.session_data
    session_data.pop(_PENDING, None)
    session_data.pop(_PASSKEY, None)
    start_session(session_data, user, ctx.request, ctx.flask_app.config)
    response = _ok({'next_url': _safe_next(ctx.query.get('next'))})
    _write_remember_cookie(response, session_data, ctx.flask_app.config)
    return response


def sign_in_code(ctx: JsonContext):
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.models import User
    from oneirodex.utils import login_rate_limit as limiter
    from oneirodex.utils.event_logging import log_system_event
    from oneirodex.utils.second_factor import check

    pending = _take(ctx.auth.session_data, _PENDING)
    user = db.session.get(User, pending['user']) if pending else None
    if user is None or not user.state:
        raise ApiFailure('Sign in with your password again.', 'unauthorized')
    # Counted per account, whichever address the guesses come from: getting
    # here takes the right password, so this cannot lock a stranger's victim out.
    key = _pause_key(ctx, str(user.id))
    used = check(user.id, ctx.flask_app.config, body_dict(ctx).get('code'))
    if used is None:
        limiter.record_failure(key)
        ctx.auth.session_data[_PENDING] = pending
        log_system_event(f'User {user.name} entered a wrong two-factor code.', event_type='login',
                         event_level='warning', audit_user='system')
        raise ApiFailure('That code is not right, or was used already.', 'unauthorized')
    limiter.clear_failures(key)
    return _signed_in(ctx, user, 'password and ' + ('recovery code' if used == 'recovery' else 'code'))


def passkey_options(ctx: JsonContext):
    from oneirodex.utils.second_factor import passkey_sign_in_options

    options, state = _call(passkey_sign_in_options, ctx.request.headers.get('origin'))
    ctx.auth.session_data[_PASSKEY] = {'at': int(time.time()), 'state': state}
    return JSONResponse(options)


def passkey_sign_in(ctx: JsonContext):
    from oneirodex.utils import login_rate_limit as limiter
    from oneirodex.utils.second_factor import SecondFactorError, passkey_sign_in as verify
    from oneirodex.utils.trusted_proxy import forwarded_client_ip

    key = _pause_key(ctx, 'passkey:' + forwarded_client_ip(ctx.request, ctx.flask_app.config))
    pending = _take(ctx.auth.session_data, _PASSKEY)
    if pending is None:
        raise ApiFailure('That took too long. Try again.', 'unauthorized')
    try:
        user = verify(ctx.request.headers.get('origin'), pending['state'], body_dict(ctx))
    except SecondFactorError as exc:
        limiter.record_failure(key)
        raise ApiFailure(str(exc), exc.code) from None
    if not user.state:
        raise ApiFailure('Your account has been banned.', 'forbidden')
    return _signed_in(ctx, user, 'passkey')


# -- the account page ---------------------------------------------------------

def _own_session(ctx: JsonContext) -> None:
    if ctx.token is not None:
        raise ApiFailure('Open this from a signed-in browser', 'forbidden')


def _prove_password(ctx: JsonContext) -> None:
    """An open browser tab is not enough to change how an account signs in."""
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.models import User
    from oneirodex.utils import login_rate_limit as limiter

    key = _pause_key(ctx, f'password:{ctx.user.id}')
    if not db.session.get(User, ctx.user.id).check_password(str(body_dict(ctx).get('password') or '')):
        limiter.record_failure(key)
        raise ApiFailure('That is not your current password.', 'unprocessable')
    limiter.clear_failures(key)


def my_security(ctx: JsonContext):
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.models import UserSecondFactor
    from oneirodex.utils.second_factor import list_passkeys

    _own_session(ctx)
    row = db.session.get(UserSecondFactor, ctx.user.id)
    on = row is not None and row.confirmed_at is not None
    return {'two_factor': on, 'recovery_codes_left': len(row.recovery) if on else 0,
            'passkeys': list_passkeys(ctx.user.id)}


def _log_change(ctx: JsonContext, text: str) -> None:
    from oneirodex.utils.event_logging import log_system_event

    log_system_event(text, event_type='security', event_level='information', audit_user=ctx.user.name)


def change_security(ctx: JsonContext):
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.models import User
    from oneirodex.utils import second_factor as factor

    _own_session(ctx)
    action, body, config = ctx.path_params['action'], body_dict(ctx), ctx.flask_app.config
    user, origin = db.session.get(User, ctx.user.id), ctx.request.headers.get('origin')
    session_data = ctx.auth.session_data
    if action == 'confirm':
        codes = _call(factor.confirm, user, config, body.get('code'))
        _log_change(ctx, f'{user.name} turned on two-factor sign-in.')
        return {'recovery_codes': codes}
    if action == 'passkey':
        pending = _take(session_data, _PASSKEY)
        if pending is None or not pending.get('add'):
            raise ApiFailure('That took too long. Try again.', 'conflict')
        result = _call(factor.passkey_register, user, origin, pending['state'], body.get('credential'),
                       body.get('name'))
        _log_change(ctx, f'{user.name} added a passkey.')
        return result, 201
    if action not in ('start', 'off', 'recovery-codes', 'passkey-options'):
        raise ApiFailure('Unknown action', 'not_found')
    _prove_password(ctx)
    if action == 'start':
        return _call(factor.begin, user, config)
    if action == 'recovery-codes':
        return {'recovery_codes': _call(factor.renew_recovery_codes, user)}
    if action == 'passkey-options':
        options, state = _call(factor.passkey_register_options, user, origin)
        session_data[_PASSKEY] = {'at': int(time.time()), 'state': state, 'add': True}
        return JSONResponse(options)
    factor.turn_off(user.id)
    _log_change(ctx, f'{user.name} turned off two-factor sign-in.')
    return {}


def remove_passkey(ctx: JsonContext):
    from oneirodex.utils import second_factor as factor

    _own_session(ctx)
    _call(factor.remove_passkey, ctx.user, int(ctx.path_params['passkey_id']))
    _log_change(ctx, f'{ctx.user.name} removed a passkey.')
    return {'passkeys': factor.list_passkeys(ctx.user.id)}


def admin_clear(ctx: JsonContext):
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.models import User
    from oneirodex.utils import second_factor as factor

    user = db.session.get(User, int(ctx.path_params['user_id']))
    if user is None:
        raise ApiFailure('User not found', 'not_found')
    name, was_on = user.name, factor.turn_off(user.id)
    removed = factor.remove_all_passkeys(user.id)
    _log_change(ctx, f'{ctx.user.name} cleared two-factor sign-in and {removed} passkeys for {name}.')
    return {'two_factor_removed': was_on, 'passkeys_removed': removed}


def mount_second_factor_routes(app, flask_app, **kwargs):
    return build_second_factor_routes(flask_app, **kwargs).mount(app)


def build_second_factor_routes(flask_app, **kwargs) -> JsonRoutes:
    routes = JsonRoutes(flask_app, **kwargs)
    open_to_all = {'anonymous': True, 'max_body': 16 * 1024}
    routes.add('/api/auth/second-factor', ['POST'], sign_in_code, **open_to_all)
    routes.add('/api/auth/passkey/options', ['POST'], passkey_options, **open_to_all)
    routes.add('/api/auth/passkey', ['POST'], passkey_sign_in, **open_to_all)
    routes.add('/api/me/security', ['GET'], my_security)
    routes.add('/api/me/security/passkeys/{passkey_id:int}', ['DELETE'], remove_passkey)
    routes.add('/api/me/security/{action}', ['POST'], change_security, max_body=16 * 1024)
    routes.add('/api/admin/users/{user_id:int}/second-factor', ['DELETE'], admin_clear, role='admin')
    return routes
