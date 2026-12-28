"""Admin routes for copies of the admin's own GOG installers (see ``utils/gog_copies``)."""
from __future__ import annotations

from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict


def _try(work, *args):
    from oneirodex.utils.gog_copies import CopyError

    try:
        return work(*args)
    except CopyError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None


def copies(ctx: JsonContext):
    from oneirodex.utils import gog_copies as gog

    if ctx.method == 'POST':
        body = body_dict(ctx)
        picked = [body.get(key) for key in ('product_id', 'system', 'language')]
        if not all(isinstance(value, str) and value for value in picked):
            raise ApiFailure('Pick a title, a system and a language.', 'bad_request')
        _try(gog.ask, ctx.user, *picked, body.get('extras') is True)
    return gog.overview(ctx.user, str(ctx.query.get('q') or '')[:100])


def offer(ctx: JsonContext):
    from oneirodex.utils import gog_copies as gog

    return _try(gog.offer, ctx.user, ctx.path_params['product_id'])


def one(ctx: JsonContext):
    from oneirodex.utils import gog_copies as gog

    copy_id = int(ctx.path_params['copy_id'])
    if ctx.method == 'DELETE':
        if not gog.forget(copy_id):
            raise ApiFailure('That copy is not on the list.', 'not_found')
    else:
        _try(gog.again, copy_id)
    return {'ok': True}


def register_gog_copy_routes(routes: JsonRoutes) -> None:
    routes.add('/api/admin/gog-copies', ['GET', 'POST'], copies, role='admin', max_body=1024)
    routes.add('/api/admin/gog-copies/offer/{product_id}', ['GET'], offer, role='admin')
    routes.add('/api/admin/gog-copies/{copy_id:int}', ['POST', 'DELETE'], one, role='admin', max_body=64)
