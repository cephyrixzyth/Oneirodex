"""Pictures of saved states, notes for a game, achievements next to friends, and play goals."""
from __future__ import annotations

from .household_member import _call
from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict, require_game


def save_picture(ctx: JsonContext):
    from starlette.responses import Response

    from oneirodex.utils.emulator_saves import picture_of

    picture = picture_of(ctx.user.id, require_game(ctx).uuid, ctx.path_params['slot_name'])
    if not picture:
        raise ApiFailure('No picture for this save', 'not_found')
    # The address carries the save's time, so a newer picture has another one.
    return Response(picture, media_type='image/webp', headers={'Cache-Control': 'private, max-age=86400'})


def continue_games(ctx: JsonContext):
    from oneirodex.utils import continue_playing

    return {'games': continue_playing.games(ctx.user)}


def notebook(ctx: JsonContext):
    from oneirodex.utils import notebook as notes

    game = require_game(ctx)
    if ctx.method == 'PUT':
        return _call(notes.save, ctx.user, game, body_dict(ctx))
    return notes.view(ctx.user, game)


def achievement_friends(ctx: JsonContext):
    from oneirodex.utils import achievement_compare

    return achievement_compare.friends(ctx.user, require_game(ctx))


def play_goals(ctx: JsonContext):
    from oneirodex.utils import goals

    if ctx.method == 'POST':
        _call(goals.add, ctx.user, body_dict(ctx))
    return {'goals': goals.view(ctx.user, ctx.query.get('offset'))}


def play_goal(ctx: JsonContext):
    from oneirodex.utils import goals

    _call(goals.remove, ctx.user, ctx.path_params['goal_id'])
    return {'goals': goals.view(ctx.user, ctx.query.get('offset'))}


def register_playing_routes(routes: JsonRoutes) -> None:
    routes.add('/api/games/{game_uuid}/saves/{slot_name}/picture', ['GET'], save_picture)
    routes.add('/api/me/continue', ['GET'], continue_games)
    routes.add('/api/games/{game_uuid}/notebook', ['GET', 'PUT'], notebook, max_body=256 * 1024)
    routes.add('/api/games/{game_uuid}/achievements/friends', ['GET'], achievement_friends)
    routes.add('/api/me/goals', ['GET', 'POST'], play_goals, max_body=1024)
    routes.add('/api/me/goals/{goal_id:int}', ['DELETE'], play_goal)
