"""Tournaments, scores and runs, play-alongs, Up next, private games, and finding a half-remembered game."""
from __future__ import annotations

from .household_member import _call
from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict, require_game


# -- tournaments -------------------------------------------------------------

def tournaments(ctx: JsonContext):
    from oneirodex.utils import tournaments as cups

    if ctx.method == 'POST':
        return {'tournament': _call(cups.create, ctx.user, body_dict(ctx))}, 201
    return {'tournaments': cups.listing(ctx.user)}


def tournament(ctx: JsonContext):
    from oneirodex.utils import tournaments as cups

    if ctx.method == 'DELETE':
        _call(cups.remove, ctx.user, ctx.path_params['tournament_id'])
        return {'removed': True}
    return {'tournament': _call(cups.view, ctx.user, ctx.path_params['tournament_id'])}


def tournament_match(ctx: JsonContext):
    from oneirodex.utils import tournaments as cups

    return {'tournament': _call(cups.report, ctx.user, ctx.path_params['tournament_id'],
                                ctx.path_params['match_id'], body_dict(ctx))}


# -- score boards and challenge runs ------------------------------------------

def scores(ctx: JsonContext):
    from oneirodex.utils import score_boards

    game = require_game(ctx)
    if ctx.method == 'POST':
        return _call(score_boards.add, ctx.user, game, body_dict(ctx)), 201
    return score_boards.boards(ctx.user, game)


def score(ctx: JsonContext):
    from oneirodex.utils import score_boards

    return score_boards.boards(ctx.user, require_game(ctx, _call(
        score_boards.remove, ctx.user, ctx.path_params['score_id'])))


def recent_scores(ctx: JsonContext):
    from oneirodex.utils import score_boards

    return {'scores': score_boards.recent(ctx.user)}


def runs(ctx: JsonContext):
    from oneirodex.utils import challenge_runs

    game = require_game(ctx)
    if ctx.method == 'POST':
        return _call(challenge_runs.start, ctx.user, game, body_dict(ctx)), 201
    return challenge_runs.listing(ctx.user, game.uuid)


def run(ctx: JsonContext):
    from oneirodex.utils import challenge_runs

    if ctx.method == 'DELETE':
        return _call(challenge_runs.remove, ctx.user, ctx.path_params['run_id'])
    return _call(challenge_runs.change, ctx.user, ctx.path_params['run_id'], body_dict(ctx))


# -- play-alongs --------------------------------------------------------------

def alongs(ctx: JsonContext):
    from oneirodex.utils import play_alongs

    if ctx.method == 'POST':
        fields = body_dict(ctx)
        game = require_game(ctx, str(fields.get('game_uuid') or ''))
        return {'along': _call(play_alongs.create, ctx.user, game, fields)}, 201
    return {'alongs': play_alongs.listing(ctx.user, game_uuid=ctx.query.get('game'))}


def along(ctx: JsonContext):
    from oneirodex.utils import play_alongs

    along_id = ctx.path_params['along_id']
    if ctx.method == 'DELETE':
        _call(play_alongs.remove, ctx.user, along_id)
        return {'removed': True}
    if ctx.method == 'PUT':
        return {'along': _call(play_alongs.change, ctx.user, along_id, body_dict(ctx))}
    return {'along': _call(play_alongs.view, ctx.user, along_id)}


def along_place(ctx: JsonContext):
    """PUT: join, or say how far I am. DELETE: leave."""
    from oneirodex.utils import play_alongs

    along_id = ctx.path_params['along_id']
    if ctx.method == 'DELETE':
        return {'along': _call(play_alongs.leave, ctx.user, along_id)}
    return {'along': _call(play_alongs.reach, ctx.user, along_id, body_dict(ctx).get('reached'))}


def along_comments(ctx: JsonContext):
    from oneirodex.utils import play_alongs

    return {'along': _call(play_alongs.comment, ctx.user, ctx.path_params['along_id'], body_dict(ctx))}, 201


def along_comment(ctx: JsonContext):
    from oneirodex.utils import play_alongs

    return {'along': _call(play_alongs.remove_comment, ctx.user, ctx.path_params['along_id'],
                           ctx.path_params['comment_id'])}


# -- a member's own lists -----------------------------------------------------

def up_next(ctx: JsonContext):
    from oneirodex.utils import up_next as line

    if ctx.method == 'PUT':
        _call(line.order, ctx.user, body_dict(ctx).get('games'))
    return {'games': line.listing(ctx.user)}


def up_next_game(ctx: JsonContext):
    from oneirodex.utils import up_next as line

    if ctx.method == 'DELETE':
        line.remove(ctx.user, ctx.path_params['game_uuid'])
    else:
        _call(line.add, ctx.user, require_game(ctx), first=body_dict(ctx).get('first') is True)
    return {'games': line.listing(ctx.user)}


def private_game(ctx: JsonContext):
    from oneirodex.utils import private_games

    game = require_game(ctx)
    if ctx.method == 'PUT':
        return {'private': _call(private_games.set_private, ctx.user, game, body_dict(ctx).get('private'))}
    return {'private': private_games.is_private(ctx.user.id, game.uuid)}


def private_list(ctx: JsonContext):
    from oneirodex.utils import private_games

    return {'games': private_games.listing(ctx.user)}


def subscriptions(ctx: JsonContext):
    from oneirodex.utils import subscriptions as lists

    return lists.wished(ctx.user)


def remember(ctx: JsonContext):
    from oneirodex.utils import half_remembered

    text = (ctx.query.get('q') or '').strip()
    if not text:
        raise ApiFailure('Tell what you remember', 'bad_request')
    return _call(half_remembered.find, ctx.user, text)


def register_evening_routes(routes: JsonRoutes) -> None:
    social = {'read_scope': 'read:social', 'write_scope': 'write:social'}
    routes.add('/api/tournaments', ['GET', 'POST'], tournaments, max_body=16384, **social)
    routes.add('/api/tournaments/{tournament_id:int}', ['GET', 'DELETE'], tournament, **social)
    routes.add('/api/tournaments/{tournament_id:int}/matches/{match_id}', ['PUT'], tournament_match,
               max_body=1024, **social)
    routes.add('/api/games/{game_uuid}/scores', ['GET', 'POST'], scores, max_body=16384, **social)
    routes.add('/api/scores', ['GET'], recent_scores, **social)
    routes.add('/api/scores/{score_id:int}', ['DELETE'], score, **social)
    routes.add('/api/games/{game_uuid}/runs', ['GET', 'POST'], runs, max_body=65536)
    routes.add('/api/runs/{run_id:int}', ['PUT', 'DELETE'], run, max_body=65536)
    routes.add('/api/play-alongs', ['GET', 'POST'], alongs, max_body=16384, **social)
    routes.add('/api/play-alongs/{along_id:int}', ['GET', 'PUT', 'DELETE'], along, max_body=16384, **social)
    routes.add('/api/play-alongs/{along_id:int}/place', ['PUT', 'DELETE'], along_place, max_body=1024, **social)
    routes.add('/api/play-alongs/{along_id:int}/comments', ['POST'], along_comments, max_body=32768, **social)
    routes.add('/api/play-alongs/{along_id:int}/comments/{comment_id:int}', ['DELETE'], along_comment, **social)
    routes.add('/api/me/up-next', ['GET', 'PUT'], up_next, max_body=8192)
    routes.add('/api/me/up-next/{game_uuid}', ['PUT', 'DELETE'], up_next_game, max_body=1024)
    routes.add('/api/games/{game_uuid}/private', ['GET', 'PUT'], private_game, max_body=1024)
    routes.add('/api/me/private-games', ['GET'], private_list)
    routes.add('/api/me/subscriptions', ['GET'], subscriptions)
    routes.add('/api/remember', ['GET'], remember)
