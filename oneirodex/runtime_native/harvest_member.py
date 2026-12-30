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
    from oneirodex.utils.game_copies import add_copy, list_copies

    game = require_game(ctx)
    if ctx.method == 'POST':
        try:
            return {'copy': add_copy(ctx.user.id, game, body_dict(ctx))}, 201
        except ValueError as exc:
            raise ApiFailure(str(exc), 'bad_request') from None
    return {'copies': list_copies(ctx.user.id, game.uuid)}


def game_copy(ctx: JsonContext):
    from oneirodex.utils.game_copies import delete_copy, own_copy, update_copy

    game = require_game(ctx)
    copy_id = _copy_id(ctx)
    try:
        row = own_copy(ctx.user.id, copy_id, game.uuid)
        if ctx.method == 'DELETE':
            delete_copy(row)
            return {'deleted': copy_id}
        return {'copy': update_copy(row, body_dict(ctx))}
    except LookupError:
        raise ApiFailure('Copy not found', 'not_found') from None
    except ValueError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None


def my_copies(ctx: JsonContext):
    from oneirodex.utils.game_copies import my_shelf

    return my_shelf(ctx.user.id)


# -- app walkthroughs ---------------------------------------------------------

def my_walkthroughs(ctx: JsonContext):
    from oneirodex.utils.walkthroughs import finish_walkthrough, walkthrough_state

    if ctx.method == 'PUT':
        try:
            finish_walkthrough(ctx.user, body_dict(ctx).get('done'))
        except ValueError:
            raise ApiFailure('Unknown walkthrough', 'bad_request') from None
    return {'done': walkthrough_state(ctx.user)}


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


def play_week(ctx: JsonContext):
    from oneirodex.utils.play_habits import week_summary

    return week_summary(ctx.user)


def play_insights(ctx: JsonContext):
    from oneirodex.utils.play_insights import build

    return build(ctx.user, offset_minutes=ctx.query.get('offset'))


def play_rarest_unlock(ctx: JsonContext):
    from oneirodex.utils.play_insights import rarest_unlock

    return {'unlock': rarest_unlock(ctx.user)}


def play_next(ctx: JsonContext):
    """Games that fit the time there is, each with the reason."""
    from oneirodex.utils.play_next import pick

    exclude = [part for part in str(ctx.query.get('exclude') or '').split(',') if part][:50]
    try:
        return {'games': pick(ctx.user, str(ctx.query.get('time') or ''), exclude=exclude)}
    except ValueError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None


def play_log(ctx: JsonContext):
    from oneirodex.utils.play_log import log_play

    body = body_dict(ctx)
    game = require_game(ctx, str(body.get('game_uuid') or ''))
    try:
        return {'session': log_play(ctx.user, game, body).to_dict()}, 201
    except ValueError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None


def play_log_entry(ctx: JsonContext):
    from oneirodex.utils.play_log import remove_logged_play

    try:
        remove_logged_play(ctx.user, ctx.path_params['session_id'])
    except LookupError:
        raise ApiFailure('Session not found', 'not_found') from None
    except ValueError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None
    return {'deleted': ctx.path_params['session_id']}


def play_feed(ctx: JsonContext):
    from oneirodex.utils.play_log import parse_stamp, play_feed as build

    try:
        limit = int(ctx.query.get('limit') or 100)
        since = parse_stamp(ctx.query['since']) if ctx.query.get('since') else None
        return build(ctx.user, since=since, cursor=ctx.query.get('cursor') or None, limit=limit)
    except ValueError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None


# -- INSP-26 private list feeds -----------------------------------------------

def _feed_base(ctx: JsonContext) -> str:
    """Site URL from Settings when set, else the address this request used.

    Behind a reverse proxy the request address can be the internal one, and a
    feed link is pasted into a reader that needs the public one.
    """
    from oneirodex.utils.public_origin import configured_site_url, is_local_site_url

    configured = configured_site_url()
    if configured and not is_local_site_url(configured):
        return configured
    return str(ctx.request.base_url).rstrip('/')


def my_feeds(ctx: JsonContext):
    from oneirodex.utils.list_feeds import CALENDAR_KINDS, FeedError, create_feed, list_feeds

    if ctx.method == 'POST':
        body = body_dict(ctx)
        try:
            feed, token = create_feed(ctx.user, str(body.get('kind') or ''), body.get('collection_uuid'))
        except FeedError as exc:
            raise ApiFailure(str(exc), 'bad_request') from None
        base = _feed_base(ctx)
        links = {'rss_url': f'{base}/api/feeds/{token}.rss',
                 'json_url': f'{base}/api/feeds/{token}.json'}
        if feed['kind'] in CALENDAR_KINDS:
            links['ics_url'] = f'{base}/api/feeds/{token}.ics'
        return {'feed': feed, **links}, 201
    return {'feeds': list_feeds(ctx.user)}


def my_feed(ctx: JsonContext):
    from oneirodex.utils.list_feeds import revoke_feed

    try:
        revoke_feed(ctx.user, int(ctx.path_params['feed_id']))
    except (KeyError, ValueError, LookupError):
        raise ApiFailure('Feed not found', 'not_found') from None
    return {'revoked': True}


def _public_feed(ctx: JsonContext, fmt: str):
    from starlette.responses import Response

    from oneirodex.utils.list_feeds import (
        CALENDAR_KINDS, FeedUnavailable, feed_items, render_ics, render_json, render_rss, resolve_token,
    )

    feed, owner = resolve_token(ctx.path_params.get('token') or '')
    if feed is None or (fmt == 'ics' and feed.kind not in CALENDAR_KINDS):
        raise ApiFailure('Feed not found', 'not_found')
    try:
        title, items = feed_items(feed, owner)
    except FeedUnavailable as exc:
        raise ApiFailure(str(exc), 'unavailable') from None
    base = _feed_base(ctx)
    headers = {'Cache-Control': 'private, max-age=300', 'X-Robots-Tag': 'noindex'}
    if fmt == 'ics':
        return Response(render_ics(title, items), media_type='text/calendar', headers=headers)
    if fmt == 'rss':
        return Response(render_rss(title, items, base_url=base), media_type='application/rss+xml',
                        headers=headers)
    return Response(render_json(title, items, base_url=base), media_type='application/feed+json',
                    headers=headers)


def public_feed_rss(ctx: JsonContext):
    return _public_feed(ctx, 'rss')


def public_feed_json(ctx: JsonContext):
    return _public_feed(ctx, 'json')


def public_feed_ics(ctx: JsonContext):
    return _public_feed(ctx, 'ics')


# -- INSP-11 Linux / Steam Deck compatibility --------------------------------

def game_linux_compat(ctx: JsonContext):
    from oneirodex.utils.linux_compat import linux_compat_for_game

    game = require_game(ctx)
    return {'linux_compat': linux_compat_for_game(game)}


# -- INSP-25 gamepad-to-keyboard profiles ---------------------------------------

def controller_profile(ctx: JsonContext):
    from oneirodex.utils import controller_profiles as profiles

    game = require_game(ctx)
    if ctx.method == 'GET':
        row = profiles.get_profile(ctx.user.id, game.uuid)
        return {
            'profile': row.to_dict() if row else None,
            'controls': list(profiles.CONTROLS),
            'keys': sorted(profiles.KEYS, key=lambda k: (len(k) > 1, k)),
        }
    if ctx.method == 'DELETE':
        profiles.save_profile(ctx.user.id, game.uuid, {})
        return {'profile': None}
    try:
        row = profiles.save_profile(ctx.user.id, game.uuid, body_dict(ctx).get('mapping'))
    except profiles.ProfileError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None
    return {'profile': row.to_dict() if row else None}


# -- game history timeline ------------------------------------------------------

def game_history(ctx: JsonContext):
    from oneirodex.utils.game_history import game_history as build

    game = require_game(ctx)
    return build(ctx.user.id, game)


# -- per-device play readiness ------------------------------------------------

def game_play_routes(ctx: JsonContext):
    from oneirodex.utils.play_readiness import route_readiness

    game = require_game(ctx)
    return {'routes': route_readiness(ctx.user, game)}


# -- INSP-17 age ratings (librarian backfill) --------------------------------

def age_ratings_tool(ctx: JsonContext):
    from oneirodex.utils.age_ratings import age_rating_status, backfill_age_ratings

    if ctx.method == 'POST':
        body = ctx.body if isinstance(ctx.body, dict) else {}
        try:
            limit = int(body.get('limit') or 50)
        except (TypeError, ValueError):
            raise ApiFailure('limit must be a number', 'bad_request') from None
        result = backfill_age_ratings(limit)
        return {**result, 'status': age_rating_status()}
    return {'status': age_rating_status()}


# -- LAN / A2S game-server discovery (admin) ---------------------------------

def game_server_discover(ctx: JsonContext):
    from oneirodex.utils import a2s

    body = body_dict(ctx)
    subnet = str(body.get('subnet') or '').strip() or a2s.default_subnet()
    try:
        servers = a2s.discover(subnet)
    except a2s.A2SError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None
    return {'subnet': subnet, 'servers': servers}


# -- INSP-27 handheld custom-firmware sync -----------------------------------

def handheld_manifest(ctx: JsonContext):
    import re

    from starlette.responses import PlainTextResponse

    from oneirodex.utils import handheld_sync as handheld

    cfw = str(ctx.query.get('cfw') or '').strip().lower()
    source = str(ctx.query.get('source') or 'favorites').strip()
    fit = str(ctx.query.get('fit') or '').strip().replace(',', '.')
    try:
        if fit and not (re.fullmatch(r'\d{1,5}(\.\d{1,3})?', fit) and float(fit) > 0):
            raise handheld.HandheldError('fit is a size in GB, such as 64')
        rows = handheld.build_manifest(ctx.user, cfw=cfw, source=source, fit_gb=float(fit) if fit else None)
    except handheld.HandheldError as exc:
        raise ApiFailure(str(exc), exc.code) from None
    return PlainTextResponse(handheld.render_manifest(rows, cfw=cfw),
                             headers={'Cache-Control': 'no-store'})


# -- Plugin event hooks (admin) ----------------------------------------------

def plugin_hooks(ctx: JsonContext):
    import time

    from oneirodex.utils import plugin_hooks as hooks

    if ctx.method == 'GET':
        from oneirodex.utils import plugin_install

        return {**hooks.status(), **plugin_install.status()}
    if not hooks.hooks_enabled():
        raise ApiFailure('Plugin hooks are off. Set ENABLE_PLUGIN_HOOKS=true.', 'unavailable')
    slug = str(body_dict(ctx).get('slug') or '').strip()
    if not slug:
        raise ApiFailure('slug is required', 'bad_request')
    if any(hook.slug == slug and not hook.on for hook in hooks.get_runner().hooks(refresh=True)):
        raise ApiFailure('This plugin is off. Turn it on first.', 'conflict')
    run = hooks.get_runner().run_now(slug, {
        'type': 'test', 'payload': {'message': 'Test run from the admin Plugins page'},
        'ts': time.time(),
    })
    if run is None:
        raise ApiFailure('No hook with that folder name', 'not_found')
    return {'run': run.to_dict()}


def _browser_admin(ctx: JsonContext) -> None:
    # An API token can leak from a script; adding code to the server needs a person signed in.
    if ctx.token is not None:
        raise ApiFailure('Sign in on the admin page to change plugins.', 'forbidden')


def plugin_package(ctx: JsonContext):
    """Body: the zip itself, or {"url"}. Answers what is in it; ``?install=<sha256>`` installs it."""
    import json

    from oneirodex.utils import plugin_install
    from oneirodex.utils.event_logging import log_system_event

    _browser_admin(ctx)
    if not plugin_install.install_enabled():
        raise ApiFailure('Installing plugins is off. Set ENABLE_PLUGIN_HOOKS=true and ENABLE_PLUGIN_INSTALL=true.',
                         'unavailable')
    data, source = ctx.body or b'', str(ctx.query.get('name') or 'an uploaded file')
    confirm = ctx.query.get('install')
    try:
        if data[:1] == b'{':
            try:
                source = str(json.loads(data).get('url') or '').strip()
            except (ValueError, AttributeError):
                raise ApiFailure('Send a zip file or a link.', 'bad_request') from None
            data = plugin_install.fetch_package(source)
        found = plugin_install.open_package(data, confirm=confirm, source=source, by=ctx.user.name)
    except plugin_install.PluginError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None
    if confirm is not None:
        log_system_event(f'Plugin installed: {found["slug"]} ({found["sha256"][:12]})', 'plugin',
                         audit_user=ctx.user.id)
    return {'package': found, 'installed': confirm is not None}


def plugin_one(ctx: JsonContext):
    from oneirodex.utils import plugin_install
    from oneirodex.utils.event_logging import log_system_event

    _browser_admin(ctx)
    slug = ctx.path_params['slug']
    try:
        if ctx.method == 'DELETE':
            plugin_install.remove(slug)
            done = 'removed'
        else:
            on = body_dict(ctx).get('on')
            if not isinstance(on, bool):
                raise ApiFailure('on must be true or false', 'bad_request')
            plugin_install.switch(slug, on)
            done = 'turned on' if on else 'turned off'
    except LookupError:
        raise ApiFailure('No plugin with that name', 'not_found') from None
    except plugin_install.PluginError as exc:
        raise ApiFailure(str(exc), 'conflict') from None
    log_system_event(f'Plugin {done}: {slug}', 'plugin', audit_user=ctx.user.id)
    return {'ok': True}


# -- INSP-16 game-server power (admin) --------------------------------------

_POWER_CODES = {400: 'bad_request', 404: 'not_found', 503: 'unavailable'}


def _game_server(ctx: JsonContext):
    from sqlalchemy import select

    from oneirodex.models import GameServer
    from oneirodex.runtime_native.db_session import native_db as db

    server = db.session.execute(
        select(GameServer).filter_by(uuid=str(ctx.path_params.get('server_uuid') or ''))
    ).scalars().first()
    if server is None:
        raise ApiFailure('Server not found', 'not_found')
    return server


def game_server_power(ctx: JsonContext):
    from oneirodex.utils import game_server_panel as panel
    from oneirodex.utils import game_server_power as power

    server = _game_server(ctx)
    container = (server.container_id or '').strip()
    in_panel = panel.server_id(container)
    base = {'uuid': server.uuid, 'available': panel.available() if in_panel else power.power_available(),
            'container': container or None}
    if not base['available'] or not container:
        if ctx.method == 'POST':
            raise ApiFailure(
                'Server power is not set up for this server' if base['available']
                else 'Server power is off: set GAME_SERVER_PANEL_URL and GAME_SERVER_PANEL_KEY' if in_panel
                else 'Server power is off: set GAME_SERVER_DOCKER_HOST',
                'unavailable',
            )
        return {**base, 'state': None}
    try:
        if ctx.method == 'POST':
            action = str(body_dict(ctx).get('action') or '')
            state = panel.power(in_panel, action) if in_panel else power.power_container(container, action)
        else:
            state = panel.state(in_panel) if in_panel else power.container_state(container)
    except power.PowerError as exc:
        if ctx.method == 'GET':
            return {**base, 'state': None, 'error': str(exc)}
        raise ApiFailure(str(exc), _POWER_CODES.get(exc.status, 'bad_gateway')) from None
    return {**base, **state}


# -- INSP-12 short-code device pairing ------------------------------------

def _pairing_call(fn, *args):
    from oneirodex.utils.device_pairing import PairingError

    try:
        return fn(*args)
    except PairingError as exc:
        raise ApiFailure(str(exc), exc.code) from None


def pairing_start(ctx: JsonContext):
    from oneirodex.utils import login_rate_limit as limiter
    from oneirodex.utils.device_pairing import start_pairing
    from oneirodex.utils.trusted_proxy import forwarded_client_ip

    body = body_dict(ctx)
    # Anyone can start a pairing and only so many may be open at once, so one
    # address must not be able to take every slot.
    key = limiter.auth_endpoint_key('pairing_start', forwarded_client_ip(ctx.request, ctx.flask_app.config))
    if limiter.is_rate_limited(key):
        raise ApiFailure('Too many pairing codes from this device. Try again in a few minutes.',
                         'rate_limited')
    limiter.record_failure(key)
    return _pairing_call(start_pairing, body.get('device_name'), body.get('preset'))


def pairing_claim(ctx: JsonContext):
    from oneirodex.utils.device_pairing import claim_pairing

    body = body_dict(ctx)
    return _pairing_call(claim_pairing, body.get('pairing_id'), body.get('poll_secret'))


def pairing_approve(ctx: JsonContext):
    from oneirodex.utils.device_pairing import approve_pairing, describe_code

    if ctx.method == 'GET':
        return _pairing_call(describe_code, ctx.query.get('code'))
    return _pairing_call(approve_pairing, ctx.user, body_dict(ctx).get('code'))


# -- INSP-1 cross-device PC save sync ----------------------------------------

def _save_call(fn, *args, **kwargs):
    from oneirodex.utils.pc_save_sync import SaveSyncError

    try:
        return fn(*args, **kwargs)
    except SaveSyncError as exc:
        raise ApiFailure(str(exc), exc.code, detail=exc.detail) from None


def pc_saves(ctx: JsonContext):
    from oneirodex.utils import pc_save_sync as sync

    game = require_game(ctx)
    if ctx.method == 'GET':
        return sync.list_snapshots(ctx.user.id, game.uuid)
    headers = ctx.request.headers
    parent_raw = (headers.get('x-parent-revision') or '').strip()
    try:
        parent = int(parent_raw) if parent_raw else None
    except ValueError:
        raise ApiFailure('X-Parent-Revision must be a number', 'bad_request') from None
    force = (headers.get('x-force') or '').strip().lower() in ('1', 'true', 'yes')
    result = _save_call(
        sync.store_snapshot, ctx.user.id, game.uuid, ctx.body or b'',
        parent_revision=parent, device_name=headers.get('x-device-name') or '', force=force,
    )
    return result, (200 if result['unchanged'] else 201)


def pc_save_archive(ctx: JsonContext):
    from starlette.responses import FileResponse

    from oneirodex.utils import pc_save_sync as sync

    game = require_game(ctx)
    try:
        revision = int(ctx.path_params.get('revision'))
    except (TypeError, ValueError):
        raise ApiFailure('Revision not found', 'not_found') from None
    path = _save_call(sync.archive_file, ctx.user.id, game.uuid, revision)
    return FileResponse(path, media_type='application/zip',
                        filename=f'{game.uuid}-saves-r{revision}.zip')


def game_rating(ctx: JsonContext):
    from oneirodex.utils import game_ratings

    game = require_game(ctx)
    if ctx.method == 'GET':
        rating = game_ratings.get_rating(ctx.user.id, game.uuid)
        return {'rating': rating, 'tier': game_ratings.tier_for(rating)}
    if ctx.method == 'DELETE':
        return game_ratings.set_rating(ctx.user.id, game.uuid)
    body = body_dict(ctx)
    try:
        return game_ratings.set_rating(
            ctx.user.id, game.uuid, rating=body.get('rating'), tier=body.get('tier'),
        )
    except game_ratings.RatingError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None


def my_tier_list(ctx: JsonContext):
    from oneirodex.utils.game_ratings import tier_list

    return tier_list(ctx.user)


def _review_year(ctx: JsonContext) -> int | None:
    raw = ctx.path_params.get('year') or ctx.query.get('year')
    if not raw:
        return None
    try:
        year = int(raw)
    except ValueError:
        raise ApiFailure('Pick a year like 2026.', 'bad_request') from None
    if not 1970 <= year <= 9999:
        raise ApiFailure('Pick a year like 2026.', 'bad_request')
    return year


def my_year_review(ctx: JsonContext):
    from oneirodex.utils.year_review import build

    return build(ctx.user, _review_year(ctx), offset_minutes=ctx.query.get('offset'))


def my_year_review_svg(ctx: JsonContext):
    from starlette.responses import Response

    from oneirodex.utils.private_games import pairs
    from oneirodex.utils.year_review import build, share_svg

    month = ctx.query.get('month')
    if month and (not month.isdecimal() or not 1 <= int(month) <= 12):
        raise ApiFailure('Pick a month from 1 to 12.', 'bad_request')
    review = build(ctx.user, _review_year(ctx), month=int(month) if month else None,
                   offset_minutes=ctx.query.get('offset'))
    # A picture to pass on names no game its member keeps private.
    private = {uuid for _, uuid in pairs({ctx.user.id})}
    review['top_games'] = [game for game in review['top_games'] if game['uuid'] not in private]
    return Response(share_svg(review, ctx.user.name), media_type='image/svg+xml',
                    headers={'Cache-Control': 'private, max-age=300'})


def my_export(ctx: JsonContext):
    import json
    from datetime import date

    from starlette.responses import Response

    from oneirodex.utils import member_export

    fmt = (ctx.path_params.get('fmt') or 'json').lower()
    if fmt not in ('json', 'csv'):
        raise ApiFailure('Pick json or csv.', 'not_found')
    data = member_export.build(ctx.user)
    stamp = date.today().isoformat()
    if fmt == 'csv':
        body, media = member_export.to_csv(data), 'text/csv; charset=utf-8'
    else:
        body, media = json.dumps(data, indent=2, ensure_ascii=False), 'application/json'
    return Response(body, media_type=media, headers={
        'Content-Disposition': f'attachment; filename="oneirodex-my-data-{stamp}.{fmt}"',
        'Cache-Control': 'no-store',
    })


def dashboard_widget(ctx: JsonContext):
    from oneirodex.utils.dashboard_widget import build

    return build(ctx.user)


def metrics(ctx: JsonContext):
    from starlette.responses import Response

    from oneirodex.utils.dashboard_widget import build, render_prometheus

    return Response(render_prometheus(build(ctx.user)),
                    media_type='text/plain; version=0.0.4')


# -- giving a save to a friend ------------------------------------------------

def share_save(ctx: JsonContext):
    from oneirodex.utils.save_gifts import GiftError, give_save

    game = require_game(ctx)
    try:
        slot = give_save(ctx.user, game, str(ctx.path_params['slot_name']), body_dict(ctx).get('user_id'))
    except GiftError as exc:
        raise ApiFailure(str(exc), exc.code) from None
    return {'shared': True, 'slot_name': slot}, 201


def my_backlog(ctx: JsonContext):
    from oneirodex.utils.backlog import build

    return build(ctx.user)


def app_update(ctx: JsonContext):
    from oneirodex.utils.app_update_check import status

    return status()


def _romm_login(body: dict) -> dict:
    url = str(body.get('url') or '').strip()
    if not url:
        raise ApiFailure("Enter RomM's address.", 'bad_request')
    return {
        'url': url,
        'root': str(body.get('root') or '').strip(),
        'token': str(body.get('token') or '').strip() or None,
        'username': str(body.get('username') or '').strip() or None,
        'password': str(body.get('password') or '') or None,
    }


def admin_romm(ctx: JsonContext):
    from oneirodex.utils import romm_import

    action = ctx.path_params.get('action')
    if action == 'matches':
        if ctx.method == 'GET':
            return {'waiting': len(romm_import.unmatched_with_hints())}
        return romm_import.apply_hints(ctx.flask_app, ctx.user)
    body = body_dict(ctx)
    login = _romm_login(body)
    try:
        if action == 'preview':
            return romm_import.preview(app=ctx.flask_app, **login)
        if action == 'import':
            slugs = body.get('platforms') or []
            if not isinstance(slugs, list) or not slugs:
                raise ApiFailure('Pick at least one platform.', 'bad_request')
            return romm_import.run_import(app=ctx.flask_app, slugs=[str(s) for s in slugs][:200],
                                          **login)
    except romm_import.RommError as exc:
        raise ApiFailure(str(exc), 'bad_request') from None
    raise ApiFailure('Not found', 'not_found')


def admin_backups(ctx: JsonContext):
    from oneirodex.utils import backup_settings
    from oneirodex.utils.db_backup import BackupError

    if ctx.method == 'POST':
        try:
            return {'backup': backup_settings.run_backup(automatic=False), **backup_settings.summary()}, 201
        except BackupError as exc:
            raise ApiFailure(str(exc), 'unavailable') from None
    if ctx.method == 'PUT':
        try:
            backup_settings.save(body_dict(ctx))
        except ValueError as exc:
            raise ApiFailure(str(exc), 'bad_request') from None
        _audit_backups('Backup settings changed')
    return backup_settings.summary()


def _audit_backups(message: str) -> None:
    from oneirodex.utils.event_logging import log_system_event

    log_system_event(message, event_type='audit', event_level='information')


def admin_backup(ctx: JsonContext):
    from starlette.responses import FileResponse

    from oneirodex.utils import backup_settings, db_backup

    folder = backup_settings.folder_of(backup_settings.load())
    try:
        path = db_backup.resolve(folder, str(ctx.path_params.get('name') or ''))
    except LookupError:
        raise ApiFailure('Backup not found', 'not_found') from None
    if ctx.method == 'DELETE':
        path.unlink(missing_ok=True)
        _audit_backups(f'Backup deleted: {path.name}')
        return {'deleted': path.name, **backup_settings.summary()}
    return FileResponse(path, media_type='application/octet-stream', filename=path.name)


def admin_backup_restore(ctx: JsonContext):
    """Ask for a restore at the next start (POST), or call it off (DELETE)."""
    from oneirodex.utils import backup_restore, backup_settings, db_backup

    if ctx.method == 'DELETE':
        backup_restore.cancel()
        _audit_backups('Restore cancelled')
        return backup_settings.summary()
    folder = backup_settings.folder_of(backup_settings.load())
    try:
        path = db_backup.resolve(folder, str(body_dict(ctx).get('name') or ''))
        backup_restore.request(path)
    except LookupError:
        raise ApiFailure('Backup not found', 'not_found') from None
    except db_backup.BackupError as exc:
        raise ApiFailure(str(exc), 'conflict') from None
    _audit_backups(f'Restore requested for the next start: {path.name}')
    return backup_settings.summary()


def build_harvest_member_routes(flask_app, **kwargs) -> JsonRoutes:
    routes = JsonRoutes(flask_app, **kwargs)
    routes.add('/api/games/{game_uuid}/copies', ['GET', 'POST'], game_copies)
    routes.add('/api/games/{game_uuid}/copies/{copy_id}', ['PUT', 'DELETE'], game_copy)
    routes.add('/api/me/copies', ['GET'], my_copies)
    routes.add('/api/me/walkthroughs', ['GET', 'PUT'], my_walkthroughs, max_body=1024)
    routes.add('/api/games/{game_uuid}/linux_compat', ['GET'], game_linux_compat)
    routes.add('/api/games/{game_uuid}/history', ['GET'], game_history)
    routes.add('/api/games/{game_uuid}/controller_profile', ['GET', 'PUT', 'DELETE'],
               controller_profile)
    routes.add('/api/games/{game_uuid}/play_routes', ['GET'], game_play_routes)
    routes.add('/api/library_tools/age_ratings', ['GET', 'POST'], age_ratings_tool, role='librarian')
    routes.add('/api/playtime/heatmap', ['GET'], play_heatmap)
    routes.add('/api/me/backlog', ['GET'], my_backlog)
    routes.add('/api/me/tier-list', ['GET'], my_tier_list)
    routes.add('/api/me/year-review', ['GET'], my_year_review)
    routes.add('/api/me/export.{fmt}', ['GET'], my_export)
    routes.add('/api/widget', ['GET'], dashboard_widget)
    routes.add('/api/metrics', ['GET'], metrics)
    routes.add('/api/games/{game_uuid}/saves/{slot_name}/share', ['POST'], share_save,
               write_scope='write:saves', max_body=1024)
    routes.add('/api/admin/romm/{action}', ['GET', 'POST'], admin_romm, role='admin',
               max_body=16 * 1024)
    routes.add('/api/me/year-review/{year}.svg', ['GET'], my_year_review_svg)
    routes.add('/api/games/{game_uuid}/rating', ['GET', 'PUT', 'DELETE'], game_rating,
               max_body=1024)
    routes.add('/api/playtime/week', ['GET'], play_week)
    routes.add('/api/playtime/insights', ['GET'], play_insights)
    routes.add('/api/playtime/rarest-unlock', ['GET'], play_rarest_unlock)
    routes.add('/api/me/play-next', ['GET'], play_next)
    routes.add('/api/playtime/feed', ['GET'], play_feed)
    routes.add('/api/playtime/log', ['POST'], play_log, write_scope='write:presence', max_body=8192)
    routes.add('/api/playtime/log/{session_id:int}', ['DELETE'], play_log_entry,
               write_scope='write:presence')
    routes.add('/api/playtime/recent', ['GET'], play_sessions_recent)
    routes.add('/api/playtime/sessions/{session_id}/note', ['PUT'], play_session_note)
    routes.add('/api/me/feeds', ['GET', 'POST'], my_feeds, role='user')
    routes.add('/api/me/feeds/{feed_id}', ['DELETE'], my_feed, role='user')
    routes.add('/api/feeds/{token}.rss', ['GET'], public_feed_rss, anonymous=True)
    routes.add('/api/feeds/{token}.ics', ['GET'], public_feed_ics, anonymous=True)
    routes.add('/api/feeds/{token}.json', ['GET'], public_feed_json, anonymous=True)
    from oneirodex.utils.pc_save_sync import max_upload_bytes

    routes.add('/api/games/{game_uuid}/pc_saves', ['GET', 'POST'], pc_saves,
               write_scope='write:download', max_body=max_upload_bytes(), raw_body=True)
    routes.add('/api/games/{game_uuid}/pc_saves/{revision}/archive', ['GET'], pc_save_archive)
    routes.add('/api/pairing/start', ['POST'], pairing_start, anonymous=True, csrf=False,
               max_body=2048)
    routes.add('/api/pairing/claim', ['POST'], pairing_claim, anonymous=True, csrf=False,
               max_body=2048)
    routes.add('/api/pairing/approve', ['GET', 'POST'], pairing_approve, write_scope='admin')
    routes.add('/api/game-servers/discover', ['POST'], game_server_discover, role='admin',
               max_body=1024)
    routes.add('/api/handheld/manifest', ['GET'], handheld_manifest)
    routes.add('/api/admin/app-update', ['GET'], app_update, role='admin')
    routes.add('/api/admin/backups', ['GET', 'POST', 'PUT'], admin_backups, role='admin', max_body=4096)
    routes.add('/api/admin/backup-restore', ['POST', 'DELETE'], admin_backup_restore, role='admin',
               max_body=1024)
    routes.add('/api/admin/backups/{name}', ['GET', 'DELETE'], admin_backup, role='admin')
    routes.add('/api/admin/plugin_package', ['POST'], plugin_package, role='admin',
               max_body=20 * 1024 * 1024, raw_body=True)
    routes.add('/api/admin/plugin_hooks/{slug}', ['PUT', 'DELETE'], plugin_one, role='admin', max_body=1024)
    routes.add('/api/admin/plugin_hooks', ['GET', 'POST'], plugin_hooks, role='admin',
               max_body=1024)
    routes.add('/api/game-servers/{server_uuid}/power', ['GET', 'POST'], game_server_power,
               role='admin')
    from .noctiflux_routes import register_noctiflux_routes

    register_noctiflux_routes(routes)
    from .retroarch_dav import register_save_routes

    register_save_routes(routes)
    from .media_member import register_media_routes

    register_media_routes(routes)
    from .captures_member import register_capture_routes
    from .gog_copies_admin import register_gog_copy_routes
    from .collecting_member import register_collecting_routes

    register_collecting_routes(routes)
    register_capture_routes(routes)
    register_gog_copy_routes(routes)
    from .arcade_member import register_arcade_routes
    from .devices_member import register_device_routes
    from .handheld_apps import register_handheld_app_routes
    from .screens_member import register_screen_routes
    from .sheets_member import register_sheet_routes
    from .tracking_member import register_tracking_routes
    from .web_games_member import register_web_game_routes
    from .evenings import register_evening_routes
    from .guest_mode import register_guest_mode_routes
    from .arcade_party_member import register_arcade_party_routes
    from .household_member import register_household_routes
    from .library_care import register_library_care_routes
    from .playing import register_playing_routes
    from .copies_member import register_copy_routes
    from .rooms_member import register_room_routes
    from .voice_member import register_voice_routes

    register_arcade_routes(routes)
    register_arcade_party_routes(routes)
    register_household_routes(routes)
    register_library_care_routes(routes)
    register_playing_routes(routes)
    register_evening_routes(routes)
    register_device_routes(routes)
    register_handheld_app_routes(routes)
    register_sheet_routes(routes)
    register_screen_routes(routes)
    register_web_game_routes(routes)
    register_tracking_routes(routes)
    register_guest_mode_routes(routes)
    register_copy_routes(routes)
    register_room_routes(routes)
    register_voice_routes(routes)
    return routes


def mount_harvest_member_routes(app: FastAPI, flask_app, **kwargs):
    from .handheld_apps import mount_handheld_apps
    from .retroarch_dav import mount_retroarch_dav
    from .second_factor import mount_second_factor_routes

    mount_retroarch_dav(app, flask_app, **kwargs)
    mount_handheld_apps(app, flask_app, **kwargs)
    mount_second_factor_routes(app, flask_app, **kwargs)
    return build_harvest_member_routes(flask_app, **kwargs).mount(app)
