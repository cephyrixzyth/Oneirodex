"""Native FastAPI routes for related media on member game details."""
from __future__ import annotations

import json

from fastapi import APIRouter, FastAPI
from pydantic import ValidationError
from starlette.responses import JSONResponse

from .acquire_status import _login_redirect
from .json_routes import JsonRoutes, refuse_json, refuse_missing_scope_detail
from .route_plumbing import json_error as _error

MEDIA_KINDS = {
    'film': 'Film', 'series': 'TV series', 'anime': 'Anime', 'book': 'Book',
    'comic': 'Comic', 'music': 'Soundtrack / music', 'podcast': 'Podcast',
}
RELATIONS = {
    'adaptation': 'Adaptation of this game', 'tie_in': 'Tie-in',
    'soundtrack': 'Soundtrack', 'novelisation': 'Novelisation',
    'documentary': 'Documentary', 'inspired_by': 'Inspired by this game',
}
_DOWNLOADISH = ('download', 'torrent', 'magnet:', '.iso', '.mkv', '.mp4', 'warez')
_MAX_CREATE_BODY_BYTES = 1024 * 1024


class RelatedMediaData:
    def game(self, game_uuid):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game

        return db.session.execute(select(Game).filter_by(uuid=game_uuid)).scalars().first()

    def can_access(self, user, game):
        from oneirodex.utils.library_acl import user_can_access_game

        return bool(user_can_access_game(user, game))

    def items(self, game_uuid):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import GameRelatedMedia

        rows = db.session.execute(
            select(GameRelatedMedia).filter_by(game_uuid=game_uuid)
            .order_by(GameRelatedMedia.display_order.asc(), GameRelatedMedia.id.asc())
        ).scalars().all()
        return [row.to_dict() for row in rows]

    def create(self, game_uuid, user, payload):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import GameRelatedMedia

        row = GameRelatedMedia(
            game_uuid=game_uuid,
            media_kind=payload['media_kind'],
            relation=payload['relation'],
            title=payload['title'][:240],
            creator=payload['creator'],
            year=payload['year'],
            summary=payload['summary'],
            external_url=payload['external_url'],
            cover_url=payload['cover_url'],
            display_order=payload['display_order'],
            created_by_user_id=getattr(user, 'id', None),
        )
        db.session.add(row)
        db.session.commit()
        return row.to_dict()

    def delete(self, game_uuid, item_id):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import GameRelatedMedia

        row = db.session.get(GameRelatedMedia, item_id)
        if row is None or row.game_uuid != game_uuid:
            return False
        db.session.delete(row)
        db.session.commit()
        return True


def create_related_media_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    data = data_access or RelatedMediaData()
    routes = JsonRoutes(flask_app, **wiring, defaults={
        'no_store': False, 'errors': 'propagate', 'raw_body': True,
        'signed_out': lambda routes, request, auth, scope=None: _login_redirect(
            flask_app, request, routes.login_manager, auth),
    })
    # Editing is for librarians and admins; a token also needs the admin scope.
    librarian = {
        'role': 'librarian', 'below_role': refuse_json('Librarian or admin required'),
        'write_scope': 'admin', 'missing_scope': refuse_json('Librarian or admin required'),
    }

    def related_media_list(ctx):
        game_uuid = ctx.path_params['game_uuid']
        game = data.game(game_uuid)
        if game is None:
            return _error('Game not found', 'not_found')
        if not data.can_access(ctx.user, game):
            return _error('Forbidden', 'forbidden')
        items = data.items(game_uuid)
        counts = {}
        for item in items:
            kind = item['media_kind']
            counts[kind] = counts.get(kind, 0) + 1
        return _success({
            'game_uuid': game_uuid,
            'items': items,
            'available_kinds': [kind for kind in MEDIA_KINDS if counts.get(kind)],
            'counts': counts,
            'kinds': [{'id': key, 'label': label} for key, label in MEDIA_KINDS.items()],
            'relations': [{'id': key, 'label': label} for key, label in RELATIONS.items()],
        })

    def related_media_create(ctx):
        from oneirodex.schemas.related_media import CreateRelatedMediaBody
        from oneirodex.utils.validation import format_validation_errors

        game_uuid = ctx.path_params['game_uuid']
        try:
            body = CreateRelatedMediaBody.model_validate(_json_object(ctx.body))
        except ValidationError as exc:
            return _error(
                'Invalid request.', 'unprocessable', detail=format_validation_errors(exc),
            )
        if data.game(game_uuid) is None:
            return _error('Game not found', 'not_found')
        values, refusal = _create_values(body)
        if refusal is not None:
            return refusal
        return _success({'item': data.create(game_uuid, ctx.user, values)}, status=201)

    def related_media_delete(ctx):
        item_id = ctx.path_params['item_id']
        if data.delete(ctx.path_params['game_uuid'], item_id):
            return _success({'removed': item_id})
        return _error('Item not found', 'not_found')

    routes.add('/api/games/{game_uuid}/related_media', ['GET'], related_media_list,
               missing_scope=refuse_missing_scope_detail)
    routes.add('/api/games/{game_uuid}/related_media', ['POST'], related_media_create,
               max_body=_MAX_CREATE_BODY_BYTES, **librarian)
    routes.add('/api/games/{game_uuid}/related_media/{item_id:int}', ['DELETE'],
               related_media_delete, oversize='handler', **librarian)
    return routes.router


def mount_related_media_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_related_media_router(flask_app, **kwargs))
    return app


def _create_values(body):
    kind = (body.media_kind or '').strip().lower()
    if kind not in MEDIA_KINDS:
        return None, _error(
            f"media_kind must be one of: {', '.join(sorted(MEDIA_KINDS))}", 'bad_request',
        )
    relation = (body.relation or 'tie_in').strip().lower()
    if relation not in RELATIONS:
        return None, _error(
            f"relation must be one of: {', '.join(sorted(RELATIONS))}", 'bad_request',
        )
    try:
        external_url = _clean_url(body.external_url)
        cover_url = _clean_url(body.cover_url)
    except ValueError as exc:
        return None, _error(str(exc), 'bad_request')
    try:
        year = int(body.year) if body.year not in (None, '') else None
    except (TypeError, ValueError):
        return None, _error('year must be a number', 'bad_request')
    return {
        'media_kind': kind,
        'relation': relation,
        'title': body.title,
        'creator': (body.creator or '').strip()[:160] or None,
        'year': year,
        'summary': (body.summary or '').strip()[:1000] or None,
        'external_url': external_url,
        'cover_url': cover_url,
        'display_order': int(body.display_order or 0),
    }, None


def _clean_url(raw):
    url = (raw or '').strip()
    if not url:
        return None
    if not url.startswith(('http://', 'https://')):
        raise ValueError('Link must be an http(s) URL')
    if any(token in url.lower() for token in _DOWNLOADISH):
        raise ValueError('Link must point at a store or stream page, not a download')
    return url[:500]


def _json_object(raw_body):
    try:
        payload = json.loads(raw_body)
    except (TypeError, ValueError, UnicodeDecodeError):
        return {}
    return payload if isinstance(payload, dict) else {}


def _success(payload, *, status=200):
    from oneirodex.utils.api_contract import api_ok_payload

    return JSONResponse(api_ok_payload(payload), status_code=status)
