"""Native FastAPI read routes for social status and friend list."""
from __future__ import annotations

from urllib.parse import quote

from fastapi import APIRouter, FastAPI
from starlette.responses import JSONResponse

from .acquire_status import _login_redirect
from .json_routes import JsonRoutes, refuse_missing_scope_detail



def _profile_presence(target, viewer, friends) -> dict:
    """Presence for a profile; Steam "now playing" only for friends and yourself."""
    from oneirodex.utils.presence import presence_for_user

    row = presence_for_user(target.id, viewer=viewer)
    if target.id == viewer.id or target.id in friends:
        try:
            from oneirodex.utils.steam_presence import apply_to_presence

            apply_to_presence([row], viewer=viewer)
        except Exception:  # noqa: BLE001 - Steam never breaks a profile
            pass
    return row

class SocialReadData:
    def profile(self, viewer, user_id: int, flask_app):
        from sqlalchemy import func, select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game, User, UserGameProgress
        from oneirodex.utils.avatar import DEFAULT_AVATAR
        from oneirodex.utils.presence import accepted_friend_ids, presence_for_user
        from oneirodex.utils.private_games import not_private

        target = db.session.get(User, user_id)
        if not target or not target.state:
            return None
        friends = accepted_friend_ids(viewer.id)
        from oneirodex.utils.library_acl import apply_game_access_filters

        visible = select(
            Game.uuid, Game.name, UserGameProgress.total_seconds, UserGameProgress.last_played_at,
            func.sum(UserGameProgress.total_seconds).over().label('visible_seconds'),
        ).join(UserGameProgress, UserGameProgress.game_uuid == Game.uuid).where(
            UserGameProgress.user_id == target.id, Game.library_uuid != '',
        )
        if target.id != viewer.id:
            visible = visible.where(not_private(UserGameProgress.user_id, UserGameProgress.game_uuid))
        rows = db.session.execute(apply_game_access_filters(visible, viewer).order_by(
            UserGameProgress.last_played_at.desc().nullslast(), Game.id,
        ).limit(12)).all()
        recent = [{
            'game_uuid': row.uuid, 'game_name': row.name,
            'total_seconds': int(row.total_seconds or 0),
            'last_played_at': row.last_played_at.isoformat() if row.last_played_at else None,
        } for row in rows]
        total_seconds = int(rows[0].visible_seconds or 0) if rows else 0
        avatar = getattr(target, 'avatarpath', None) or DEFAULT_AVATAR
        return {
            'user': {
                'id': target.id, 'name': target.name,
                'about': getattr(target, 'about', None),
                'avatar_url': (
                    f"{flask_app.static_url_path.rstrip('/')}/{quote(avatar, safe='/')}"
                    if avatar else None
                ),
            },
            'presence': _profile_presence(target, viewer, friends),
            'is_self': target.id == viewer.id,
            'is_friend': target.id in friends,
            'total_seconds': total_seconds,
            'recent_games': recent,
        }

    def profile_compare(self, viewer, user_id: int, other_id: int):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game, User, UserGameProgress
        from oneirodex.utils.presence import accepted_friend_ids

        if viewer.id not in {user_id, other_id}:
            return 'Forbidden', 403
        friends = accepted_friend_ids(viewer.id)
        other = other_id if viewer.id == user_id else user_id
        if other != viewer.id and other not in friends:
            return 'Friends only', 403
        left, right = db.session.get(User, user_id), db.session.get(User, other_id)
        if not left or not right:
            return 'Not found', 404
        from sqlalchemy.orm import aliased
        from oneirodex.utils.library_acl import apply_game_access_filters
        from oneirodex.utils.private_games import not_private

        left_progress, right_progress = aliased(UserGameProgress), aliased(UserGameProgress)
        common = select(
            Game.uuid, Game.name, left_progress.total_seconds.label('left_seconds'),
            right_progress.total_seconds.label('right_seconds'),
        ).select_from(Game).join(
            left_progress, left_progress.game_uuid == Game.uuid,
        ).join(right_progress, right_progress.game_uuid == Game.uuid).where(
            left_progress.user_id == user_id, right_progress.user_id == other_id,
            Game.library_uuid != '',
        )
        # My own private games stay on my side of the table; theirs do not appear at all.
        theirs = right_progress if viewer.id == user_id else left_progress
        common = common.where(not_private(theirs.user_id, theirs.game_uuid))
        rows = db.session.execute(apply_game_access_filters(common, viewer).order_by(
            (left_progress.total_seconds + right_progress.total_seconds).desc(), Game.id,
        ).limit(40))
        shared = [{
            'game_uuid': row.uuid, 'game_name': row.name,
            'left_seconds': int(row.left_seconds or 0), 'right_seconds': int(row.right_seconds or 0),
        } for row in rows]
        return {
            'left': {'id': left.id, 'name': left.name},
            'right': {'id': right.id, 'name': right.name},
            'shared_games': shared,
        }, 200

    def activity(self, user, *, limit: int, friends_only: bool):
        from oneirodex.utils.activity_feed import (
            list_now_playing,
            list_recent_activity,
        )
        from oneirodex.utils.role_catalog import normalize_role

        if normalize_role(getattr(user, 'role', None)) == 'child':
            return {'activity': [], 'now_playing': [], 'restricted': True}
        return {
            'activity': list_recent_activity(
                limit=limit, viewer=user, friends_only=friends_only,
            ),
            'now_playing': list_now_playing(
                viewer=user, friends_only=friends_only,
            ),
            'friends_only': friends_only,
        }

    def status(self, user):
        from sqlalchemy import or_, select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import UserFriendship
        from oneirodex.utils.social_projections import community_settings
        from oneirodex.utils.activity_feed import list_now_playing
        from oneirodex.utils.presence import list_friend_presence

        friendships = db.session.execute(select(UserFriendship).where(
            or_(
                UserFriendship.user_id == user.id,
                UserFriendship.friend_user_id == user.id,
            ),
            UserFriendship.status == 'accepted',
        )).scalars().all()
        pending_in = db.session.execute(select(UserFriendship).where(
            UserFriendship.friend_user_id == user.id,
            UserFriendship.status == 'pending',
        )).scalars().all()
        return {
            **community_settings(),
            'friend_count': len(friendships),
            'pending_incoming': len(pending_in),
            'now_playing': list_now_playing(viewer=user),
            'presence': list_friend_presence(user),
        }

    def friends(self, user):
        from sqlalchemy import or_, select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import User, UserFriendship
        from oneirodex.utils.social_projections import user_public

        rows = db.session.execute(select(UserFriendship).where(or_(
            UserFriendship.user_id == user.id,
            UserFriendship.friend_user_id == user.id,
        ))).scalars().all()
        output = []
        for row in rows:
            other_id = row.friend_user_id if row.user_id == user.id else row.user_id
            other = db.session.get(User, other_id)
            if other is None:
                continue
            direction = 'outgoing' if row.user_id == user.id else 'incoming'
            output.append({
                **row.to_dict(),
                'direction': direction,
                'user': user_public(other, viewer=user),
            })
        accepted = [item for item in output if item.get('status') == 'accepted']
        if accepted:
            try:
                from oneirodex.utils.steam_presence import apply_to_presence

                rows = [{'user_id': item['user']['id'], **item['user']['presence']} for item in accepted]
                apply_to_presence(rows, viewer=user)
                for item, row in zip(accepted, rows):
                    if row.get('via') == 'steam':
                        item['user']['presence'] = {
                            'status': row['status'], 'game_uuid': row.get('game_uuid'),
                            'game_name': row.get('game_name'), 'via': 'steam',
                        }
            except Exception:  # noqa: BLE001 - Steam never breaks the friends list
                pass
        return {'friends': output}


def create_social_reads_router(flask_app, *, data_access=None, **wiring) -> APIRouter:
    data = data_access or SocialReadData()
    routes = JsonRoutes(flask_app, **wiring, defaults={
        'read_scope': 'read:social', 'missing_scope': refuse_missing_scope_detail,
        'no_store': False, 'errors': 'propagate',
        'signed_out': lambda routes, request, auth, scope=None: _login_redirect(
            flask_app, request, routes.login_manager, auth),
    })

    def member_profile(ctx):
        try:
            payload = data.profile(ctx.user, ctx.path_params['user_id'], flask_app)
            return _api_error('Not found', 'not_found') if payload is None else JSONResponse(payload)
        except Exception:  # noqa: BLE001 — keep private DB failures private
            return _api_error('Could not load the member profile', 'internal')

    def member_profile_compare(ctx):
        try:
            payload, status = data.profile_compare(
                ctx.user, ctx.path_params['user_id'], ctx.path_params['other_id'])
            if status != 200:
                return _api_error(payload, 'forbidden' if status == 403 else 'not_found')
            return JSONResponse(payload)
        except Exception:  # noqa: BLE001 — keep private DB failures private
            return _api_error('Could not compare member playtime', 'internal')

    def activity(ctx):
        # Werkzeug's MultiDict returns the first value; preserve that when
        # the caller repeats a query parameter under Starlette.
        raw_limit = _first_query_value(ctx.request, 'limit') or '25'
        try:
            limit = min(100, max(1, int(raw_limit)))
        except (TypeError, ValueError, OverflowError):
            limit = 25
        raw_friends_only = (_first_query_value(ctx.request, 'friends_only') or '').lower()
        friends_only = raw_friends_only in ('1', 'true', 'yes')
        from oneirodex.utils.role_catalog import normalize_role

        if normalize_role(getattr(ctx.user, 'role', None)) == 'child':
            return JSONResponse({'activity': [], 'now_playing': [], 'restricted': True})
        return JSONResponse(data.activity(ctx.user, limit=limit, friends_only=friends_only))

    routes.add('/api/social/status', ['GET'], lambda ctx: JSONResponse(data.status(ctx.user)))
    routes.add('/api/social/friends', ['GET'], lambda ctx: JSONResponse(data.friends(ctx.user)))
    routes.add('/api/users/{user_id:int}/profile', ['GET'], member_profile)
    routes.add('/api/users/{user_id:int}/compare/{other_id:int}', ['GET'], member_profile_compare)
    routes.add('/api/activity', ['GET'], activity)
    return routes.router


def mount_social_reads_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_social_reads_router(flask_app, **kwargs))
    return app


def _api_error(message, code):
    from oneirodex.utils.api_contract import api_error_payload

    payload, status = api_error_payload(message, code=code)
    return JSONResponse(payload, status_code=status)


def _first_query_value(request, name: str) -> str | None:
    values = request.query_params.getlist(name)
    return values[0] if values else None
