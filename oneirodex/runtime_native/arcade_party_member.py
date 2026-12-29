"""Friends together in an arcade: starting, joining, the beat, and the host's switches."""
from __future__ import annotations

from .arcade_member import _refuse_when_out_of_time, list_games
from .household_member import _call
from .json_routes import JsonContext, JsonRoutes, body_dict


def parties(ctx: JsonContext):
    from oneirodex.utils import arcade_party as store

    if ctx.method == 'POST':
        _refuse_when_out_of_time(ctx.user)
        return _call(store.start, ctx.user, body_dict(ctx)), 201
    return store.listing(ctx.user)


def party(ctx: JsonContext):
    from oneirodex.utils import arcade_party as store

    _call(store.control, ctx.user, ctx.path_params['party_id'], body_dict(ctx))
    return {'done': True}


def join(ctx: JsonContext):
    from oneirodex.utils import arcade_party as store

    _refuse_when_out_of_time(ctx.user)
    return _call(store.join, ctx.user, ctx.path_params['party_id'], body_dict(ctx)), 201


def beat(ctx: JsonContext):
    from oneirodex.utils import arcade_party as store

    _refuse_when_out_of_time(ctx.user)
    return _call(store.beat, ctx.user, ctx.path_params['party_id'], body_dict(ctx))


def leave(ctx: JsonContext):
    from oneirodex.utils import arcade_party as store

    _call(store.leave, ctx.user, ctx.path_params['party_id'], body_dict(ctx).get('seat'))
    return {'left': True}


def party_rooms(ctx: JsonContext):
    from oneirodex.utils import arcade_party as store

    return {'rooms': _call(store.rooms, ctx.user, ctx.path_params['party_id'])}


def party_room(ctx: JsonContext):
    from oneirodex.utils import arcade_party as store

    return {'room': _call(store.room, ctx.user, ctx.path_params['party_id'], ctx.path_params['room_id'])}


def party_games(ctx: JsonContext):
    from oneirodex.utils import arcade_party as store

    return list_games(ctx, _call(store.host_of, ctx.user, ctx.path_params['party_id']))


def register_arcade_party_routes(routes: JsonRoutes) -> None:
    routes.add('/api/arcade/parties', ['GET', 'POST'], parties, max_body=4096)
    routes.add('/api/arcade/parties/{party_id:int}', ['PUT'], party, max_body=4096)
    routes.add('/api/arcade/parties/{party_id:int}/join', ['POST'], join, max_body=1024)
    routes.add('/api/arcade/parties/{party_id:int}/beat', ['POST'], beat, max_body=262_144)
    routes.add('/api/arcade/parties/{party_id:int}/leave', ['POST'], leave, max_body=256)
    routes.add('/api/arcade/parties/{party_id:int}/rooms', ['GET'], party_rooms)
    routes.add('/api/arcade/parties/{party_id:int}/rooms/{room_id:int}', ['GET'], party_room)
    routes.add('/api/arcade/parties/{party_id:int}/games', ['GET'], party_games)
