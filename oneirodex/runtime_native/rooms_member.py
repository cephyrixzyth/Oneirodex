"""The member's own 3D room and visits to a friend's."""
from __future__ import annotations

from .household_member import _call
from .json_routes import JsonContext, JsonRoutes, body_dict


def my_room(ctx: JsonContext):
    from oneirodex.utils import member_rooms

    if ctx.method == 'PUT':
        return {'room': _call(member_rooms.save, ctx.user, body_dict(ctx))}
    return {'room': member_rooms.mine(ctx.user), 'finished': member_rooms.shelf_of_figures(ctx.user),
            'friends': member_rooms.friends(ctx.user)}


def friend_room(ctx: JsonContext):
    from oneirodex.utils import member_rooms

    return {'room': _call(member_rooms.visit, ctx.user, ctx.path_params['user_id'])}


def register_room_routes(routes: JsonRoutes) -> None:
    routes.add('/api/me/room', ['GET', 'PUT'], my_room, max_body=32_768)
    routes.add('/api/members/{user_id:int}/room', ['GET'], friend_room)
