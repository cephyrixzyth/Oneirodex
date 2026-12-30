"""Guest mode: hand this browser to somebody else, for looking around and playing only.

The lock is in the signed session cookie, so it holds for every page and every
request of that browser until the member's PIN or password is given. What is
not named here is refused: a guest reads the catalog and plays, and changes
nothing. Playing as a guest is not counted as the member's play time and does
not touch their saves.
"""
from __future__ import annotations

import json
import logging
import re
from datetime import datetime, timedelta, timezone
from http.cookies import CookieError, SimpleCookie
from uuid import uuid4

from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict

logger = logging.getLogger(__name__)

KEY = 'guest_lock'
LEAVE = '/api/me/guest'
MESSAGE = 'Guest mode is on. Leave it with the PIN to do this.'
TRIES = 5
WAIT = timedelta(minutes=5)

_SAFE = {'GET', 'HEAD', 'OPTIONS'}
#: What a guest may read. Whole path parts: "/api/games" does not open "/api/games_search".
_READ = (
    '/api/account/preferences', '/api/announcements', '/api/arcade', '/api/attract-mode/settings', '/api/browser-player-settings',
    '/api/calendar', '/api/client/identity', '/api/collections', '/api/current_user_role', '/api/discover', '/api/downloadrom',
    '/api/emulator', '/api/emulators', '/api/emulator-bios', '/api/emulator-profiles', '/api/filters/bundle',
    '/api/filters/fields', '/api/filters/preview', '/api/game_images', '/api/game_modes', '/api/game_screenshots',
    '/api/games', '/api/genres', '/api/get_cover_thumbnail', '/api/get_game_status', '/api/get_libraries',
    '/api/hltb/stats', '/api/icon-packs', '/api/layouts/detail', '/api/library', '/api/library_platforms',
    '/api/i18n.js', '/api/loading-icon', '/api/locale', '/api/music', '/api/news', '/api/onei/world', '/api/palette/suggest',
    '/api/player_perspectives', '/api/remember', '/api/room-games', '/api/search', '/api/series',
    '/api/set-completion', '/api/theme', '/api/themes', '/api/trailers', '/api/vr', '/api/web-games', '/api/me/guest',
)
#: The member's own things about a game, under the paths above.
_OWN = re.compile(r'/api/games/[^/]+/(notebook|history|copies|captures|achievements|play-log|guides|runs|private|play-room|spending)(/|$)')
#: Who the member's friends are, and what they keep.
_ARCADE_OWN = re.compile(r'/api/arcade/((parties|layouts|shared|channels)(/|$)|files$)')
_PAGES_REFUSED = (
    '/admin', '/setup', '/logout', '/user', '/settings_panel', '/settings_password', '/settings_profile_edit',
    '/settings_profile_view', '/chat', '/notifications', '/social-companion', '/download_zip', '/tokens', '/pair',
    '/scan_management', '/game_edit', '/edit_game_images', '/refresh_game_images', '/register', '/login', '/members',
)


def _under(path: str, roots) -> bool:
    return any(path == root or path.startswith(root + '/') for root in roots)


def allowed(method: str, path: str) -> bool:
    if path == LEAVE:
        return True
    if (method or '').upper() not in _SAFE:
        return False
    if path.startswith('/api/'):
        return _under(path, _READ) and not _OWN.match(path) and not _ARCADE_OWN.match(path)
    return not _under(path, _PAGES_REFUSED)


#: Discover rows made from what the member and their friends play.
_PERSONAL_ROWS = {'continue_playing', 'friends_playing', 'extras_missing', 'because_you_played', 'curated_for_you'}


def is_guest(auth) -> bool:
    return bool((getattr(auth, 'session_data', None) or {}).get(KEY))


def personal_row(identifier: str) -> bool:
    return str(identifier or '').split(':', 1)[0] in _PERSONAL_ROWS


def for_guest(payload: dict) -> dict:
    """A Discover answer without the rows that tell on the member."""
    from oneirodex.utils.discover_zones import zone_index

    sections = [row for row in payload['sections'] if not personal_row(row.get('identifier'))]
    return {**payload, 'sections': sections, **({'zones': zone_index(sections)} if 'zones' in payload else {})}


def lock_of(headers, config) -> str | None:
    """The lock in this request's session cookie (raw ASGI headers), if it has one."""
    name = str(config.get('SESSION_COOKIE_NAME') or 'session')
    raw = b'; '.join(value for key, value in headers if key.lower() == b'cookie').decode('latin-1')
    if name not in raw or not config.get('SECRET_KEY'):
        return None
    from .request_auth import _lifetime_seconds
    from .session_compat import load_session_cookie

    try:
        cookie = SimpleCookie(raw).get(name)
    except CookieError:
        cookie = None
    if cookie is None:
        return None
    data = load_session_cookie(
        cookie.value, config['SECRET_KEY'],
        max_age=_lifetime_seconds(config.get('PERMANENT_SESSION_LIFETIME', 31_536_000)),
        fallback_secret_keys=config.get('SECRET_KEY_FALLBACKS') or ())
    lock = data.get(KEY)
    return lock if isinstance(lock, str) else None


async def refuse(send, path: str) -> None:
    """Pages lead back to the catalog; everything else says why."""
    if path.startswith('/api/') or path.startswith('/admin/api/'):
        body = json.dumps({'error': MESSAGE, 'code': 'guest_mode'}).encode('utf-8')
        status, headers = 403, [(b'content-type', b'application/json')]
    else:
        body, status, headers = b'', 303, [(b'location', b'/discover')]
    headers += [(b'content-length', str(len(body)).encode('ascii')), (b'cache-control', b'no-store')]
    await send({'type': 'http.response.start', 'status': status, 'headers': headers})
    await send({'type': 'http.response.body', 'body': body})


# -- turning it on and off ---------------------------------------------------

def _now() -> datetime:
    return datetime.now(timezone.utc)


def _session(ctx: JsonContext) -> dict:
    if ctx.token is not None or not ctx.auth.session_data.get('_user_id'):
        raise ApiFailure('Guest mode is for a browser you are signed in to', 'bad_request')
    return ctx.auth.session_data


def _forget_remembered(ctx: JsonContext, payload: dict):
    """The remember cookie would sign the member in again without the lock."""
    from starlette.responses import JSONResponse

    from oneirodex.utils.api_contract import api_ok_payload

    from .cookie_compat import delete_cookie

    response = JSONResponse(api_ok_payload(payload))
    config = ctx.flask_app.config
    name = config.get('REMEMBER_COOKIE_NAME', 'remember_token')
    if name in ctx.request.cookies:
        delete_cookie(response, name, path=config.get('REMEMBER_COOKIE_PATH') or '/',
                      domain=config.get('REMEMBER_COOKIE_DOMAIN'), secure=False, httponly=False, samesite=None,
                      partitioned=False)
    return response


def _start(ctx: JsonContext):
    from oneirodex.models import GuestLock
    from oneirodex.models.users import ph
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.role_catalog import normalize_role

    session = _session(ctx)
    if normalize_role(ctx.user.role) == 'child':
        # Guests' play is not counted, which would end a child's play-time limit.
        raise ApiFailure('Ask a grown-up to turn on guest mode from their account', 'forbidden')
    pin = str(body_dict(ctx).get('pin') or '')
    if not re.fullmatch(r'[0-9]{4,8}', pin):
        raise ApiFailure('Choose a PIN of 4 to 8 digits', 'bad_request')
    lock = GuestLock(id=uuid4().hex, user_id=ctx.user.id, pin_hash=ph.hash(pin), tries=0)
    db.session.add(lock)
    db.session.commit()
    session[KEY] = lock.id
    return _forget_remembered(ctx, {'guest': True})


def _leave(ctx: JsonContext):
    from argon2.exceptions import Argon2Error, InvalidHashError
    from sqlalchemy import select

    from oneirodex.models import GuestLock
    from oneirodex.models.users import ph
    from oneirodex.runtime_native.db_session import native_db as db

    session = _session(ctx)
    lock_id = session.get(KEY)
    if not lock_id:
        return {'guest': False}
    given = body_dict(ctx)
    lock = db.session.execute(
        select(GuestLock).filter_by(id=lock_id).with_for_update()).scalars().first()
    if lock is not None and lock.wait_until and lock.wait_until > _now():
        minutes = max(1, round((lock.wait_until - _now()).total_seconds() / 60))
        raise ApiFailure(f'Too many tries. Wait {minutes} minute{"s" if minutes > 1 else ""}', 'rate_limited')
    pin, password = str(given.get('pin') or ''), str(given.get('password') or '')
    right = False
    if pin and lock is not None:
        try:
            right = ph.verify(lock.pin_hash, pin)
        except (Argon2Error, InvalidHashError):
            right = False
    elif password:
        right = bool(ctx.user.check_password(password))
    if not right:
        if lock is not None:
            lock.tries += 1
            if lock.tries >= TRIES:
                lock.tries, lock.wait_until = 0, _now() + WAIT
            db.session.commit()
        raise ApiFailure('That is not the PIN' if pin else 'That is not the password', 'forbidden')
    if lock is not None:
        db.session.delete(lock)
        db.session.commit()
    session.pop(KEY, None)
    return {'guest': False}


def guest(ctx: JsonContext):
    if ctx.method == 'POST':
        return _start(ctx)
    if ctx.method == 'DELETE':
        return _leave(ctx)
    return {'guest': bool(ctx.auth.session_data.get(KEY))}


def register_guest_mode_routes(routes: JsonRoutes) -> None:
    routes.add(LEAVE, ['GET', 'POST', 'DELETE'], guest, max_body=1024)
