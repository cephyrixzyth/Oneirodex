"""Screens that show what is playing, and browser games opened to friends with a link."""
from __future__ import annotations

from .household_member import _call
from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict, require_game

_PRIVATE = {'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer'}


# -- screens --------------------------------------------------------------------

def my_screens(ctx: JsonContext):
    from oneirodex.utils.list_feeds import SCREEN_KINDS, create_feed, list_feeds

    if ctx.method == 'POST':
        row, token = _call(create_feed, ctx.user, str(body_dict(ctx).get('kind') or ''), kinds=SCREEN_KINDS)
        return {'screen': row, 'token': token}, 201
    return {'screens': list_feeds(ctx.user, SCREEN_KINDS)}


def _owner(ctx: JsonContext):
    from oneirodex.utils.list_feeds import SCREEN_KINDS, resolve_token

    _screen, owner = resolve_token(ctx.path_params['token'], SCREEN_KINDS)
    if owner is None:
        raise ApiFailure('This address was taken back', 'not_found')
    return owner


def screen_state(ctx: JsonContext):
    from oneirodex.utils.screens import state

    return state(_owner(ctx))


def screen_picture(ctx: JsonContext):
    from starlette.responses import Response

    from oneirodex.utils.screens import LARGEST, SMALLEST, picture

    form = {'jpg': 'JPEG', 'png': 'PNG'}.get(ctx.path_params['form'])
    try:
        width, height = (int(ctx.query.get(name) or other) for name, other in (('width', 320), ('height', 240)))
    except ValueError:
        width = 0
    if form is None or not (SMALLEST <= width <= LARGEST and SMALLEST <= height <= LARGEST):
        raise ApiFailure(f'Ask for picture.jpg or picture.png, {SMALLEST} to {LARGEST} wide and high', 'bad_request')
    data = picture(_owner(ctx), ctx.flask_app, width=width, height=height, ink=ctx.query.get('ink') == '1', form=form)
    return Response(data, media_type=f'image/{form.lower()}', headers=_PRIVATE)


# -- playing from a link ----------------------------------------------------------

def play_room_start(ctx: JsonContext):
    from oneirodex.utils import play_links

    if ctx.method == 'GET':
        return {'enabled': play_links.enabled()}
    return _call(play_links.start, ctx.user, require_game(ctx)), 201


def play_room(ctx: JsonContext):
    from oneirodex.utils import play_links

    if ctx.method == 'DELETE':
        _call(play_links.stop, ctx.user, ctx.path_params['room_id'])
        return {'ended': True}
    return {'waiting': _call(play_links.waiting, ctx.user, ctx.path_params['room_id'])}


def play_room_answer(ctx: JsonContext):
    from oneirodex.utils import play_links

    _call(play_links.answer, ctx.user, ctx.path_params['room_id'], ctx.path_params['guest_id'],
          body_dict(ctx).get('answer'))
    return {'answered': True}


def play_room_code(ctx: JsonContext):
    """The link as a code to scan with a phone. The text comes in the body so that no log keeps it."""
    from io import BytesIO

    import segno

    link = str(body_dict(ctx).get('link') or '')
    if not link.startswith(('http://', 'https://')) or len(link) > 400:
        raise ApiFailure('Send the link', 'bad_request')
    out = BytesIO()
    segno.make(link, error='m', micro=False).save(out, kind='svg', scale=4, border=2, light='#fff')
    return {'svg': out.getvalue().decode()}


def link_look(ctx: JsonContext):
    from oneirodex.utils import play_links

    return _call(play_links.look, ctx.path_params['token'])


def link_join(ctx: JsonContext):
    from oneirodex.utils import play_links

    body = body_dict(ctx)
    return _call(play_links.join, ctx.path_params['token'], body.get('name'), body.get('offer')), 201


def link_answer(ctx: JsonContext):
    from oneirodex.utils import play_links

    return {'answer': _call(play_links.answered, ctx.path_params['token'], ctx.path_params['guest_id'],
                            str(ctx.request.headers.get('x-guest-key') or ''))}


def register_screen_routes(routes: JsonRoutes) -> None:
    from oneirodex.utils.play_links import MAX_SIGNAL

    signal = MAX_SIGNAL * 2
    routes.add('/api/me/screens', ['GET', 'POST'], my_screens, role='user', max_body=512)
    routes.add('/api/screens/{token}', ['GET'], screen_state, anonymous=True)
    routes.add('/api/screens/{token}/picture.{form}', ['GET'], screen_picture, anonymous=True)
    routes.add('/api/games/{game_uuid}/play-room', ['GET', 'POST'], play_room_start, role='user', max_body=512)
    routes.add('/api/me/play-rooms/{room_id:int}', ['GET', 'DELETE'], play_room, role='user')
    routes.add('/api/me/play-rooms/{room_id:int}/guests/{guest_id:int}', ['POST'], play_room_answer, role='user',
               max_body=signal)
    routes.add('/api/me/play-rooms/code', ['POST'], play_room_code, role='user', max_body=1024)
    routes.add('/api/play-links/{token}', ['GET'], link_look, anonymous=True)
    routes.add('/api/play-links/{token}/guests', ['POST'], link_join, anonymous=True, csrf=False, max_body=signal)
    routes.add('/api/play-links/{token}/guests/{guest_id:int}', ['GET'], link_answer, anonymous=True)
