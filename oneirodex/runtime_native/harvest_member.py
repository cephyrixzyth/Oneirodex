"""Member endpoints added by the capability-harvest features.

Each feature registers its routes in :func:`build_harvest_member_routes`.
"""
from __future__ import annotations

from fastapi import FastAPI

from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict, require_game


def _copy_id(ctx: JsonContext) -> int:
    try:
        return int(ctx.path_params['copy_id'])
    except (KeyError, TypeError, ValueError):
        raise ApiFailure('Copy not found', 'not_found') from None


# -- INSP-18 physical copies --------------------------------------------------

def game_copies(ctx: JsonContext):
    from oneirodex.utils.game_copies import CopyError, add_copy, list_copies

    game = require_game(ctx)
    if ctx.method == 'POST':
        try:
            return {'copy': add_copy(ctx.user.id, game.uuid, body_dict(ctx))}, 201
        except CopyError as exc:
            raise ApiFailure(str(exc), 'bad_request') from None
    return {'copies': list_copies(ctx.user.id, game.uuid)}


def game_copy(ctx: JsonContext):
    from oneirodex.utils.game_copies import CopyError, delete_copy, update_copy

    game = require_game(ctx)
    copy_id = _copy_id(ctx)
    try:
        if ctx.method == 'DELETE':
            delete_copy(ctx.user.id, game.uuid, copy_id)
            return {'deleted': copy_id}
        return {'copy': update_copy(ctx.user.id, game.uuid, copy_id, body_dict(ctx))}
    except LookupError:
        raise ApiFailure('Copy not found', 'not_found') from None
    except CopyError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None


def my_copies(ctx: JsonContext):
    from oneirodex.utils.game_copies import my_shelf

    return my_shelf(ctx.user.id)


# -- INSP-19 play heatmap and session notes ----------------------------------

def play_heatmap(ctx: JsonContext):
    from oneirodex.utils.play_habits import heatmap

    try:
        days = int(ctx.query.get('days') or 366)
    except ValueError:
        days = 366
    return heatmap(ctx.user, days=days, offset_minutes=ctx.query.get('offset'))


def play_sessions_recent(ctx: JsonContext):
    from oneirodex.utils.play_habits import recent_sessions

    try:
        limit = int(ctx.query.get('limit') or 30)
    except ValueError:
        limit = 30
    return {'sessions': recent_sessions(ctx.user, limit=limit, game_uuid=ctx.query.get('game_uuid') or None)}


def play_session_note(ctx: JsonContext):
    from oneirodex.utils.play_habits import set_note

    try:
        session_id = int(ctx.path_params['session_id'])
        return {'session': set_note(ctx.user, session_id, body_dict(ctx).get('note'))}
    except (KeyError, LookupError):
        raise ApiFailure('Session not found', 'not_found') from None
    except ValueError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None


def build_harvest_member_routes(flask_app, **kwargs) -> JsonRoutes:
    routes = JsonRoutes(flask_app, **kwargs)
    routes.add('/api/games/{game_uuid}/copies', ['GET', 'POST'], game_copies)
    routes.add('/api/games/{game_uuid}/copies/{copy_id}', ['PUT', 'DELETE'], game_copy)
    routes.add('/api/me/copies', ['GET'], my_copies)
    routes.add('/api/playtime/heatmap', ['GET'], play_heatmap)
    routes.add('/api/playtime/recent', ['GET'], play_sessions_recent)
    routes.add('/api/playtime/sessions/{session_id}/note', ['PUT'], play_session_note)
    return routes


def mount_harvest_member_routes(app: FastAPI, flask_app, **kwargs):
    return build_harvest_member_routes(flask_app, **kwargs).mount(app)
