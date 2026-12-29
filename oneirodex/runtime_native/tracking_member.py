"""Board games, money spent in games, repeating tasks, game night lists, a cover collage, and what a wish costs."""
from __future__ import annotations

from .household_member import _call
from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict, require_game


# -- board games ----------------------------------------------------------------

def board_games(ctx: JsonContext):
    from oneirodex.utils import board_games as shelf

    if ctx.method == 'POST':
        return _call(shelf.add, ctx.user, body_dict(ctx)), 201
    return shelf.listing(ctx.user)


def board_game(ctx: JsonContext):
    from oneirodex.utils import board_games as shelf

    game_id = ctx.path_params['board_game_id']
    if ctx.method == 'DELETE':
        return _call(shelf.remove, ctx.user, game_id)
    return _call(shelf.change, ctx.user, game_id, body_dict(ctx))


def board_game_plays(ctx: JsonContext):
    from oneirodex.utils import board_games as shelf

    game_id = ctx.path_params['board_game_id']
    if ctx.method == 'POST':
        return _call(shelf.log, ctx.user, game_id, body_dict(ctx)), 201
    return _call(shelf.plays, ctx.user, game_id)


def board_game_play(ctx: JsonContext):
    from oneirodex.utils import board_games as shelf

    return _call(shelf.remove_play, ctx.user, ctx.path_params['play_id'])


def board_game_sheet(ctx: JsonContext):
    from oneirodex.utils import board_games as shelf

    return _call(shelf.import_sheet, ctx.user, body_dict(ctx))


# -- money spent in games -----------------------------------------------------------

def spends(ctx: JsonContext):
    from oneirodex.utils import spending

    game = require_game(ctx)
    if ctx.method == 'POST':
        return _call(spending.add, ctx.user, game, body_dict(ctx)), 201
    return spending.of_game(ctx.user, game)


def spend(ctx: JsonContext):
    from oneirodex.utils import spending

    return spending.of_game(ctx.user, require_game(ctx, _call(
        spending.remove, ctx.user, ctx.path_params['spend_id'])))


def spending_summary(ctx: JsonContext):
    from oneirodex.utils import spending

    return spending.summary(ctx.user)


# -- repeating tasks ------------------------------------------------------------------

def tasks(ctx: JsonContext):
    from oneirodex.utils import repeating_tasks

    if ctx.method == 'POST':
        body = body_dict(ctx)
        game = require_game(ctx, str(body['game_uuid'])) if body.get('game_uuid') else None
        return _call(repeating_tasks.add, ctx.user, body, game), 201
    return _call(repeating_tasks.listing, ctx.user, ctx.query.get('today'))


def task(ctx: JsonContext):
    from oneirodex.utils import repeating_tasks

    task_id = ctx.path_params['task_id']
    if ctx.method == 'DELETE':
        return _call(repeating_tasks.remove, ctx.user, task_id, ctx.query.get('today'))
    return _call(repeating_tasks.tick, ctx.user, task_id, body_dict(ctx))


# -- what a game night needs --------------------------------------------------------------

def night_items(ctx: JsonContext):
    from oneirodex.utils import night_items as lists

    night_id = ctx.path_params['night_id']
    if ctx.method == 'POST':
        return _call(lists.add, ctx.user, night_id, body_dict(ctx)), 201
    return _call(lists.view, ctx.user, night_id)


def night_item(ctx: JsonContext):
    from oneirodex.utils import night_items as lists

    night_id, item_id = ctx.path_params['night_id'], ctx.path_params['item_id']
    if ctx.method == 'DELETE':
        return _call(lists.remove, ctx.user, night_id, item_id)
    return _call(lists.take, ctx.user, night_id, item_id, body_dict(ctx).get('mine'))


# -- looks at the outside, and a picture ------------------------------------------------------

def collage(ctx: JsonContext):
    from starlette.responses import Response

    from oneirodex.utils import collage as covers

    period = ctx.query.get('period') or 'year'
    if period not in covers.PERIODS:
        raise ApiFailure('Choose week, month, year or all', 'bad_request')
    data = covers.picture(ctx.user, ctx.flask_app, period)
    if data is None:
        raise ApiFailure('Nothing was played in that time', 'not_found')
    return Response(data, media_type='image/jpeg', headers={'Cache-Control': 'private, no-store'})


def speedrun_records(ctx: JsonContext):
    from oneirodex.utils import speedrun_records as records

    return records.for_game(require_game(ctx))


def wish_price(ctx: JsonContext):
    from oneirodex.utils import wish_prices

    return _call(wish_prices.of_wish, ctx.user, ctx.path_params['request_id'])


def register_tracking_routes(routes: JsonRoutes) -> None:
    from oneirodex.utils.sheets import MAX_SHEET_BYTES

    social = {'read_scope': 'read:social', 'write_scope': 'write:social'}
    routes.add('/api/board-games', ['GET', 'POST'], board_games, role='user', max_body=4096, **social)
    routes.add('/api/board-games/sheet', ['POST'], board_game_sheet, role='user', max_body=MAX_SHEET_BYTES + 65536,
               **social)
    routes.add('/api/board-games/{board_game_id:int}', ['PUT', 'DELETE'], board_game, role='user', max_body=4096,
               **social)
    routes.add('/api/board-games/{board_game_id:int}/plays', ['GET', 'POST'], board_game_plays, role='user',
               max_body=16384, **social)
    routes.add('/api/board-game-plays/{play_id:int}', ['DELETE'], board_game_play, role='user', **social)
    routes.add('/api/games/{game_uuid}/spending', ['GET', 'POST'], spends, max_body=2048)
    routes.add('/api/me/spending', ['GET'], spending_summary)
    routes.add('/api/me/spending/{spend_id:int}', ['DELETE'], spend)
    routes.add('/api/me/tasks', ['GET', 'POST'], tasks, max_body=2048)
    routes.add('/api/me/tasks/{task_id:int}', ['PUT', 'DELETE'], task, max_body=512)
    routes.add('/api/game-nights/{night_id:int}/items', ['GET', 'POST'], night_items, max_body=2048, **social)
    routes.add('/api/game-nights/{night_id:int}/items/{item_id:int}', ['PUT', 'DELETE'], night_item, max_body=512,
               **social)
    routes.add('/api/me/collage.jpg', ['GET'], collage)
    routes.add('/api/games/{game_uuid}/speedrun-records', ['GET'], speedrun_records)
    routes.add('/api/me/wishes/{request_id:int}/price', ['GET'], wish_price)
