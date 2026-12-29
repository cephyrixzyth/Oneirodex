"""The phone next to the game, waking the PC and the TV, reading the screen, and the shelf in a media server."""
from __future__ import annotations

from .household_member import _call
from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict, require_game


def playing_now(ctx: JsonContext):
    """What this member is playing, on any of their devices, for the screen beside it."""
    from oneirodex.utils.second_screen import playing_now as now

    return now(ctx.user)


# -- waking -------------------------------------------------------------------

def wake_list(ctx: JsonContext):
    from oneirodex.utils import wake_devices

    return {'devices': wake_devices.listing(ctx.user)}


def wake_one(ctx: JsonContext):
    from oneirodex.utils import wake_devices

    device_id = ctx.path_params['device_id']
    if ctx.method == 'POST':
        return _call(wake_devices.wake, ctx.flask_app.config, ctx.user, device_id)
    return {'on': _call(wake_devices.is_on, ctx.user, device_id)}


def wake_admin(ctx: JsonContext):
    from oneirodex.utils import wake_devices

    if ctx.method == 'POST':
        return _call(wake_devices.save, body_dict(ctx))
    return wake_devices.settings()


# -- the text on the screen ------------------------------------------------------

def screen_text(ctx: JsonContext):
    from oneirodex.utils import screen_text as reader

    require_game(ctx)
    if ctx.method != 'POST':
        return {'available': reader.available(config=ctx.flask_app.config)}
    try:
        return _call(reader.translate, ctx.user, ctx.body or b'', str(ctx.query.get('language') or ''),
                     config=ctx.flask_app.config)
    except reader.ScreenTextBusy as exc:
        raise ApiFailure(str(exc), 'conflict') from None
    except ConnectionError as exc:
        raise ApiFailure(str(exc), 'bad_gateway') from None


# -- the shelf in a media server ----------------------------------------------------

def media_shelf(ctx: JsonContext):
    from oneirodex.utils import media_shelf as shelf

    if ctx.method == 'POST':
        return _call(shelf.save, body_dict(ctx))
    return shelf.summary()


def media_shelf_write(ctx: JsonContext):
    from oneirodex.utils import media_shelf as shelf

    return {'wrote': _call(shelf.refresh), **shelf.summary()}


def register_device_routes(routes: JsonRoutes) -> None:
    from oneirodex.utils.screen_text import MAX_PICTURE_BYTES

    routes.add('/api/me/playing-now', ['GET'], playing_now)
    routes.add('/api/me/wake', ['GET'], wake_list)
    routes.add('/api/me/wake/{device_id}', ['GET', 'POST'], wake_one, write_scope='write:presence', max_body=64)
    routes.add('/api/games/{game_uuid}/screen-text', ['GET', 'POST'], screen_text, write_scope='write:saves',
               max_body=MAX_PICTURE_BYTES, raw_body=True, body_after_checks=True)
    routes.add('/api/admin/wake-devices', ['GET', 'POST'], wake_admin, role='admin', max_body=16384)
    routes.add('/api/admin/media-shelf', ['GET', 'POST'], media_shelf, role='admin', max_body=65536)
    routes.add('/api/admin/media-shelf/write', ['POST'], media_shelf_write, role='admin', max_body=64)
