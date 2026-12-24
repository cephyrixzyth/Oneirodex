"""FastAPI compatibility read for the React admin user roster."""
from __future__ import annotations

from fastapi import APIRouter, FastAPI

from .json_routes import ApiFailure, JsonRoutes, refuse_json, refuse_to_login


class AdminUsersReadData:
    def list(self):
        from sqlalchemy import select
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import User
        from oneirodex.utils.accounts import display_email, is_placeholder_email

        users = db.session.execute(select(User).order_by(User.name.asc())).scalars().all()
        return {'users': [{
            'id': user.id,
            'email': display_email(user.email) or '',
            'has_email': not is_placeholder_email(user.email),
            'name': user.name, 'role': user.role, 'state': bool(user.state),
            'is_email_verified': bool(user.is_email_verified),
            'about': user.about or '', 'avatarpath': user.avatarpath or '',
        } for user in users]}

    def detail(self, user_id):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import User
        from oneirodex.utils.accounts import display_email, is_placeholder_email
        from oneirodex.utils.library_acl import (
            get_user_age_limit, get_user_content_filters, get_user_library_allowlist,
        )

        user = db.session.get(User, user_id)
        if user is None:
            return None
        filters = get_user_content_filters(user.id)
        return {
            'email': display_email(user.email) or '',
            'has_email': not is_placeholder_email(user.email),
            'role': user.role, 'state': user.state, 'about': user.about,
            'is_email_verified': user.is_email_verified,
            'allowed_library_uuids': get_user_library_allowlist(user.id),
            'denied_genres': filters['denied_genres'],
            'denied_themes': filters['denied_themes'],
            **get_user_age_limit(user.id),
        }


def create_admin_users_read_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    data = data_access or AdminUsersReadData()
    routes = JsonRoutes(flask_app, **wiring, defaults={
        'role': 'admin', 'envelope': False, 'errors': 'propagate',
        'below_role': refuse_to_login(
            message='You must be an admin to access this page.', category='danger',
            include_next=False,
        ),
        'missing_scope': refuse_json('This token does not have the admin scope'),
    })

    def user_detail(ctx):
        payload = data.detail(ctx.path_params['user_id'])
        if payload is None:
            raise ApiFailure('User not found', 'not_found')
        return payload

    routes.add('/admin/api/users', ['GET'], lambda ctx: data.list())
    routes.add('/admin/api/user/{user_id:int}', ['GET'], user_detail)
    return routes.router


def mount_admin_users_read_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_admin_users_read_router(flask_app, **kwargs))
    return app
