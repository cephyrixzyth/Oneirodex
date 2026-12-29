"""Walkthroughs, soundtracks, "Will it run?" and the download limit."""
from __future__ import annotations

from .json_routes import ApiFailure, JsonContext, JsonRoutes, body_dict, require_game


def _call(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except LookupError as exc:
        raise ApiFailure(str(exc), 'not_found') from None
    except ValueError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None


# -- walkthroughs ------------------------------------------------------------

def _guide(ctx: JsonContext):
    from oneirodex.utils import game_guides

    return _call(game_guides.find, require_game(ctx).uuid, ctx.path_params.get('guide_id'))


def guides(ctx: JsonContext):
    from oneirodex.utils import game_guides

    return {'guides': game_guides.list_guides(ctx.user, require_game(ctx).uuid)}


def guide_add(ctx: JsonContext):
    from oneirodex.utils import game_guides

    game = require_game(ctx)
    return {'guide': _call(game_guides.add, game.uuid, str(ctx.query.get('name') or ''), ctx.body or b'')}, 201


def guide_change(ctx: JsonContext):
    from oneirodex.utils import game_guides

    guide = _guide(ctx)
    if ctx.method == 'DELETE':
        game_guides.remove(guide)
        return {'removed': True}
    return {'guide': _call(game_guides.rename, guide, body_dict(ctx).get('title'))}


def guide_text(ctx: JsonContext):
    from oneirodex.utils import game_guides

    guide = _guide(ctx)
    if guide.kind not in ('text', 'markdown'):
        raise ApiFailure('This walkthrough is not a text', 'bad_request')
    try:
        return {'text': game_guides.read_text(guide)}
    except OSError:
        raise ApiFailure('The file is missing on the server', 'not_found') from None


def guide_pdf(ctx: JsonContext):
    from starlette.responses import FileResponse

    from oneirodex.utils import game_guides

    guide = _guide(ctx)
    path = game_guides.file_path(guide)
    if guide.kind != 'pdf' or not path.is_file():
        raise ApiFailure('Walkthrough not found', 'not_found')
    return FileResponse(path, media_type='application/pdf', filename=f'{guide.title}.pdf',
                        content_disposition_type='inline',
                        headers={'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff'})


def guide_book(ctx: JsonContext):
    """What a book or a comic holds: its chapters, or its pages."""
    from oneirodex.utils import game_guides, guide_books

    guide = _guide(ctx)
    path = game_guides.file_path(guide)
    if guide.kind == 'epub':
        return {'chapters': _call(guide_books.chapters, path)}
    if guide.kind == 'comic':
        return {'pages': _call(guide_books.pages, path)}
    raise ApiFailure('This walkthrough is not a book', 'bad_request')


def guide_chapter(ctx: JsonContext):
    from oneirodex.utils import game_guides, guide_books

    guide = _guide(ctx)
    if guide.kind != 'epub':
        raise ApiFailure('This walkthrough has no chapters', 'bad_request')
    return {'content': _call(guide_books.chapter, game_guides.file_path(guide), ctx.path_params['number'])}


def guide_picture(ctx: JsonContext):
    from starlette.responses import Response

    from oneirodex.utils import game_guides, guide_books

    guide = _guide(ctx)
    if guide.kind not in ('epub', 'comic'):
        raise ApiFailure('Picture not found', 'not_found')
    data, media = _call(guide_books.picture, game_guides.file_path(guide), str(ctx.query.get('name') or ''))
    return Response(data, media_type=media, headers={
        'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff'})


def guide_bookmarks(ctx: JsonContext):
    from oneirodex.utils import game_guides

    return {'bookmarks': _call(game_guides.set_bookmarks, ctx.user, _guide(ctx), body_dict(ctx).get('bookmarks'))}


def guide_place(ctx: JsonContext):
    from oneirodex.utils import game_guides

    return {'place': _call(game_guides.set_place, ctx.user, _guide(ctx), body_dict(ctx).get('place'))}


# -- soundtracks -------------------------------------------------------------

def soundtrack(ctx: JsonContext):
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils import soundtracks

    game = require_game(ctx)
    # Looking in the folder is two or three directory listings, so a soundtrack
    # added a minute ago is there without a scan.
    soundtracks.index_game(game)
    db.session.commit()
    return {'tracks': soundtracks.game_tracks(game)}


def music(ctx: JsonContext):
    from oneirodex.utils import soundtracks

    return {'albums': soundtracks.albums(ctx.user), 'playlists': soundtracks.playlists(ctx.user)}


def music_mix(ctx: JsonContext):
    from oneirodex.utils import soundtracks

    return {'tracks': _call(soundtracks.mix, ctx.user, ctx.path_params.get('kind'))}


def music_find(ctx: JsonContext):
    """One step of looking through the whole library for soundtracks."""
    from oneirodex.utils import soundtracks

    after = body_dict(ctx).get('after') or 0
    if type(after) is not int or not 0 <= after < 2**31:
        raise ApiFailure('Send the last game id as a number', 'bad_request')
    return soundtracks.index_some(after)


def music_audio(ctx: JsonContext):
    from starlette.responses import FileResponse

    from oneirodex.models import GameTrack
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils import soundtracks
    from oneirodex.utils.security import get_allowed_base_directories, is_safe_path

    track = db.session.get(GameTrack, ctx.path_params['track_id'])
    if track is None:
        raise ApiFailure('Track not found', 'not_found')
    game = require_game(ctx, track.game_uuid)
    path, media = _call(soundtracks.track_file, track, game)
    if not is_safe_path(str(path), get_allowed_base_directories(ctx.flask_app))[0]:
        raise ApiFailure('Track not found', 'not_found')
    return FileResponse(_call(soundtracks.heard, track, path), media_type=media,
                        headers={'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff'})


def playlists(ctx: JsonContext):
    from oneirodex.utils import soundtracks

    body = body_dict(ctx)
    row = _call(soundtracks.make_playlist, ctx.user, body.get('name'), body.get('tracks'))
    return {'playlist': soundtracks.playlist_payload(ctx.user, row)}, 201


def playlist(ctx: JsonContext):
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils import soundtracks

    row = _call(soundtracks.playlist, ctx.user, ctx.path_params.get('playlist_id'))
    if ctx.method == 'DELETE':
        db.session.delete(row)
        db.session.commit()
        return {'removed': True}
    if ctx.method == 'PUT':
        _call(soundtracks.change_playlist, row, body_dict(ctx))
    return {'playlist': soundtracks.playlist_payload(ctx.user, row)}


# -- will it run, and the download limit --------------------------------------

def can_run(ctx: JsonContext):
    from oneirodex.utils import pc_fit

    return pc_fit.for_game(ctx.user, require_game(ctx))


def my_pc(ctx: JsonContext):
    from oneirodex.utils import pc_fit

    if ctx.method == 'PUT':
        return {'specs': _call(pc_fit.save_specs, ctx.user, body_dict(ctx))}
    return {'specs': pc_fit.specs_of(ctx.user)}


def download_pace(ctx: JsonContext):
    from oneirodex.utils import download_pace as pace

    if ctx.method == 'POST':
        return {'settings': _call(pace.save, body_dict(ctx))}
    return {'settings': pace.load()}


def register_media_routes(routes: JsonRoutes) -> None:
    from oneirodex.utils.game_guides import MAX_BYTES

    game = '/api/games/{game_uuid}'
    routes.add(f'{game}/guides', ['GET'], guides)
    routes.add(f'{game}/guides', ['POST'], guide_add, role='librarian', max_body=MAX_BYTES, raw_body=True)
    routes.add(f'{game}/guides/{{guide_id}}', ['PUT', 'DELETE'], guide_change, role='librarian', max_body=2048)
    routes.add(f'{game}/guides/{{guide_id}}/text', ['GET'], guide_text)
    routes.add(f'{game}/guides/{{guide_id}}/pdf', ['GET'], guide_pdf)
    routes.add(f'{game}/guides/{{guide_id}}/place', ['PUT'], guide_place, max_body=256)
    routes.add(f'{game}/guides/{{guide_id}}/bookmarks', ['PUT'], guide_bookmarks, max_body=32_768)
    routes.add(f'{game}/guides/{{guide_id}}/book', ['GET'], guide_book)
    routes.add(f'{game}/guides/{{guide_id}}/book/{{number:int}}', ['GET'], guide_chapter)
    routes.add(f'{game}/guides/{{guide_id}}/picture', ['GET'], guide_picture)
    routes.add(f'{game}/soundtrack', ['GET'], soundtrack)
    routes.add(f'{game}/can-run', ['GET'], can_run)
    routes.add('/api/me/pc', ['GET', 'PUT'], my_pc, max_body=2048)
    routes.add('/api/music', ['GET'], music)
    routes.add('/api/music/mix/{kind}', ['GET'], music_mix)
    routes.add('/api/music/find', ['POST'], music_find, role='librarian', max_body=256)
    routes.add('/api/music/tracks/{track_id:int}/audio', ['GET'], music_audio)
    routes.add('/api/music/playlists', ['POST'], playlists)
    routes.add('/api/music/playlists/{playlist_id}', ['GET', 'PUT', 'DELETE'], playlist)
    routes.add('/api/admin/download-pace', ['GET', 'POST'], download_pace, role='admin', max_body=2048)
