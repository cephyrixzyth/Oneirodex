"""Screenshots and clips from the captures folder."""
from __future__ import annotations

from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict, require_game


def _call(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except LookupError as exc:
        raise ApiFailure(str(exc), 'not_found') from None
    except ValueError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None


def _page(ctx: JsonContext) -> int:
    raw = str(ctx.query.get('page') or '1')
    if not raw.isascii() or not raw.isdigit() or not 1 <= len(raw) <= 6:
        raise ApiFailure('page is a number from 1', 'bad_request')
    return max(1, int(raw))


def captures(ctx: JsonContext):
    from oneirodex.utils import captures as store

    game_uuid = str(ctx.query.get('game') or '') or None
    if game_uuid:
        require_game(ctx, game_uuid)
    answer = store.listing(ctx.user, game_uuid=game_uuid, kind=ctx.query.get('kind'), only=ctx.query.get('only'),
                           page=_page(ctx))
    if not game_uuid and _page(ctx) == 1:
        answer['games'] = store.games_with_captures(ctx.user)
    return answer


def _one(ctx: JsonContext):
    from oneirodex.utils import captures as store

    return _call(store.find, ctx.user, ctx.path_params['capture_id'])


def capture(ctx: JsonContext):
    from oneirodex.utils import captures as store

    return {'capture': _call(store.change, ctx.user, _one(ctx), body_dict(ctx))}


def _send(path, media, name=None):
    from starlette.responses import FileResponse

    return FileResponse(path, media_type=media, filename=name, content_disposition_type='inline',
                        headers={'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff'})


def capture_file(ctx: JsonContext):
    from oneirodex.utils import captures as store

    row = _one(ctx)
    path, media = _call(store.file_of, row)
    return _send(path, media, path.name)


def capture_thumb(ctx: JsonContext):
    from oneirodex.utils import captures as store

    return _send(_call(store.thumb_of, _one(ctx)), 'image/jpeg')


def capture_keep(ctx: JsonContext):
    """A clip or picture from the browser player; GET says whether there is a place for it."""
    from oneirodex.utils import captures as store

    if ctx.method != 'POST':
        return {'can_keep': store.can_keep(ctx.user), 'max_bytes': store.MAX_KEPT_BYTES}
    return {'capture': _call(store.keep, ctx.user, require_game(ctx), ctx.body or b'')}, 201


def captures_admin(ctx: JsonContext):
    """What the folder holds; a POST looks through it now."""
    from oneirodex.utils import captures as store

    if ctx.method == 'POST':
        if not store.is_set_up():
            raise ApiFailure(f'There is no folder at {store.captures_folder()} in the container', 'bad_request')
        looked = store.refresh()
        if looked is None:
            raise ApiFailure('The folder is being read right now. Try again in a minute.', 'conflict')
        return {**store.summary(), 'looked': looked}
    return store.summary()


def register_capture_routes(routes: JsonRoutes) -> None:
    from oneirodex.utils.captures import MAX_KEPT_BYTES

    routes.add('/api/games/{game_uuid}/captures', ['GET', 'POST'], capture_keep, write_scope='write:saves',
               max_body=MAX_KEPT_BYTES, raw_body=True, body_after_checks=True)
    routes.add('/api/captures', ['GET'], captures)
    routes.add('/api/captures/{capture_id:int}', ['PUT'], capture, max_body=1024)
    routes.add('/api/captures/{capture_id:int}/file', ['GET'], capture_file)
    routes.add('/api/captures/{capture_id:int}/thumb', ['GET'], capture_thumb)
    routes.add('/api/admin/captures', ['GET', 'POST'], captures_admin, role='admin', max_body=64)
