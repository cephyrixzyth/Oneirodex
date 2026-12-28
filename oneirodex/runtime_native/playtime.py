"""Native FastAPI play-session lifecycle and member playtime reads."""
from __future__ import annotations

from contextlib import nullcontext
from typing import Any, Callable

from fastapi import APIRouter, FastAPI, Request
from pydantic import ValidationError
from starlette.responses import JSONResponse, Response

from .acquire_status import _login_redirect
from .bounded_request_body import BODY_TOO_LARGE
from .json_routes import JsonRoutes, refuse_missing_scope_detail
from .request_auth import require_bearer_scope
from .route_plumbing import finish_response, resolve_auth as _auth

_MAX_JSON_BODY_BYTES = 64 * 1024


class PlaytimeData:
    uses_explicit_app = True

    flask_app = None

    def start(self, user, body):
        from oneirodex.utils.playtime import start_session
        from oneirodex.runtime_native.db_session import native_db as db

        row = start_session(
            user.id, body.game_uuid, client=body.client,
            config=self.flask_app.config if self.flask_app is not None else None,
        )
        db.session.refresh(row)
        return row

    def session(self, user, session_id: int):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import PlaySession

        row = db.session.get(PlaySession, session_id)
        return row if row is not None and row.user_id == user.id else None

    def heartbeat(self, session):
        from oneirodex.utils.playtime import heartbeat_session
        from oneirodex.runtime_native.db_session import native_db as db

        row = heartbeat_session(session)
        db.session.refresh(row)
        return row

    def play_time(self, user, session=None):
        """A limited child's time left; ends a browser session once there is none."""
        from oneirodex.utils import play_limits

        state = play_limits.status(user)
        if session is not None and session.client in play_limits.BROWSER_CLIENTS and play_limits.refusal(state):
            self.stop(session)
        return state

    def stop(self, session):
        from oneirodex.utils.playtime import end_session
        from oneirodex.runtime_native.db_session import native_db as db

        row = end_session(
            session,
            config=self.flask_app.config if self.flask_app is not None else None,
        )
        db.session.refresh(row)
        return row

    def me(self, user):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game, UserGameProgress
        from oneirodex.utils.library_acl import user_can_access_game

        rows = db.session.execute(
            select(UserGameProgress)
            .filter_by(user_id=user.id)
            .order_by(UserGameProgress.last_played_at.desc())
            .limit(100)
        ).scalars().all()
        game_uuids = [row.game_uuid for row in rows]
        games_by_uuid = {}
        if game_uuids:
            games = db.session.execute(
                select(Game).filter(Game.uuid.in_(game_uuids))
            ).scalars().all()
            games_by_uuid = {game.uuid: game for game in games}
        visible = [
            row for row in rows
            if row.game_uuid in games_by_uuid
            and user_can_access_game(user, games_by_uuid[row.game_uuid])
        ]
        games = []
        for row in visible:
            payload = row.to_dict()
            payload['game_name'] = games_by_uuid[row.game_uuid].name
            games.append(payload)
        return {
            'total_seconds': sum(int(row.total_seconds or 0) for row in visible),
            'games': games,
        }

    def game(self, user, game_uuid: str):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game, UserGameProgress
        from oneirodex.utils.library_acl import user_can_access_game

        game = db.session.execute(select(Game).filter_by(uuid=game_uuid)).scalars().first()
        if game is None or not user_can_access_game(user, game):
            return None, None
        row = db.session.execute(
            select(UserGameProgress).filter_by(user_id=user.id, game_uuid=game_uuid)
        ).scalars().first()
        if row is None:
            return None, {
                'user_id': user.id,
                'game_uuid': game_uuid,
                'total_seconds': 0,
                'session_count': 0,
                'last_played_at': None,
            }
        return row, row.to_dict()

    def share_svg(self, user, game_uuid: str):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game, UserGameProgress
        from oneirodex.utils.library_acl import user_can_access_game
        from oneirodex.utils.stats_share import build_playtime_share_svg

        game = db.session.execute(select(Game).filter_by(uuid=game_uuid)).scalars().first()
        if game is None:
            return None, ('Game not found', 'not_found')
        if not user_can_access_game(user, game):
            return None, ('Forbidden', 'forbidden')
        row = db.session.execute(
            select(UserGameProgress).filter_by(user_id=user.id, game_uuid=game_uuid),
        ).scalars().first()
        svg = build_playtime_share_svg(
            username=user.name,
            game_name=game.name,
            total_seconds=int(row.total_seconds) if row else 0,
            session_count=int(row.session_count) if row else 0,
        )
        return svg, None


def create_playtime_router(
    flask_app,
    *,
    find_user: Callable[[int], Any | None],
    find_token: Callable[[str], Any | None],
    commit_token_touch: Callable[[Any], None],
    load_user_id: Callable[[str], Any | None] | None = None,
    login_manager: Any | None = None,
    data_access=None,
    database_scope: Callable[[Any], Any] | None = None,
) -> APIRouter:
    data = data_access or PlaytimeData()
    if getattr(data, 'uses_explicit_app', False):
        data.flask_app = flask_app
    routes = JsonRoutes(
        flask_app, find_user=find_user, find_token=find_token,
        commit_token_touch=commit_token_touch, load_user_id=load_user_id,
        login_manager=login_manager, database_scope=database_scope,
        defaults={
            # A token without the write scope is refused before the sign-in check.
            'checks': ('csrf', 'scope', 'signed_in', 'role'),
            'signed_out': lambda routes, request, auth, scope=None: _login_redirect(
                flask_app, request, login_manager, auth),
            'max_body': _MAX_JSON_BODY_BYTES, 'raw_body': True, 'oversize': 'handler',
            'envelope': False, 'no_store': False, 'errors': 'propagate',
        },
    )
    router = routes.router

    def _with_play_time(user, session, *, stop=False):
        payload = session.to_dict()
        state = data.play_time(user, session if stop else None) if hasattr(data, 'play_time') else None
        return {**payload, 'play_time': state} if state else payload

    def start_session(ctx):
        from oneirodex.schemas.playtime import StartPlaytimeSessionBody
        from oneirodex.utils.play_limits import OutOfTime
        from oneirodex.utils.validation import format_validation_errors

        try:
            content_type = ctx.request.headers.get('content-type', '').split(';', 1)[0].strip().lower()
            is_json = content_type == 'application/json' or (
                content_type.startswith('application/') and content_type.endswith('+json')
            )
            payload = {}
            if is_json:
                if ctx.body is BODY_TOO_LARGE or len(ctx.body) > _MAX_JSON_BODY_BYTES:
                    return _api_error('Request body is too large.', 'payload_too_large')
                import json

                payload = json.loads(ctx.body or b'{}')
                if payload is None:
                    payload = {}
            body = StartPlaytimeSessionBody.model_validate(payload)
        except ValidationError as exc:
            return _api_error(
                'Invalid request.', 'unprocessable', detail=format_validation_errors(exc),
            )
        except Exception:  # noqa: BLE001 — malformed/missing JSON is an empty body
            try:
                body = StartPlaytimeSessionBody.model_validate({})
            except ValidationError as exc:
                return _api_error(
                    'Invalid request.', 'unprocessable',
                    detail=format_validation_errors(exc),
                )
        try:
            session = data.start(ctx.user, body)
            return _json_response(flask_app, _with_play_time(ctx.user, session), status=201)
        except OutOfTime as exc:
            return _api_error(str(exc), 'forbidden', detail={'play_time': exc.state})
        except PermissionError:
            return _api_error('Forbidden', 'forbidden')
        except ValueError as exc:
            return _api_error(str(exc), 'not_found')

    def heartbeat_session(ctx):
        session = data.session(ctx.user, ctx.path_params['session_id'])
        if session is None:
            return _api_error('Session not found', 'not_found')
        try:
            session = data.heartbeat(session)
            return _json_response(flask_app, _with_play_time(ctx.user, session, stop=True))
        except ValueError as exc:
            return _api_error(str(exc), 'bad_request')

    def stop_session(ctx):
        session = data.session(ctx.user, ctx.path_params['session_id'])
        if session is None:
            return _api_error('Session not found', 'not_found')
        return _json_response(flask_app, data.stop(session).to_dict())

    def playtime_game(ctx):
        _row, payload = data.game(ctx.user, ctx.path_params['game_uuid'])
        if payload is None:
            return _api_error('Forbidden', 'forbidden')
        return _json_response(flask_app, payload)

    routes.add('/api/playtime/sessions', ['POST'], start_session)
    routes.add('/api/playtime/sessions/{session_id:int}/heartbeat', ['POST'], heartbeat_session)
    routes.add('/api/playtime/sessions/{session_id:int}/stop', ['POST'], stop_session)
    routes.add(
        '/api/playtime/me', ['GET'], lambda ctx: _json_response(flask_app, data.me(ctx.user)),
        missing_scope=refuse_missing_scope_detail,
    )
    routes.add(
        '/api/playtime/games/{game_uuid}', ['GET'], playtime_game,
        missing_scope=refuse_missing_scope_detail,
    )

    @router.api_route('/api/playtime/share/{game_uuid}.svg', methods=['GET', 'HEAD'])
    def playtime_share_card(game_uuid: str, request: Request):
        scope = database_scope(flask_app) if database_scope else nullcontext()
        with scope:
            auth = _auth(request, flask_app, find_user, find_token, commit_token_touch,
                         load_user_id, login_manager)
            if auth.user is None:
                response = _login_redirect(flask_app, request, login_manager, auth)
            else:
                response = require_bearer_scope(auth, 'read:library')
                if response is None:
                    svg, error = data.share_svg(auth.user, game_uuid)
                    response = (
                        _api_error(error[0], error[1]) if error
                        else Response(content=svg, media_type='image/svg+xml')
                    )
            _finish(response, flask_app, auth)
            if request.method == 'HEAD':
                response.body = b''
            return response

    return router


def mount_playtime_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_playtime_router(flask_app, **kwargs))
    return app


def _api_error(message, code, *, detail=None):
    from oneirodex.utils.api_contract import api_error_payload

    payload, status = api_error_payload(message, code=code, detail=detail)
    return JSONResponse(payload, status_code=status)


def _json_response(flask_app, payload, *, status=200):
    from starlette.responses import Response

    response = flask_app.json.response(payload)
    return Response(content=response.get_data(), status_code=status,
                    headers={'Content-Type': response.headers.get('Content-Type', 'application/json')})


def _finish(response, flask_app, auth):
    return finish_response(response, flask_app, auth=auth)
