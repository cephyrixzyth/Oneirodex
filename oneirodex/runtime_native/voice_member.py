"""Household voice: looking who is in a room, joining, the beat and leaving."""
from __future__ import annotations

from .household_member import _call
from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict


def _on(ctx: JsonContext) -> bool:
    from oneirodex.utils.voice_rooms import voice_enabled

    return voice_enabled(config=ctx.flask_app.config)


def _refuse_when_off(ctx: JsonContext) -> None:
    if not _on(ctx):
        raise ApiFailure('Voice is turned off on this server', 'forbidden')


def voice(ctx: JsonContext):
    from oneirodex.utils import voice_rooms as store

    if not _on(ctx):
        return {'enabled': False, 'room': None, 'people': []}
    return store.look(ctx.user, ctx.query.get('room') or '')


def join(ctx: JsonContext):
    from oneirodex.utils import voice_rooms as store

    _refuse_when_off(ctx)
    return _call(store.join, ctx.user, body_dict(ctx)), 201


def beat(ctx: JsonContext):
    from oneirodex.utils import voice_rooms as store

    _refuse_when_off(ctx)
    return _call(store.beat, ctx.user, body_dict(ctx))


def leave(ctx: JsonContext):
    from oneirodex.utils import voice_rooms as store

    _call(store.leave, ctx.user, body_dict(ctx).get('seat'))
    return {'left': True}


def register_voice_routes(routes: JsonRoutes) -> None:
    routes.add('/api/voice', ['GET'], voice, read_scope='read:social')
    routes.add('/api/voice/join', ['POST'], join, write_scope='write:social', max_body=1024)
    routes.add('/api/voice/beat', ['POST'], beat, write_scope='write:social', max_body=262_144)
    routes.add('/api/voice/leave', ['POST'], leave, write_scope='write:social', max_body=256)
