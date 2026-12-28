"""The Family page, game nights, picking a game together, request rules and phone alerts."""
from __future__ import annotations

from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict


def _call(fn, *args, **kwargs):
    from oneirodex.runtime_native.db_session import native_db as db

    try:
        return fn(*args, **kwargs)
    except LookupError as exc:
        db.session.rollback()
        raise ApiFailure(str(exc), 'not_found') from None
    except ValueError as exc:
        db.session.rollback()
        raise ApiFailure(str(exc), 'bad_request') from None


# -- play-time limits --------------------------------------------------------

def my_play_time(ctx: JsonContext):
    """GET: what is left today. POST: ask for more."""
    from oneirodex.utils import play_limits

    if ctx.method == 'POST':
        return {'play_time': _call(play_limits.ask, ctx.user, body_dict(ctx))}, 201
    return {'play_time': play_limits.status(ctx.user)}


def family(ctx: JsonContext):
    from oneirodex.utils import play_limits

    return _call(play_limits.family, ctx.query.get('timezone') or 'UTC')


def child_limits(ctx: JsonContext):
    from oneirodex.utils import play_limits
    from oneirodex.utils.event_logging import log_system_event

    child = _call(play_limits.find_child, ctx.path_params['user_id'])
    limits = _call(play_limits.save, child, body_dict(ctx))
    log_system_event(f'Play-time limits changed for {child.name}', event_type='audit', event_level='information',
                     audit_user=ctx.user.id)
    return {'limits': limits, 'today': play_limits.status(child)}


def child_extra(ctx: JsonContext):
    from oneirodex.utils import play_limits

    child = _call(play_limits.find_child, ctx.path_params['user_id'])
    if play_limits.settings(child.id) is None:
        raise ApiFailure('This account has no limits', 'bad_request')
    _call(play_limits.give, child, ctx.user, body_dict(ctx))
    return {'today': play_limits.status(child)}


def play_time_request(ctx: JsonContext):
    from oneirodex.utils import play_limits

    _call(play_limits.decide, ctx.path_params['request_id'], ctx.user, body_dict(ctx))
    return {'decided': True}


# -- people, game nights -----------------------------------------------------

def people(ctx: JsonContext):
    from oneirodex.utils import household

    return {'people': [{'id': row.id, 'name': row.name} for row in household.people(ctx.user)]}


def nights(ctx: JsonContext):
    from oneirodex.utils import game_nights

    if ctx.method == 'POST':
        return {'night': _call(game_nights.create, ctx.user, body_dict(ctx))}, 201
    return game_nights.listing(ctx.user)


def night(ctx: JsonContext):
    from oneirodex.utils import game_nights

    night_id = ctx.path_params['night_id']
    if ctx.method == 'PUT':
        return {'night': _call(game_nights.change, ctx.user, night_id, body_dict(ctx))}
    if ctx.method == 'DELETE':
        return {'night': _call(game_nights.cancel, ctx.user, night_id)}
    return {'night': _call(game_nights.view, ctx.user, night_id)}


def night_answer(ctx: JsonContext):
    from oneirodex.utils import game_nights

    return {'night': _call(game_nights.answer, ctx.user, ctx.path_params['night_id'], body_dict(ctx).get('answer'))}


def night_games(ctx: JsonContext):
    from oneirodex.utils import game_nights

    return {'night': _call(game_nights.propose, ctx.user, ctx.path_params['night_id'],
                           body_dict(ctx).get('game_uuid'))}


def night_game(ctx: JsonContext):
    """PUT: vote for it or take the vote back. DELETE: take the game off the list."""
    from oneirodex.utils import game_nights

    args = ctx.user, ctx.path_params['night_id'], ctx.path_params['game_uuid']
    if ctx.method == 'DELETE':
        return {'night': _call(game_nights.withdraw, *args)}
    return {'night': _call(game_nights.vote, *args, body_dict(ctx).get('vote'))}


def night_choice(ctx: JsonContext):
    from oneirodex.utils import game_nights

    return {'night': _call(game_nights.choose, ctx.user, ctx.path_params['night_id'],
                           body_dict(ctx).get('game_uuid'))}


# -- what can we play together? ----------------------------------------------

def together(ctx: JsonContext):
    from oneirodex.utils import together as rounds

    if ctx.method == 'POST':
        return {'round': _call(rounds.start, ctx.user, body_dict(ctx))}, 201
    return {'rounds': rounds.rounds(ctx.user)}


def together_round(ctx: JsonContext):
    from oneirodex.utils import together as rounds

    round_id = ctx.path_params['round_id']
    if ctx.method == 'POST':
        return {'round': _call(rounds.swipe, ctx.user, round_id, body_dict(ctx))}
    return {'round': _call(rounds.view, ctx.user, round_id)}


# -- request rules -----------------------------------------------------------

def request_options(ctx: JsonContext):
    """What the request form offers: the systems, and how many requests are left this week."""
    from oneirodex.utils import request_rules

    return {'systems': request_rules.systems(), 'allowance': request_rules.allowance(ctx.user)}


def admin_request_rules(ctx: JsonContext):
    from sqlalchemy import func, select

    from oneirodex.models import User
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils import request_rules
    from oneirodex.utils.role_catalog import can_request_games

    rules = _call(request_rules.save, body_dict(ctx)) if ctx.method == 'PUT' else request_rules.load()
    members = db.session.execute(
        select(User).where(User.state.is_not(False)).order_by(func.lower(User.name))).scalars()
    return {'rules': rules, 'systems': request_rules.systems(),
            'members': [{'id': row.id, 'name': row.name} for row in members if can_request_games(row)]}


# -- alerts on this device ---------------------------------------------------

def push(ctx: JsonContext):
    from oneirodex.utils import web_push

    if ctx.method == 'POST':
        return {'device': _call(web_push.subscribe, ctx.user, body_dict(ctx))}, 201
    return {'public_key': web_push.public_key(), 'devices': web_push.devices(ctx.user.id)}


def push_device(ctx: JsonContext):
    from oneirodex.utils import web_push

    _call(web_push.unsubscribe, ctx.user, ctx.path_params['device_id'])
    return {'removed': True}


def push_test(ctx: JsonContext):
    from oneirodex.utils import web_push

    sent = web_push.send_to_member(ctx.user.id, title='Oneirodex alerts work',
                                   body='You will hear about messages, game nights and requests here.',
                                   link='/notifications')
    if not sent:
        raise ApiFailure('No device took the alert. Turn alerts off and on again on this device.', 'unavailable')
    return {'sent': sent}


def register_household_routes(routes: JsonRoutes) -> None:
    social = {'read_scope': 'read:social', 'write_scope': 'write:social'}
    routes.add('/api/me/play-time', ['GET', 'POST'], my_play_time, max_body=2048)
    routes.add('/api/family', ['GET'], family, role='admin')
    routes.add('/api/family/{user_id:int}/limits', ['PUT'], child_limits, role='admin', max_body=2048)
    routes.add('/api/family/{user_id:int}/extra', ['POST'], child_extra, role='admin', max_body=1024)
    routes.add('/api/family/requests/{request_id:int}', ['POST'], play_time_request, role='admin', max_body=1024)
    routes.add('/api/household/people', ['GET'], people, **social)
    # A child can come to a night, suggest games and vote, but not call one.
    routes.add('/api/game-nights', ['GET'], nights, **social)
    routes.add('/api/game-nights', ['POST'], nights, role='user', max_body=16384, **social)
    routes.add('/api/game-nights/{night_id:int}', ['GET', 'PUT', 'DELETE'], night, max_body=16384, **social)
    routes.add('/api/game-nights/{night_id:int}/answer', ['PUT'], night_answer, max_body=1024, **social)
    routes.add('/api/game-nights/{night_id:int}/games', ['POST'], night_games, max_body=1024, **social)
    routes.add('/api/game-nights/{night_id:int}/games/{game_uuid}', ['PUT', 'DELETE'], night_game,
               max_body=1024, **social)
    routes.add('/api/game-nights/{night_id:int}/choice', ['PUT'], night_choice, max_body=1024, **social)
    routes.add('/api/together', ['GET', 'POST'], together, max_body=4096, **social)
    routes.add('/api/together/{round_id:int}', ['GET', 'POST'], together_round, max_body=1024, **social)
    routes.add('/api/requests/options', ['GET'], request_options, role='user')
    routes.add('/api/admin/request-rules', ['GET', 'PUT'], admin_request_rules, role='admin', max_body=16384)
    routes.add('/api/me/push', ['GET', 'POST'], push, max_body=4096, **social)
    routes.add('/api/me/push/test', ['POST'], push_test, max_body=1024, **social)
    routes.add('/api/me/push/{device_id:int}', ['DELETE'], push_device, **social)
