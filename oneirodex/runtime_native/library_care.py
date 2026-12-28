"""Details history and locks, content warnings, games that may leave, and rules that act on their own."""
from __future__ import annotations

from .household_member import _call
from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict, require_game


# -- a game's details: history, locks, undo -----------------------------------

def details_history(ctx: JsonContext):
    from oneirodex.utils import detail_history

    game = require_game(ctx)
    if ctx.method == 'PUT':
        body = body_dict(ctx)
        _call(detail_history.set_lock, game, body.get('field'), body.get('locked') is True)
    elif ctx.method == 'POST':
        change = body_dict(ctx).get('undo')
        if isinstance(change, bool) or not isinstance(change, int):
            raise ApiFailure('Choose a change to undo', 'bad_request')
        _call(detail_history.undo, game, change, ctx.user)
    return detail_history.view(game)


# -- content warnings ---------------------------------------------------------

def content_warnings(ctx: JsonContext):
    from oneirodex.models import UserPreference
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils import content_topics

    prefs = ctx.user.preferences
    if ctx.method == 'PUT':
        topics = _call(content_topics.clean, body_dict(ctx).get('topics'))
        if prefs is None:
            prefs = UserPreference(user_id=ctx.user.id)
            db.session.add(prefs)
        prefs.warn_topics = topics
        db.session.commit()
    return {'topics': [{'id': key, 'label': label} for key, label in content_topics.TOPICS.items()],
            'chosen': list((prefs.warn_topics if prefs else None) or [])}


def access_features_tool(ctx: JsonContext):
    from oneirodex.utils import access_features

    if ctx.method == 'GET':
        return access_features.status()
    limit = body_dict(ctx).get('limit', 25)
    if isinstance(limit, bool) or not isinstance(limit, int):
        raise ApiFailure('limit must be a whole number', 'bad_request')
    return access_features.backfill(limit)


# -- leaving soon -------------------------------------------------------------

def leaving(ctx: JsonContext):
    from oneirodex.utils import cleanup

    return cleanup.leaving(ctx.user)


def keep(ctx: JsonContext):
    from oneirodex.utils import cleanup

    (cleanup.keep if ctx.method == 'PUT' else cleanup.unkeep)(ctx.user, require_game(ctx))
    return cleanup.leaving(ctx.user)


def cleanup_rules(ctx: JsonContext):
    from oneirodex.utils import cleanup

    if ctx.method == 'POST':
        return {'rule': _call(cleanup.save_rule, body_dict(ctx))}, 201
    return {'rules': cleanup.rules()}


def cleanup_rule(ctx: JsonContext):
    from oneirodex.utils import cleanup

    if ctx.method == 'DELETE':
        _call(cleanup.delete_rule, ctx.path_params['rule_id'])
        return {'removed': True}
    return {'rule': _call(cleanup.save_rule, body_dict(ctx), ctx.path_params['rule_id'])}


def cleanup_preview(ctx: JsonContext):
    from oneirodex.utils import cleanup

    return _call(cleanup.preview, body_dict(ctx))


# -- when this, then that -----------------------------------------------------

def automation_rules(ctx: JsonContext):
    from oneirodex.utils import automation

    if ctx.method == 'POST':
        return {'rule': _call(automation.save_rule, body_dict(ctx))}, 201
    return automation.overview()


def automation_rule(ctx: JsonContext):
    from oneirodex.utils import automation

    if ctx.method == 'DELETE':
        _call(automation.delete_rule, ctx.path_params['rule_id'])
        return {'removed': True}
    return {'rule': _call(automation.save_rule, body_dict(ctx), ctx.path_params['rule_id'])}


def register_library_care_routes(routes: JsonRoutes) -> None:
    routes.add('/api/games/{game_uuid}/details-history', ['GET', 'PUT', 'POST'], details_history,
               role='librarian', max_body=1024)
    routes.add('/api/me/content-warnings', ['GET', 'PUT'], content_warnings, max_body=2048)
    routes.add('/api/library_tools/access_features', ['GET', 'POST'], access_features_tool, role='librarian')
    routes.add('/api/library-care/leaving', ['GET'], leaving)
    routes.add('/api/library-care/keep/{game_uuid}', ['PUT', 'DELETE'], keep, max_body=1024)
    routes.add('/api/library-care/cleanup', ['GET', 'POST'], cleanup_rules, role='admin', max_body=16384)
    routes.add('/api/library-care/cleanup/preview', ['POST'], cleanup_preview, role='admin', max_body=16384)
    routes.add('/api/library-care/cleanup/{rule_id:int}', ['PUT', 'DELETE'], cleanup_rule, role='admin',
               max_body=16384)
    routes.add('/api/library-care/automation', ['GET', 'POST'], automation_rules, role='admin', max_body=16384)
    routes.add('/api/library-care/automation/{rule_id:int}', ['PUT', 'DELETE'], automation_rule, role='admin',
               max_body=16384)
