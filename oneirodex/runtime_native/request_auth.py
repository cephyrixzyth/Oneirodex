"""Framework-neutral extraction and resolution of FastAPI request identity.

This module adapts an ASGI-style request to the existing signed-session and
authentication rules. It deliberately uses duck-typed request attributes so
the compatibility rules can be tested without a running server or database.
Persistence callbacks remain caller-owned; native callers should omit the
optional Flask-Login loader and use the framework-independent fingerprint
resolver.
"""
from __future__ import annotations

from collections.abc import Mapping, MutableMapping
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

from .auth_resolver import AuthResolution, resolve_authentication, token_has_scope
from .session_compat import load_session_cookie


@dataclass(frozen=True)
class RequestAuthContext:
    """Resolved identity plus the mutable Flask-compatible session state.

    Routes can inspect ``resolution`` and update ``session_data``. The original
    snapshot lets response adapters reproduce Flask's modified/refresh rules.
    No raw bearer credential or cookie value is retained.
    """

    session_data: MutableMapping[str, Any]
    original_session: Mapping[str, Any]
    resolution: AuthResolution
    session_cookie_name: str
    remember_cookie_name: str
    session_refresh_each_request: bool
    allow_bearer: bool = True

    @property
    def user(self) -> Any | None:
        return self.resolution.user

    @property
    def token(self) -> Any | None:
        return self.resolution.token

    @property
    def source(self) -> str:
        return self.resolution.source

    @property
    def session_protected(self) -> bool:
        return self.resolution.session_protected

    @property
    def session_modified(self) -> bool:
        return dict(self.session_data) != dict(self.original_session)

    @property
    def should_set_session_cookie(self) -> bool:
        """Whether Flask's session interface would write/refresh this session."""
        return self.session_modified or bool(
            self.session_data.get("_permanent") and self.session_refresh_each_request
        )

    @property
    def remember_action(self) -> str | None:
        action = self.session_data.get("_remember")
        return action if action in {"set", "clear"} else None

    def has_scope(self, scope: str) -> bool:
        """Apply the existing role and token-scope policy to this identity."""
        if self.user is None:
            return False
        return token_has_scope(self.user, self.token, scope)


def require_bearer_scope(auth: RequestAuthContext, scope: str):
    """Return the standard forbidden response when a bearer lacks ``scope``.

    Browser sessions retain their existing access. Callers should resolve the
    normal unauthenticated response before invoking this helper.
    """
    if auth.token is None or auth.user is None or auth.has_scope(scope):
        return None

    from starlette.responses import JSONResponse

    from oneirodex.utils.api_contract import api_error_payload

    payload, status = api_error_payload(
        f'Missing scope: {scope}',
        code='forbidden',
        detail={'required_scope': scope},
    )
    return JSONResponse(payload, status_code=status)


def request_auth_context(
    request: Any,
    config: Mapping[str, Any],
    *,
    find_user: Callable[[int], Any | None],
    find_token: Callable[[str], Any | None],
    commit_token_touch: Callable[[Any], None],
    load_user_id: Callable[[str], Any | None] | None = None,
    login_manager: Any | None = None,
    now: datetime | None = None,
    allow_bearer: bool = True,
    touch_bearer: bool = True,
    allow_remember: bool = True,
) -> RequestAuthContext:
    """Resolve a request using Flask's session, remember, and Bearer rules.

    ``request`` only needs ``cookies``, ``headers``, and optional ``client``
    attributes (as provided by Starlette). The three persistence functions are
    injected so this module neither imports app models nor opens transactions.
    ``load_user_id`` is an optional compatibility hook for callers that must
    retain an existing loader. Native routes should omit it so the shared
    resolver applies active-user and password-fingerprint checks directly.
    """
    secret_key = config.get("SECRET_KEY")
    if not secret_key:
        raise ValueError("Native request authentication requires SECRET_KEY")

    cookies = _mapping_attr(request, "cookies")
    headers = _mapping_attr(request, "headers")
    if not allow_bearer:
        auth_header_name = str(config.get("AUTH_HEADER_NAME") or "Authorization").lower()
        headers = {key: value for key, value in headers.items() if key.lower() != auth_header_name}
    session_cookie_name = str(config.get("SESSION_COOKIE_NAME") or "session")
    remember_cookie_name = str(config.get("REMEMBER_COOKIE_NAME") or "remember_token")
    fallback_keys = config.get("SECRET_KEY_FALLBACKS") or ()
    session_data = load_session_cookie(
        cookies.get(session_cookie_name),
        secret_key,
        max_age=_lifetime_seconds(config.get("PERMANENT_SESSION_LIFETIME", 31_536_000)),
        fallback_secret_keys=fallback_keys,
    )
    original_session = dict(session_data)

    client = getattr(request, "client", None)
    remote_addr = getattr(client, "host", None) if client is not None else None
    from oneirodex.utils.trusted_proxy import trusted_forwarded_for

    session_protection = config.get(
        "SESSION_PROTECTION", getattr(login_manager, "session_protection", "basic")
    )
    resolution = resolve_authentication(
        session_data,
        cookies=cookies,
        headers=headers,
        remote_addr=remote_addr,
        user_agent=_header(headers, "User-Agent"),
        forwarded_for=trusted_forwarded_for(request, config),
        secret_key=secret_key,
        find_user=find_user,
        find_token=find_token,
        commit_token_touch=commit_token_touch,
        load_user_id=load_user_id,
        now=now or datetime.now(timezone.utc),
        session_protection=session_protection,
        remember_cookie_name=remember_cookie_name,
        authorization_header_name=str(config.get("AUTH_HEADER_NAME") or "Authorization"),
        allow_legacy_id=bool(config.get("TESTING")),
        validate_session_identity=(
            _validate_persistent_login
            if config.get('PERSISTENT_SESSIONS_ENABLED', not config.get('TESTING'))
            and not config.get('TESTING')
            else None
        ),
        touch_bearer=touch_bearer,
        allow_remember=allow_remember,
    )
    context = RequestAuthContext(
        session_data=session_data,
        original_session=original_session,
        resolution=resolution,
        session_cookie_name=session_cookie_name,
        remember_cookie_name=remember_cookie_name,
        session_refresh_each_request=bool(config.get("SESSION_REFRESH_EACH_REQUEST", True)),
        allow_bearer=allow_bearer,
    )
    # Audit events written during this request name the signed-in user.
    from oneirodex.utils.event_logging import set_acting_user

    set_acting_user(getattr(context.user, "id", None))
    # Themed server-side art (avatars, placeholder covers) follows this member.
    from oneirodex.utils.request_theme import set_request_theme_from_user

    set_request_theme_from_user(context.user, cookies)
    # Native projections can read the signed-in member without a Flask-Login proxy.
    from oneirodex.runtime_native.db_session import native_db, native_session_scope_key

    if native_session_scope_key():
        native_db.session.info['oneirodex_request_member'] = context.user
    return context


def touch_resolved_bearer(
    auth: RequestAuthContext,
    commit_token_touch: Callable[[Any], None],
    *,
    now: datetime | None = None,
) -> None:
    """Persist a resolved bearer token's usage after request preflight passes.

    Routes that validate CSRF after authentication can defer the token's
    last-used write until the CSRF gate succeeds, matching Flask's before-
    request ordering. Other callers retain the eager default.
    """
    if auth.source != "bearer" or auth.token is None:
        return
    auth.token.last_used_at = now or datetime.now(timezone.utc)
    commit_token_touch(auth.token)


def _mapping_attr(obj: Any, name: str) -> Mapping[str, str]:
    value = getattr(obj, name, None)
    return value if isinstance(value, Mapping) else {}


def _header(headers: Mapping[str, str], name: str) -> str | None:
    wanted = name.lower()
    for key, value in headers.items():
        if key.lower() == wanted:
            return value
    return None


def _lifetime_seconds(value: Any) -> int:
    if isinstance(value, timedelta):
        return max(0, int(value.total_seconds()))
    try:
        return max(0, int(value))
    except (TypeError, ValueError, OverflowError):
        return 31_536_000


def _validate_persistent_login(identity: str, user: Any, now: datetime | None) -> bool:
    from oneirodex.utils.persistent_sessions import validate_login_identity

    return validate_login_identity(identity, user, now=now)
