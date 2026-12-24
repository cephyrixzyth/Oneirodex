"""Native read-only collection list and detail APIs."""
from __future__ import annotations

from contextlib import nullcontext
from typing import Any, Callable

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import JSONResponse

from .acquire_status import _companion_login_response as _login_redirect
from .bounded_request_body import BODY_TOO_LARGE
from .json_routes import JsonRoutes, refuse_missing_scope_detail
from .request_auth import request_auth_context, require_bearer_scope

COLLECTION_REORDER_BODY_MAX_BYTES = 64 * 1024


class CollectionReadData:
    def list(self, user, *, admin_access: bool):
        from sqlalchemy import func, select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game, GameCollection, GameCollectionItem

        rows = db.session.execute(
            select(GameCollection).order_by(GameCollection.created_at.desc())
        ).scalars().all()
        visible = [
            collection for collection in rows
            if collection.is_public
            or collection.owner_user_id == user.id
            or admin_access
        ]
        collection_ids = [collection.id for collection in visible]
        if collection_ids:
            item_query = (
                select(
                    GameCollectionItem.collection_id,
                    func.count(GameCollectionItem.id),
                )
                .join(Game, Game.uuid == GameCollectionItem.game_uuid)
                .where(GameCollectionItem.collection_id.in_(collection_ids))
                .group_by(GameCollectionItem.collection_id)
            )
            if not admin_access:
                from oneirodex.utils.library_acl import apply_game_access_filters

                item_query = apply_game_access_filters(item_query, user)
            counts = db.session.execute(item_query).all()
            count_map = {identifier: int(count) for identifier, count in counts}
        else:
            count_map = {}
        return {'collections': [
            _collection_payload(
                collection, user, admin_access=admin_access,
                item_count=count_map.get(collection.id, 0),
            )
            for collection in visible
        ]}

    def detail(self, user, collection_uuid: str, *, admin_access: bool):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game, GameCollection, GameCollectionItem

        collection = db.session.execute(
            select(GameCollection).filter_by(uuid=collection_uuid)
        ).scalars().first()
        if collection is None:
            return None, 404
        if not collection.is_public and not (
            collection.owner_user_id == user.id or admin_access
        ):
            return None, 403
        item_query = (
            select(GameCollectionItem)
            .join(Game, Game.uuid == GameCollectionItem.game_uuid)
            .where(GameCollectionItem.collection_id == collection.id)
            .order_by(GameCollectionItem.position)
        )
        if not admin_access:
            from oneirodex.utils.library_acl import apply_game_access_filters

            item_query = apply_game_access_filters(item_query, user)
        items = db.session.execute(item_query).scalars().all()
        payload = _collection_payload(collection, user, admin_access=admin_access)
        payload['items'] = [item.to_dict() for item in items]
        payload['item_count'] = len(items)
        return payload, 200

    def create(self, user, body):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import GameCollection

        collection = GameCollection(
            name=body.name[:120],
            description=(body.description or '')[:4000] or None,
            owner_user_id=user.id,
            is_public=bool(body.is_public),
            is_system=False,
        )
        db.session.add(collection)
        db.session.commit()
        # Match Flask's expire-on-commit response: the timestamp is reloaded
        # from PostgreSQL's timezone-naive column before it is serialized.
        db.session.refresh(collection)
        return _collection_payload(collection, user, admin_access=False, item_count=0)

    def update(self, user, collection_uuid: str, payload: dict, *, admin_access: bool):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import GameCollection

        collection = db.session.execute(
            select(GameCollection).filter_by(uuid=collection_uuid)
        ).scalars().first()
        refusal = _editable_refusal(collection, user, admin_access)
        if refusal:
            return None, refusal
        if collection.is_system:
            return None, (400, 'bad_request', 'System collections cannot be edited')
        if 'name' in payload:
            name = (payload.get('name') or '').strip()
            if not name:
                return None, (400, 'bad_request', 'A name is required')
            collection.name = name[:120]
        if 'description' in payload:
            raw = payload.get('description')
            collection.description = None if raw is None else (str(raw).strip()[:4000] or None)
        if 'is_public' in payload:
            collection.is_public = bool(payload.get('is_public'))
        db.session.commit()
        payload, status = self.detail(
            user, collection_uuid, admin_access=admin_access
        )
        if status != 200:
            return None, (status, 'not_found', 'Collection not found')
        return payload, None

    def delete(self, user, collection_uuid: str, *, admin_access: bool):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import GameCollection

        collection = db.session.execute(
            select(GameCollection).filter_by(uuid=collection_uuid)
        ).scalars().first()
        refusal = _editable_refusal(collection, user, admin_access)
        if refusal:
            return None, refusal
        if collection.is_system:
            return None, (400, 'bad_request', 'System collections cannot be deleted')
        identifier = collection.uuid
        db.session.delete(collection)
        db.session.commit()
        return {'uuid': identifier}, None

    def add_item(self, user, collection_uuid: str, game_uuid: str, *, admin_access: bool):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game, GameCollectionItem
        from oneirodex.utils.library_acl import user_can_access_game

        collection, refusal = self._editable_collection(collection_uuid, user, admin_access)
        if refusal:
            return None, refusal, 0
        game = db.session.execute(select(Game).filter_by(uuid=game_uuid)).scalars().first()
        if game is None:
            return None, (404, 'not_found', 'Game not found'), 0
        if not user_can_access_game(user, game):
            return None, (403, 'forbidden', 'You do not have access to that game'), 0
        existing = db.session.execute(select(GameCollectionItem).filter_by(
            collection_id=collection.id, game_uuid=game_uuid
        )).scalars().first()
        if existing:
            return existing.to_dict(), None, 200
        item = GameCollectionItem(
            collection_id=collection.id, game_uuid=game_uuid,
            position=len(collection.items),
        )
        db.session.add(item)
        db.session.commit()
        return item.to_dict(), None, 201

    def remove_item(self, user, collection_uuid: str, game_uuid: str, *, admin_access: bool):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import GameCollectionItem

        collection, refusal = self._editable_collection(collection_uuid, user, admin_access)
        if refusal:
            return None, refusal
        item = db.session.execute(select(GameCollectionItem).filter_by(
            collection_id=collection.id, game_uuid=game_uuid
        )).scalars().first()
        if item is None:
            return None, (404, 'not_found', 'That game is not in the collection')
        db.session.delete(item)
        db.session.commit()
        return {'game_uuid': game_uuid}, None

    def reorder(self, user, collection_uuid: str, game_uuids: list, *, admin_access: bool):

        from oneirodex.runtime_native.db_session import native_db as db

        collection, refusal = self._editable_collection(collection_uuid, user, admin_access)
        if refusal:
            return None, refusal
        normalized = [str(value).strip() for value in game_uuids if value is not None]
        # The detail view hides games in libraries the viewer can no longer
        # open, so the client can only send back the ones it was shown.
        # Demanding every item made such a collection impossible to reorder.
        visible = self._visible_item_uuids(collection, user, admin_access)
        if len(normalized) != len(set(normalized)) or set(normalized) != visible:
            return None, (400, 'bad_request', 'game_uuids must list each collection item exactly once')
        by_uuid = {item.game_uuid: item for item in collection.items}
        hidden = [
            item.game_uuid
            for item in sorted(collection.items, key=lambda item: (item.position or 0, item.id))
            if item.game_uuid not in visible
        ]
        for position, game_uuid in enumerate(normalized + hidden):
            by_uuid[game_uuid].position = position
        db.session.commit()
        payload, _status = self.detail(user, collection_uuid, admin_access=admin_access)
        return payload, None

    @staticmethod
    def _visible_item_uuids(collection, user, admin_access) -> set:
        if admin_access:
            return {item.game_uuid for item in collection.items}
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game, GameCollectionItem
        from oneirodex.utils.library_acl import apply_game_access_filters

        query = apply_game_access_filters(
            select(GameCollectionItem.game_uuid)
            .join(Game, Game.uuid == GameCollectionItem.game_uuid)
            .where(GameCollectionItem.collection_id == collection.id),
            user,
        )
        return set(db.session.execute(query).scalars().all())

    def _editable_collection(self, collection_uuid, user, admin_access):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import GameCollection

        collection = db.session.execute(
            select(GameCollection).filter_by(uuid=collection_uuid)
        ).scalars().first()
        refusal = _editable_refusal(collection, user, admin_access)
        return (None, refusal) if refusal else (collection, None)


def create_collection_reads_router(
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
    router = APIRouter()
    data = data_access or CollectionReadData()

    @router.api_route('/api/collections', methods=['GET', 'HEAD'])
    def list_collections(request: Request):
        scope = database_scope(flask_app) if database_scope else nullcontext()
        with scope:
            auth = request_auth_context(
                request, flask_app.config,
                find_user=find_user,
                find_token=find_token,
                commit_token_touch=commit_token_touch,
                load_user_id=load_user_id,
                login_manager=login_manager,
            )
            if auth.user is None:
                response = _login_redirect(flask_app, request, login_manager, auth)
            else:
                response = require_bearer_scope(auth, 'read:library')
                if response is None:
                    from starlette.responses import JSONResponse

                    response = JSONResponse(data.list(
                        auth.user,
                        admin_access=_admin_access(auth.user, auth.token),
                    ))
                    if auth.should_set_session_cookie:
                        from .oidc_status import _set_session_cookie

                        _set_session_cookie(response, flask_app, auth)
            _finalize(response, flask_app, request)
            return response

    # Writes check a token's scope first, then CSRF, then that someone is signed in.
    routes = JsonRoutes(
        flask_app, find_user=find_user, find_token=find_token,
        commit_token_touch=commit_token_touch, load_user_id=load_user_id,
        login_manager=login_manager, database_scope=database_scope,
        defaults={
            'signed_out': lambda routes, request, auth, scope=None: _login_redirect(
                flask_app, request, routes.login_manager, auth),
            'checks': ('scope', 'csrf', 'signed_in', 'role'),
            'raw_body': True, 'oversize': 'handler',
            'envelope': False, 'no_store': False, 'errors': 'propagate',
        },
    )
    # The deletes take no body: a limit of nothing leaves one unread.
    no_body = {'max_body': 0}

    def admin_access(ctx):
        return _admin_access(ctx.user, ctx.token)

    def create_collection(ctx):
        body, response = _parse_body(ctx.body, 'create_collection')
        if response is not None:
            return response
        return JSONResponse(data.create(ctx.user, body), status_code=201)

    def update_collection(ctx):
        if ctx.body is BODY_TOO_LARGE:
            from oneirodex.utils.api_contract import api_error_payload

            payload, status = api_error_payload(
                'Request body is too large.', code='payload_too_large',
            )
            return JSONResponse(payload, status_code=status)
        result, refusal = data.update(
            ctx.user, ctx.path_params['collection_uuid'], _json_object(ctx.body),
            admin_access=admin_access(ctx),
        )
        return _error_response(refusal) if refusal else JSONResponse(result)

    def delete_collection(ctx):
        result, refusal = data.delete(
            ctx.user, ctx.path_params['collection_uuid'], admin_access=admin_access(ctx),
        )
        if refusal:
            return _error_response(refusal)
        from oneirodex.utils.api_contract import api_ok_payload

        return JSONResponse(api_ok_payload(result))

    def add_collection_item(ctx):
        body, response = _parse_body(ctx.body, 'add_collection_item')
        if response is not None:
            return response
        item, refusal, status = data.add_item(
            ctx.user, ctx.path_params['collection_uuid'], body.game_uuid,
            admin_access=admin_access(ctx),
        )
        return _error_response(refusal) if refusal else JSONResponse(item, status_code=status)

    def remove_collection_item(ctx):
        result, refusal = data.remove_item(
            ctx.user, ctx.path_params['collection_uuid'], ctx.path_params['game_uuid'],
            admin_access=admin_access(ctx),
        )
        if refusal:
            return _error_response(refusal)
        from oneirodex.utils.api_contract import api_ok_payload

        return JSONResponse(api_ok_payload(result))

    def reorder_collection_items(ctx):
        body, response = _parse_body(ctx.body, 'reorder_collection_items')
        if response is not None:
            return response
        result, refusal = data.reorder(
            ctx.user, ctx.path_params['collection_uuid'], body.game_uuids,
            admin_access=admin_access(ctx),
        )
        return _error_response(refusal) if refusal else JSONResponse(result)

    def collection_detail(ctx):
        from oneirodex.utils.api_contract import api_error_payload

        payload, status = data.detail(
            ctx.user, ctx.path_params['collection_uuid'], admin_access=admin_access(ctx),
        )
        if status != 200:
            message = 'Collection not found' if status == 404 else 'That collection is private'
            code = 'not_found' if status == 404 else 'forbidden'
            payload, status = api_error_payload(message, code=code, status=status)
        return JSONResponse(payload, status_code=status)

    routes.add('/api/collections', ['POST'], create_collection)
    routes.add('/api/collections/{collection_uuid}', ['PATCH'], update_collection)
    routes.add('/api/collections/{collection_uuid}', ['DELETE'], delete_collection, **no_body)
    routes.add('/api/collections/{collection_uuid}/items', ['POST'], add_collection_item)
    routes.add('/api/collections/{collection_uuid}/items/{game_uuid}', ['DELETE'],
               remove_collection_item, **no_body)
    routes.add('/api/collections/{collection_uuid}/items/order', ['PUT'],
               reorder_collection_items, max_body=COLLECTION_REORDER_BODY_MAX_BYTES)
    routes.add('/api/collections/{collection_uuid}', ['GET'], collection_detail,
               missing_scope=refuse_missing_scope_detail)
    router.include_router(routes.router)
    return router


def mount_collection_reads_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_collection_reads_router(flask_app, **kwargs))
    return app


def _collection_payload(
    collection, user, *, admin_access: bool,
    include_items=False, item_count=None,
):
    payload = collection.to_dict(include_items=include_items)
    payload['can_edit'] = (
        collection.owner_user_id == user.id or admin_access
    )
    if item_count is not None:
        payload['item_count'] = int(item_count)
    elif include_items:
        payload['item_count'] = len(payload.get('items') or [])
    return payload


def _admin_access(user, token) -> bool:
    from oneirodex.utils.role_catalog import normalize_role

    return (
        bool(getattr(user, 'is_authenticated', True))
        and normalize_role(getattr(user, 'role', None)) == 'admin'
        and (token is None or token.has_scope('admin'))
    )


def _finalize(response, flask_app, request):
    from oneirodex.utils.security_headers import security_header_values

    for key, value in security_header_values(flask_app.config).items():
        response.headers.setdefault(key, value)
    if request.method == 'HEAD':
        response.body = b''


def _editable_refusal(collection, user, admin_access):
    if collection is None:
        return (404, 'not_found', 'Collection not found')
    if collection.owner_user_id != user.id and not admin_access:
        return (403, 'forbidden', 'That collection belongs to someone else')
    return None


def _parse_body(raw_body, operation):
    import json

    from pydantic import ValidationError

    from oneirodex.schemas.collections import (
        AddCollectionItemBody, CreateCollectionBody, ReorderCollectionItemsBody,
    )
    from oneirodex.utils.api_contract import api_error_payload
    from oneirodex.utils.validation import format_validation_errors

    models = {
        'create_collection': CreateCollectionBody,
        'add_collection_item': AddCollectionItemBody,
        'reorder_collection_items': ReorderCollectionItemsBody,
    }
    max_bytes = (
        COLLECTION_REORDER_BODY_MAX_BYTES
        if operation == 'reorder_collection_items' else 64 * 1024
    )
    if raw_body is BODY_TOO_LARGE:
        payload, status = api_error_payload(
            'Request body is too large.', code='payload_too_large',
            limit=max_bytes,
        )
        return None, JSONResponse(payload, status_code=status)
    try:
        raw = json.loads(raw_body or b'{}')
    except (TypeError, ValueError):
        raw = {}
    try:
        body = models[operation].model_validate(raw if isinstance(raw, dict) else {})
    except ValidationError as exc:
        payload, status = api_error_payload(
            'Invalid request.', code='unprocessable',
            detail=format_validation_errors(exc),
        )
        return None, JSONResponse(payload, status_code=status)
    return body, None


def _json_object(raw_body: bytes) -> dict:
    import json

    try:
        payload = json.loads(raw_body or b'{}')
    except (TypeError, ValueError):
        return {}
    return payload if isinstance(payload, dict) else {}


def _error_response(refusal):
    from oneirodex.utils.api_contract import api_error_payload

    status, code, message = refusal
    payload, response_status = api_error_payload(message, code=code, status=status)
    return JSONResponse(payload, status_code=response_status)
