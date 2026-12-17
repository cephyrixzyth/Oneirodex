"""Admin endpoints for the Noctiflux bridge.

Registered on the harvest JSON routes (see ``harvest_member``), all admin only:

    GET  /api/admin/noctiflux                 settings, job summary and recent jobs
    PUT  /api/admin/noctiflux                 save settings
    POST /api/admin/noctiflux/test            ask Noctiflux for its status, blueprints, workers
    POST /api/admin/noctiflux/install         import the starter blueprints, remember their ids
    GET  /api/admin/noctiflux/plugin.zip      the element plugin and Docker Mod for Noctiflux
    POST /api/admin/noctiflux/poll            follow active jobs now
    GET  /api/admin/noctiflux/jobs            jobs, newest first (?game_uuid=)
    POST /api/admin/noctiflux/jobs/{job}/cancel|retry
    GET  /api/admin/noctiflux/games/{game_uuid}   recipes that apply to one game
    POST /api/admin/noctiflux/games/{game_uuid}   {"recipe"}: send that game's files
    GET  /api/admin/noctiflux/downloads       finished downloads and the libraries to unpack into
    POST /api/admin/noctiflux/downloads       {"content_path", "library_uuid", "name"}
"""
from __future__ import annotations

from .json_routes import ApiFailure, JsonContext, body_dict


def _errors():
    from oneirodex.utils.noctiflux_bridge import NoctifluxConfigError
    from oneirodex.utils.noctiflux_client import NoctifluxError
    from oneirodex.utils.noctiflux_jobs import NoctifluxJobError

    return NoctifluxConfigError, NoctifluxError, NoctifluxJobError


def _run(fn):
    config_error, client_error, job_error = _errors()
    try:
        return fn()
    except LookupError as exc:
        raise ApiFailure(str(exc) or 'Not found', 'not_found') from None
    except client_error as exc:
        raise ApiFailure(str(exc), 'unavailable') from None
    except (config_error, job_error, ValueError) as exc:
        raise ApiFailure(str(exc), 'bad_request') from None


def noctiflux_settings(ctx: JsonContext):
    from oneirodex.utils import noctiflux_bridge as bridge
    from oneirodex.utils import noctiflux_jobs as jobs

    if ctx.method == 'PUT':
        return _run(lambda: {'settings': bridge.save_settings(body_dict(ctx))})
    return {'settings': bridge.public_settings(), 'summary': jobs.summary(),
            'jobs': jobs.list_jobs(limit=50)}


def noctiflux_action(ctx: JsonContext):
    from oneirodex.utils import noctiflux_bridge as bridge
    from oneirodex.utils import noctiflux_jobs as jobs

    action = ctx.path_params.get('action')
    if action == 'test':
        return _run(bridge.test_connection)
    if action == 'install':
        keys = body_dict(ctx).get('recipes')
        if keys is not None and not isinstance(keys, list):
            raise ApiFailure('recipes must be a list', 'bad_request')
        return _run(lambda: bridge.install_starter_pack([str(k) for k in keys] if keys else None))
    if action == 'poll':
        return _run(lambda: {'counts': jobs.poll_jobs(), 'summary': jobs.summary(),
                             'jobs': jobs.list_jobs(limit=50)})
    if action == 'downloads':
        body = body_dict(ctx)
        return _run(lambda: ({'job': jobs.send_download(
            str(body.get('content_path') or ''), str(body.get('library_uuid') or ''),
            name=str(body.get('name') or '') or None, user_id=getattr(ctx.user, 'id', None))}, 201))
    raise ApiFailure('Not found', 'not_found')


def noctiflux_downloads(ctx: JsonContext):
    from oneirodex.utils import noctiflux_jobs as jobs

    return _run(jobs.completed_downloads)


def noctiflux_plugin(ctx: JsonContext):
    from starlette.responses import Response

    from oneirodex.utils.noctiflux_bridge import plugin_archive

    return Response(plugin_archive(), media_type='application/zip', headers={
        'Content-Disposition': 'attachment; filename="oneirodex-noctiflux.zip"'})


def noctiflux_jobs(ctx: JsonContext):
    from oneirodex.utils import noctiflux_jobs as jobs

    try:
        limit = int(ctx.query.get('limit') or 100)
    except ValueError:
        limit = 100
    return {'jobs': jobs.list_jobs(game_uuid=ctx.query.get('game_uuid') or None, limit=limit)}


def noctiflux_job(ctx: JsonContext):
    from oneirodex.utils import noctiflux_jobs as jobs

    job = str(ctx.path_params.get('job_uuid') or '')
    action = ctx.path_params.get('action')
    if action == 'cancel':
        return _run(lambda: {'job': jobs.cancel_job(job)})
    if action == 'retry':
        return _run(lambda: {'job': jobs.retry_job(job)})
    raise ApiFailure('Not found', 'not_found')


def noctiflux_game(ctx: JsonContext):
    from oneirodex.models import Game
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils import noctiflux_bridge as bridge
    from oneirodex.utils import noctiflux_jobs as jobs
    from sqlalchemy import select

    game_uuid = str(ctx.path_params.get('game_uuid') or '')
    if ctx.method == 'POST':
        recipe = str(body_dict(ctx).get('recipe') or '')
        return _run(lambda: ({'jobs': jobs.send_game(game_uuid, recipe,
                                                     user_id=getattr(ctx.user, 'id', None))}, 201))
    game = db.session.execute(select(Game).where(Game.uuid == game_uuid)).scalars().first()
    if game is None:
        raise ApiFailure('Game not found', 'not_found')
    current = bridge.settings()
    return {'ready': bridge.is_ready(current), 'recipes': jobs.recipes_for_game(game),
            'jobs': jobs.list_jobs(game_uuid=game_uuid, limit=10)}


def register_noctiflux_routes(routes) -> None:
    routes.add('/api/admin/noctiflux', ['GET', 'PUT'], noctiflux_settings, role='admin', max_body=16 * 1024)
    routes.add('/api/admin/noctiflux/plugin.zip', ['GET'], noctiflux_plugin, role='admin')
    routes.add('/api/admin/noctiflux/jobs', ['GET'], noctiflux_jobs, role='admin')
    routes.add('/api/admin/noctiflux/jobs/{job_uuid}/{action}', ['POST'], noctiflux_job, role='admin',
               max_body=1024)
    routes.add('/api/admin/noctiflux/games/{game_uuid}', ['GET', 'POST'], noctiflux_game, role='admin',
               max_body=1024)
    routes.add('/api/admin/noctiflux/downloads', ['GET'], noctiflux_downloads, role='admin')
    routes.add('/api/admin/noctiflux/{action}', ['POST'], noctiflux_action, role='admin', max_body=8 * 1024)
