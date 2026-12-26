"""The shelf, spare keys, series, console download lists, Home Assistant and the LAN cache.

``/api/console/{password}/`` is read by consoles, which can only be given an
address. The password in it is a device password: made on purpose, limited to
what its member can see, and revoked like any other token.
"""
from __future__ import annotations

from contextlib import nullcontext

from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict


def _call(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except LookupError as exc:
        raise ApiFailure(str(exc), 'not_found') from None
    except ValueError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None


# -- the shelf ---------------------------------------------------------------

def shelf(ctx: JsonContext):
    from oneirodex.utils.shelf import build

    return build(ctx.user.id)


def shelf_csv(ctx: JsonContext):
    from starlette.responses import Response

    from oneirodex.utils.shelf import REPORTS, render_csv

    report = ctx.path_params['report']
    if report not in REPORTS:
        raise ApiFailure('Unknown report', 'not_found')
    # The mark at the start is how Excel knows the file is UTF-8.
    return Response('\ufeff' + render_csv(ctx.user.id, report), media_type='text/csv; charset=utf-8', headers={
        'Content-Disposition': f'attachment; filename="oneirodex-shelf-{report}.csv"',
    })


def hardware(ctx: JsonContext):
    from oneirodex.utils import shelf as shelves

    return {'hardware': _call(shelves.add_hardware, ctx.user.id, body_dict(ctx))}, 201


def _hardware(ctx: JsonContext):
    from oneirodex.utils import shelf as shelves

    return _call(shelves.find_hardware, ctx.user.id, ctx.path_params['hardware_id'])


def hardware_one(ctx: JsonContext):
    from oneirodex.utils import shelf as shelves

    row = _hardware(ctx)
    if ctx.method == 'DELETE':
        shelves.remove_hardware(row)
        return {'removed': True}
    return {'hardware': _call(shelves.update_hardware, row, body_dict(ctx))}


def receipt_add(ctx: JsonContext):
    from oneirodex.utils import shelf as shelves

    row = _hardware(ctx)
    return {'receipt': _call(shelves.add_receipt, row, str(ctx.query.get('name') or ''), ctx.body or b'')}, 201


def receipt(ctx: JsonContext):
    from urllib.parse import quote

    from starlette.responses import Response

    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils import shelf as shelves

    row = _call(shelves.find_receipt, _hardware(ctx), ctx.path_params['receipt_id'])
    if ctx.method == 'DELETE':
        db.session.delete(row)
        db.session.commit()
        return {'removed': True}
    return Response(row.data, media_type=row.media_type, headers={
        'Content-Disposition': f"inline; filename*=UTF-8''{quote(row.file_name, safe='')}",
        'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store',
    })


# -- spare keys --------------------------------------------------------------

def keys(ctx: JsonContext):
    from oneirodex.utils import spare_keys

    if ctx.method == 'POST':
        return {'key': _call(spare_keys.add, ctx.flask_app.config, ctx.user, body_dict(ctx))}, 201
    return {'keys': spare_keys.list_keys(ctx.user), 'stores': list(spare_keys.STORES)}


def key_one(ctx: JsonContext):
    from oneirodex.utils import spare_keys

    key = _call(spare_keys.find, ctx.path_params['key_id'])
    _call(spare_keys.remove, ctx.user, key)
    return {'removed': True}


def key_action(ctx: JsonContext):
    from oneirodex.utils import spare_keys

    key = _call(spare_keys.find, ctx.path_params['key_id'])
    action, config = ctx.path_params['action'], ctx.flask_app.config
    if action == 'take':
        return {'key': _call(spare_keys.take, config, ctx.user, key)}
    if action == 'show':
        return {'secret': _call(spare_keys.show, config, ctx.user, key)}
    if action == 'return':
        return {'key': _call(spare_keys.put_back, ctx.user, key)}
    raise ApiFailure('Not found', 'not_found')


# -- series ------------------------------------------------------------------

def series_list(ctx: JsonContext):
    from oneirodex.utils import game_series

    return {'series': game_series.list_series(ctx.user), 'waiting': game_series.waiting()}


def series_one(ctx: JsonContext):
    from oneirodex.utils.game_series import series_page

    return {'series': _call(series_page, ctx.user, ctx.path_params['series_id'])}


def series_find(ctx: JsonContext):
    from oneirodex.utils.game_series import look_up_some

    return _call(look_up_some)


def game_collecting(ctx: JsonContext):
    """What the game page adds: the series it is in, and what the LAN cache has of it."""
    from oneirodex.utils import download_cache, game_series

    from .json_routes import require_game

    game = require_game(ctx)
    app_id = game.steam_app_id
    return {'series': game_series.series_for_game(ctx.user, game),
            'lan_cache': download_cache.for_steam_apps([app_id]).get(app_id) if app_id else None}


# -- console download lists --------------------------------------------------

def _console_member(ctx: JsonContext):
    from oneirodex.utils import login_rate_limit as limiter
    from oneirodex.utils.retroarch_sync import member_for_password
    from oneirodex.utils.trusted_proxy import forwarded_client_ip

    key = limiter.auth_endpoint_key('console_feed', forwarded_client_ip(ctx.request, ctx.flask_app.config))
    if limiter.is_rate_limited(key):
        raise ApiFailure('Too many wrong addresses. Try again in a few minutes.', 'rate_limited')
    user, _token = member_for_password(ctx.path_params['password'], 'write:download')
    if user is None:
        limiter.record_failure(key)
        raise ApiFailure('Not found', 'not_found')
    return user


def console_list(ctx: JsonContext):
    import json

    from starlette.responses import Response

    from oneirodex.utils import console_feeds as feeds

    user = _console_member(ctx)
    key = feeds.BY_FILE.get(ctx.path_params['file_name'])
    if key is None:
        raise ApiFailure('Not found', 'not_found')
    # The console gets back the address it reached the server at, whatever that is.
    base = f"{str(ctx.request.base_url).rstrip('/')}/api/console/{ctx.path_params['password']}"
    listing = feeds.render(key, feeds.items(ctx.flask_app, user, key), base)
    text = listing if isinstance(listing, str) else json.dumps(listing)
    return Response(text, media_type=feeds.FEEDS[key].media_type)


def _console_file(routes: JsonRoutes):
    def send(ctx: JsonContext):
        from oneirodex.utils import console_feeds as feeds
        from oneirodex.utils.event_logging import log_system_event
        from oneirodex.utils.ranged_file import ranged_response
        from oneirodex.utils.security import open_plain_file_within

        user = _console_member(ctx)
        found = feeds.find_file(ctx.flask_app, user, ctx.path_params['game_uuid'], ctx.path_params['path'])
        if found is None:
            raise ApiFailure('Not found', 'not_found')
        try:
            handle = open_plain_file_within(*found)
        except OSError:
            raise ApiFailure('Not found', 'not_found') from None
        name = ctx.path_params['path'].rsplit('/', 1)[-1]
        if ctx.method == 'GET' and not ctx.request.headers.get('range'):
            log_system_event(f'Console download started: {name}', event_type='download',
                             event_level='information', audit_user=user.id)

        def scope():
            return routes.database_scope(routes.flask_app) if routes.database_scope else nullcontext()

        return ranged_response(ctx.request, handle, name, scope=scope)

    return send


def my_consoles(ctx: JsonContext):
    """The lists there are, and a new address for them."""
    from oneirodex.utils.console_feeds import FEEDS
    from oneirodex.utils.retroarch_sync import create_device_password

    lists = [{'key': key, 'label': feed.label, 'file_name': feed.file_name} for key, feed in FEEDS.items()]
    if ctx.method == 'GET':
        return {'lists': lists}
    _row, password = create_device_password(ctx.user, body_dict(ctx).get('name'), 'console')
    return {'lists': lists, 'path': f"/api/console/{password.replace('-', '')}/"}, 201


# -- Home Assistant and the LAN cache (admin) --------------------------------

def home_assistant(ctx: JsonContext):
    from oneirodex.utils import home_assistant as sensors

    if ctx.method == 'POST':
        return {'settings': _call(sensors.save, ctx.flask_app.config, body_dict(ctx))}
    return {'settings': sensors.load()}


def lan_cache(ctx: JsonContext):
    from oneirodex.utils import download_cache

    return download_cache.summary()


def owned_in_lan_cache(ctx: JsonContext):
    """Which of a member's own Steam games the cache has seen, by Steam app id."""
    from sqlalchemy import select

    from oneirodex.models import UserOwnedTitle
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.download_cache import for_steam_apps

    ids = db.session.execute(select(UserOwnedTitle.external_app_id).where(
        UserOwnedTitle.user_id == ctx.user.id, UserOwnedTitle.store == 'steam')).scalars()
    return {'apps': for_steam_apps(value for value in ids if value.isdigit())}


def register_collecting_routes(routes: JsonRoutes) -> None:
    from oneirodex.utils.shelf import MAX_RECEIPT_BYTES

    routes.add('/api/me/shelf', ['GET'], shelf)
    routes.add('/api/me/shelf/{report}.csv', ['GET'], shelf_csv)
    routes.add('/api/me/hardware', ['POST'], hardware, max_body=8192)
    routes.add('/api/me/hardware/{hardware_id:int}', ['PUT', 'DELETE'], hardware_one, max_body=8192)
    routes.add('/api/me/hardware/{hardware_id:int}/receipts', ['POST'], receipt_add,
               max_body=MAX_RECEIPT_BYTES, raw_body=True)
    routes.add('/api/me/hardware/{hardware_id:int}/receipts/{receipt_id:int}', ['GET', 'DELETE'], receipt)
    routes.add('/api/keys', ['GET', 'POST'], keys, role='user', max_body=2048)
    routes.add('/api/keys/{key_id:int}', ['DELETE'], key_one, role='user')
    routes.add('/api/keys/{key_id:int}/{action}', ['POST'], key_action, role='user', max_body=256)
    routes.add('/api/series', ['GET'], series_list)
    routes.add('/api/series/{series_id:int}', ['GET'], series_one)
    routes.add('/api/series/find', ['POST'], series_find, role='librarian', max_body=256)
    routes.add('/api/games/{game_uuid}/collecting', ['GET'], game_collecting)
    routes.add('/api/me/consoles', ['GET', 'POST'], my_consoles, role='user', write_scope='admin', max_body=512)
    routes.add('/api/me/lan-cache', ['GET'], owned_in_lan_cache)
    routes.add('/api/console/{password}/{file_name}', ['GET'], console_list, anonymous=True)
    routes.add('/api/console/{password}/files/{game_uuid}/{path:path}', ['GET'], _console_file(routes),
               anonymous=True)
    routes.add('/api/admin/home-assistant', ['GET', 'POST'], home_assistant, role='admin', max_body=4096)
    routes.add('/api/admin/lan-cache', ['GET'], lan_cache, role='admin')
