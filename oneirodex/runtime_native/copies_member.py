"""Copies on the shelf that need no library game, their photos, barcodes, swaps, and codes to tap or scan."""
from __future__ import annotations

import re

from .household_member import _call
from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict, require_game

_ORIGIN = re.compile(r'https?://[A-Za-z0-9.\-\[\]:]{1,255}')


def _library_game(ctx: JsonContext):
    """The library game named in the body, or None for a game that is only on the shelf."""
    wanted = body_dict(ctx).get('game_uuid')
    return require_game(ctx, str(wanted)) if wanted else None


def copy_add(ctx: JsonContext):
    from oneirodex.utils.game_copies import add_copy

    return {'copy': _call(add_copy, ctx.user.id, _library_game(ctx), body_dict(ctx))}, 201


def copy_one(ctx: JsonContext):
    from oneirodex.utils.game_copies import delete_copy, own_copy, update_copy

    row = _call(own_copy, ctx.user.id, ctx.path_params['copy_id'])
    if ctx.method == 'DELETE':
        delete_copy(row)
        return {'deleted': ctx.path_params['copy_id']}
    game = _library_game(ctx)
    return {'copy': _call(update_copy, row, body_dict(ctx),
                          game=game if game is not None and game.uuid != row.game_uuid else None)}


def photo_add(ctx: JsonContext):
    from oneirodex.utils import copy_photos
    from oneirodex.utils.game_copies import own_copy

    row = _call(own_copy, ctx.user.id, ctx.path_params['copy_id'])
    return {'photo': _call(copy_photos.add, row, ctx.body or b'')}, 201


def photo_one(ctx: JsonContext):
    from starlette.responses import Response

    from oneirodex.utils import copy_photos

    ids = ctx.path_params['copy_id'], ctx.path_params['photo_id']
    if ctx.method == 'DELETE':
        _call(copy_photos.remove, ctx.user, *ids)
        return {'removed': True}
    photo = _call(copy_photos.find, ctx.user, *ids)
    # A photo never changes, but who may see it can.
    return Response(photo.data, media_type='image/webp', headers={'Cache-Control': 'private, max-age=600'})


def barcode(ctx: JsonContext):
    from oneirodex.utils import barcodes

    return _call(barcodes.find, ctx.user, ctx.path_params['code'])


def swaps(ctx: JsonContext):
    from oneirodex.utils import swaps as swap_list

    return {'swaps': swap_list.offered(ctx.user)}


def swap_ask(ctx: JsonContext):
    from oneirodex.utils import swaps as swap_list

    _call(swap_list.ask, ctx.user, ctx.path_params['copy_id'], body_dict(ctx).get('message'))
    return {'asked': True}


def tag_code(ctx: JsonContext):
    """A printed code that opens or starts a game on this server."""
    from starlette.responses import Response

    from oneirodex.utils.tags import code_svg

    game = require_game(ctx)
    origin = str(ctx.query.get('origin') or '')
    if not _ORIGIN.fullmatch(origin):
        raise ApiFailure('Say which address the code should open', 'bad_request')
    return Response(code_svg(origin, game.uuid, start=ctx.query.get('do') == 'play'), media_type='image/svg+xml',
                    headers={'Cache-Control': 'private, max-age=86400'})


def register_copy_routes(routes: JsonRoutes) -> None:
    from oneirodex.utils.copy_photos import MAX_PHOTO_BYTES

    routes.add('/api/me/copies', ['POST'], copy_add, max_body=16384)
    routes.add('/api/me/copies/{copy_id:int}', ['PUT', 'DELETE'], copy_one, max_body=16384)
    routes.add('/api/me/copies/{copy_id:int}/photos', ['POST'], photo_add, max_body=MAX_PHOTO_BYTES, raw_body=True)
    routes.add('/api/copies/{copy_id:int}/photos/{photo_id:int}', ['GET', 'DELETE'], photo_one)
    routes.add('/api/barcodes/{code}', ['GET'], barcode)
    routes.add('/api/swaps', ['GET'], swaps, role='user')
    routes.add('/api/swaps/{copy_id:int}/ask', ['POST'], swap_ask, role='user', max_body=1024)
    routes.add('/api/games/{game_uuid}/tag.svg', ['GET'], tag_code)
