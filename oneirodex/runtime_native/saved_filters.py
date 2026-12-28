"""Native FastAPI APIs for a member's private saved-filter trees."""
from __future__ import annotations

from fastapi import APIRouter, FastAPI
from pydantic import ValidationError
from starlette.responses import JSONResponse

from .acquire_status import _login_redirect
from .bounded_request_body import BODY_TOO_LARGE
from .json_routes import JsonRoutes, refuse_missing_scope_detail
from .route_plumbing import json_error as _error

_SAVED_FILTER_BODY_MAX_BYTES = 64 * 1024


class _SavedFilterBodyTooLarge(Exception):
    pass


class SavedFilterData:
    def list(self, user):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import SavedFilter

        return db.session.execute(
            select(SavedFilter).filter_by(user_id=user.id).order_by(SavedFilter.name)
        ).scalars().all()

    def get(self, user, filter_id):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import SavedFilter

        return db.session.execute(
            select(SavedFilter).filter_by(id=filter_id, user_id=user.id)
        ).scalars().first()

    def name_exists(self, user, name, *, excluding=None):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import SavedFilter

        query = select(SavedFilter).filter_by(user_id=user.id, name=name)
        if excluding is not None:
            query = query.filter(SavedFilter.id != excluding)
        return db.session.execute(query).scalars().first() is not None

    def create(self, user, *, name, tree, is_collection, pinned=False):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import SavedFilter

        row = SavedFilter(
            user_id=user.id, name=name, tree=tree, is_collection=is_collection, pinned=pinned,
        )
        db.session.add(row)
        db.session.commit()
        # PostgreSQL stores these DateTime columns without a timezone. Flask's
        # legacy session expires ORM instances on commit, so its response
        # serializes the reloaded naive timestamps. The native session keeps
        # committed instances alive; refresh them to preserve that response
        # contract and match a subsequent GET.
        db.session.refresh(row)
        return row

    def save(self, row=None):
        from oneirodex.runtime_native.db_session import native_db as db

        db.session.commit()
        if row is not None:
            db.session.refresh(row)

    def delete(self, row):
        from oneirodex.runtime_native.db_session import native_db as db

        db.session.delete(row)
        db.session.commit()

    def rollback(self):
        from oneirodex.runtime_native.db_session import native_db as db

        db.session.rollback()

    def preview(self, user, tree, limit):
        from sqlalchemy import func, select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game
        from oneirodex.utils.filter_tree import compile_filter_tree
        from oneirodex.utils.library_acl import apply_game_access_filters

        clause = compile_filter_tree(tree, user=user)
        base = apply_game_access_filters(select(Game).filter(clause), user)
        count = db.session.execute(
            select(func.count()).select_from(base.subquery())
        ).scalar_one()
        sample = []
        if limit:
            rows = db.session.execute(base.order_by(Game.name).limit(limit)).scalars().all()
            sample = [{'uuid': game.uuid, 'name': game.name} for game in rows]
        return {'count': int(count), 'sample': sample}


def create_saved_filter_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    data = data_access or SavedFilterData()
    routes = JsonRoutes(flask_app, **wiring, defaults={
        'no_store': False, 'errors': 'propagate',
        'raw_body': True, 'oversize': 'handler', 'max_body': _SAVED_FILTER_BODY_MAX_BYTES,
        'signed_out': lambda routes, request, auth, scope=None: _login_redirect(
            flask_app, request, routes.login_manager, auth),
    })
    # Saved-filter writes check CSRF, then the token scope, then sign-in.
    write = {'checks': ('csrf', 'scope', 'signed_in', 'role')}

    def filter_fields(ctx):
        from oneirodex.utils.filter_tree import describe_fields

        return _success({'fields': describe_fields()})

    def list_saved_filters(ctx):
        return _success({'filters': [row.to_dict() for row in data.list(ctx.user)]})

    def create_saved_filter(ctx):
        from oneirodex.schemas.saved_filters import SavedFilterCreateBody
        from oneirodex.utils.filter_tree import FilterTreeError, parse_filter_tree

        body, response = _validated(ctx, SavedFilterCreateBody)
        if response is not None:
            return response
        try:
            tree = parse_filter_tree(body.tree)
        except FilterTreeError as exc:
            return _bad_tree(exc)
        if data.name_exists(ctx.user, body.name):
            return _error(f'You already have a filter called "{body.name}".', 'conflict')
        try:
            row = data.create(
                ctx.user, name=body.name, tree=tree, is_collection=body.is_collection,
                pinned=body.pinned,
            )
            return _success({'filter': row.to_dict()}, status=201)
        except Exception:  # noqa: BLE001 — retain generic persistence error
            data.rollback()
            flask_app.logger.warning('saved filter create failed')
            return _error("Couldn't save that filter.", 'internal')

    def update_saved_filter(ctx):
        from oneirodex.schemas.saved_filters import SavedFilterUpdateBody
        from oneirodex.utils.filter_tree import FilterTreeError, parse_filter_tree

        filter_id = ctx.path_params['filter_id']
        body, response = _validated(ctx, SavedFilterUpdateBody)
        if response is not None:
            return response
        row = data.get(ctx.user, filter_id)
        if row is None:
            return _error('Filter not found', 'not_found')
        if body.tree is not None:
            try:
                row.tree = parse_filter_tree(body.tree)
            except FilterTreeError as exc:
                return _bad_tree(exc)
        if body.name is not None and body.name != row.name:
            if data.name_exists(ctx.user, body.name, excluding=filter_id):
                return _error(f'You already have a filter called "{body.name}".', 'conflict')
            row.name = body.name
        if body.is_collection is not None:
            row.is_collection = body.is_collection
        if body.pinned is not None:
            row.pinned = body.pinned
        try:
            data.save(row)
            return _success({'filter': row.to_dict()})
        except Exception:  # noqa: BLE001 — retain generic persistence error
            data.rollback()
            flask_app.logger.warning('saved filter update failed for id %s', filter_id)
            return _error("Couldn't save that filter.", 'internal')

    def delete_saved_filter(ctx):
        filter_id = ctx.path_params['filter_id']
        row = data.get(ctx.user, filter_id)
        if row is None:
            return _error('Filter not found', 'not_found')
        try:
            data.delete(row)
            return _success({'deleted': filter_id})
        except Exception:  # noqa: BLE001 — retain generic persistence error
            data.rollback()
            flask_app.logger.warning('saved filter delete failed for id %s', filter_id)
            return _error("Couldn't delete that filter.", 'internal')

    def preview_filter(ctx):
        from oneirodex.schemas.saved_filters import FilterPreviewBody
        from oneirodex.utils.filter_tree import FilterTreeError

        body, response = _validated(ctx, FilterPreviewBody)
        if response is not None:
            return response
        try:
            return _success(data.preview(ctx.user, body.tree, body.limit))
        except FilterTreeError as exc:
            return _bad_tree(exc)

    routes.add('/api/filters/fields', ['GET'], filter_fields, read_scope=None)
    routes.add('/api/filters/saved', ['GET'], list_saved_filters,
               missing_scope=refuse_missing_scope_detail)
    routes.add('/api/filters/saved', ['POST'], create_saved_filter, **write)
    routes.add('/api/filters/saved/{filter_id:int}', ['PUT'], update_saved_filter, **write)
    routes.add('/api/filters/saved/{filter_id:int}', ['DELETE'], delete_saved_filter, **write)
    routes.add('/api/filters/preview', ['POST'], preview_filter, write_scope=None)
    return routes.router


def mount_saved_filter_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_saved_filter_router(flask_app, **kwargs))
    return app


def _validated(ctx, model):
    """The validated body, or the refusal for a body that is too large or invalid."""
    try:
        return model.model_validate(_json_body(ctx)), None
    except _SavedFilterBodyTooLarge:
        return None, _error('Request body is too large.', 'payload_too_large', status=413)
    except ValidationError as exc:
        return None, _validation_error(exc)


def _json_body(ctx):
    try:
        content_type = ctx.request.headers.get('content-type', '').split(';', 1)[0].strip().lower()
        if content_type != 'application/json' and not (
            content_type.startswith('application/') and content_type.endswith('+json')
        ):
            return {}
        raw_body = ctx.body
        if raw_body is BODY_TOO_LARGE or len(raw_body) > _SAVED_FILTER_BODY_MAX_BYTES:
            raise _SavedFilterBodyTooLarge
        import json

        return json.loads(raw_body or b'{}')
    except _SavedFilterBodyTooLarge:
        raise
    except Exception:  # noqa: BLE001 — Flask's silent JSON parsing returns empty body
        return {}


def _validation_error(exc):
    from oneirodex.utils.validation import format_validation_errors

    return _error('Invalid request.', 'unprocessable', detail=format_validation_errors(exc))


def _bad_tree(exc):
    return _error(str(exc), 'bad_request', detail={'path': exc.path})


def _success(payload, *, status=200):
    from oneirodex.utils.api_contract import api_ok_payload

    return JSONResponse(api_ok_payload(payload), status_code=status)
