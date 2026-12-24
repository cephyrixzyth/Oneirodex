"""Native FastAPI read APIs for household chat surfaces."""
from __future__ import annotations

from .form_compat import first_form_upload, first_form_value
from contextlib import nullcontext
from typing import Any, Callable

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import JSONResponse, Response

from oneirodex.utils.api_contract import api_ok_payload

from .acquire_status import _login_redirect
from .bounded_request_body import BODY_TOO_LARGE
from .json_routes import JsonRoutes, refuse_missing_scope_detail
from .request_auth import request_auth_context
from .query_compat import first_query_value
from .off_loop import run_blocking
from .route_plumbing import json_error as _error

_CHAT_MESSAGE_JSON_MAX_BYTES = 64 * 1024
_CHAT_MESSAGE_MAX_ATTACHMENT_IDS = 5


def _chat_payload(ctx):
    """The JSON object a chat write sent, or the 413 answer for an oversized body.

    A malformed or non-object body reads as empty. The limit is looked up per
    request so a changed ``_CHAT_MESSAGE_JSON_MAX_BYTES`` applies at once.
    """
    body = ctx.body
    if body is BODY_TOO_LARGE or len(body) > _CHAT_MESSAGE_JSON_MAX_BYTES:
        return None, _error('Request body is too large.', 'payload_too_large', 413)
    import json

    try:
        payload = json.loads(body or b'{}')
    except (TypeError, ValueError):
        payload = {}
    return (payload if isinstance(payload, dict) else {}), None


def _validated_attachment_ids(payload: dict) -> list[int]:
    raw_ids = payload.get('attachment_ids')
    if raw_ids is None:
        return []
    if not isinstance(raw_ids, list):
        raise ValueError('attachment_ids must be a list')
    if len(raw_ids) > _CHAT_MESSAGE_MAX_ATTACHMENT_IDS:
        raise ValueError(f'Max {_CHAT_MESSAGE_MAX_ATTACHMENT_IDS} attachments per message')

    attachment_ids = []
    for value in raw_ids:
        if isinstance(value, bool) or not isinstance(value, (int, str)):
            raise ValueError('Invalid attachment_ids')
        try:
            attachment_id = int(value)
        except (TypeError, ValueError, OverflowError):
            raise ValueError('Invalid attachment_ids') from None
        if attachment_id <= 0:
            raise ValueError('Invalid attachment_ids')
        attachment_ids.append(attachment_id)
    return attachment_ids


async def _bounded_form(request: Request, max_body_bytes: int):
    """Parse one bounded multipart form without buffering unbounded uploads."""
    declared = request.headers.get('content-length')
    try:
        if declared is not None and int(declared) > max_body_bytes:
            return None, True
    except ValueError:
        pass

    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > max_body_bytes:
            return None, True
    # Starlette Request.stream() checks this cached body before its consumed
    # flag, so form parsing reuses the bounded bytes instead of reading receive
    # a second time. Files are then spooled and explicitly closed by callers.
    request._body = bytes(body)
    return await request.form(max_files=1, max_fields=8), False


from oneirodex.runtime_native.chat_directory import ChatDirectory


class ChatReadData(ChatDirectory):
    def messages(self, user, channel_id: int, *, limit: int, before_id, since_id):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatChannel
        from oneirodex.utils.chat import (
            list_messages, mark_channel_read, user_can_access_channel,
        )

        channel = db.session.get(ChatChannel, channel_id)
        if channel is None or not user_can_access_channel(user, channel):
            return None
        messages = list_messages(
            channel_id, limit=limit, before_id=before_id, since_id=since_id,
            viewer_user_id=user.id,
        )
        if messages:
            mark_channel_read(channel_id, user.id, messages[-1]['id'])
        return {'messages': messages, 'channel': channel.to_dict()}

    def channel_visible(self, user, channel_id: int) -> bool:
        """Check channel access before validating query options, without read side effects."""
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatChannel
        from oneirodex.utils.chat import user_can_access_channel

        channel = db.session.get(ChatChannel, channel_id)
        return bool(channel and user_can_access_channel(user, channel))

    def search(self, user, query: str, *, limit: int):
        from oneirodex.utils.chat import search_messages

        return search_messages(user, query, limit=limit)

    def create_channel(self, user, payload: dict):
        from oneirodex.utils.chat import create_household_channel

        channel = create_household_channel(
            user, name=(payload.get('name') or '').strip(),
            slug=(payload.get('slug') or '').strip(),
            is_child_safe=bool(payload.get('is_child_safe', True)),
        )
        result = channel.to_dict()
        result['muted'] = False
        result['unread'] = 0
        return result

    def mute_channel(self, user, channel_id: int, muted: bool):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatChannel
        from oneirodex.utils.chat import set_channel_muted, user_can_access_channel

        channel = db.session.get(ChatChannel, channel_id)
        if channel is None or not user_can_access_channel(user, channel):
            return None
        return set_channel_muted(user, channel, muted)

    def channel_action(self, user, channel_id: int, action: str):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatChannel
        from oneirodex.utils.chat import archive_channel, leave_channel

        channel = db.session.get(ChatChannel, channel_id)
        if channel is None or channel.archived_at is not None:
            return None
        if action == 'archive':
            archive_channel(user, channel)
            return {'channel_id': channel.id, 'archived': True}
        leave_channel(user, channel)
        return {'channel_id': channel.id, 'left': True}

    def open_dm(self, user, payload: dict):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import User
        from oneirodex.utils.chat import open_or_create_dm

        other = None
        if payload.get('user_id') is not None:
            try:
                other = db.session.get(User, int(payload['user_id']))
            except (TypeError, ValueError, OverflowError):
                other = None
        elif payload.get('username'):
            other = db.session.execute(
                select(User).where(User.name == str(payload['username']).strip())
            ).scalars().first()
        if not other or not other.state:
            return None
        return open_or_create_dm(user, other).to_dict()

    def post_message(self, user, channel_id: int, payload: dict):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatChannel
        from oneirodex.utils.chat import post_message, user_can_access_channel
        from oneirodex.utils.chat_attachments import attachments_for_messages

        channel = db.session.get(ChatChannel, channel_id)
        if channel is None or not user_can_access_channel(user, channel):
            return None
        parent_raw = payload.get('parent_message_id')
        parent_id = None
        if parent_raw is not None and str(parent_raw).strip() != '':
            try:
                parent_id = int(parent_raw)
            except (TypeError, ValueError):
                raise ValueError('Invalid parent_message_id') from None
        attachment_ids = _validated_attachment_ids(payload)
        message = post_message(
            channel, user, payload.get('body') or '', parent_message_id=parent_id,
            attachment_ids=attachment_ids,
        )
        attachments = attachments_for_messages([message.id]).get(message.id, [])
        return message.to_dict(
            author_name=user.name, reactions={}, mine=[], attachments=attachments,
        )

    def toggle_reaction(self, user, message_id: int, emoji: str):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatMessage
        from oneirodex.utils.chat import toggle_reaction

        message = db.session.get(ChatMessage, message_id)
        if message is None:
            return None
        return toggle_reaction(message, user, emoji)

    def attachment(self, user, file_name: str):
        from pathlib import Path
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatMessageAttachment
        from oneirodex.utils.chat import user_can_access_channel
        from oneirodex.utils.chat_attachments import attachments_dir

        row = db.session.execute(
            select(ChatMessageAttachment).where(
                ChatMessageAttachment.file_name == file_name
            )
        ).scalars().first()
        if row is None or (
            row.message_id is None and row.uploaded_by_user_id != user.id
        ):
            return None
        from oneirodex.models import ChatChannel

        channel = db.session.get(ChatChannel, row.channel_id)
        if channel is None or not user_can_access_channel(user, channel):
            return None
        root = Path(attachments_dir()).resolve()
        path = (root / row.file_name).resolve()
        if path.parent != root or not path.is_file():
            return None
        return path, row.mime, row.original_name, not row.mime.startswith('image/')

    def space_members(self, user, space_id: int):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatSpace
        from oneirodex.utils.chat_spaces import space_member_rows, user_is_space_member

        space = db.session.get(ChatSpace, space_id)
        if space is None or not user_is_space_member(user, space):
            return None
        return space_member_rows(space)

    def space_invites(self, space_id: int):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatSpace, ChatSpaceInvite

        space = db.session.get(ChatSpace, space_id)
        if space is None:
            return None
        rows = db.session.execute(
            select(ChatSpaceInvite).where(ChatSpaceInvite.space_id == space.id)
        ).scalars().all()
        return [invite.to_dict() for invite in rows]

    def add_space_member(self, space_id: int, user_id: int, role: str | None):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatSpace
        from oneirodex.utils.chat_spaces import add_space_member

        space = db.session.get(ChatSpace, space_id)
        if space is None:
            return None
        member = add_space_member(space, user_id, role=(role or 'member'))
        return {'user_id': member.user_id, 'role': member.role}

    def remove_space_member(self, space_id: int, user_id: int):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatSpace
        from oneirodex.utils.chat_spaces import remove_space_member

        space = db.session.get(ChatSpace, space_id)
        if space is None:
            return None
        return remove_space_member(space, user_id)

    def create_space(self, user, payload: dict):
        from oneirodex.utils.chat_spaces import create_space

        space = create_space(
            name=payload.get('name') or '', created_by_user_id=user.id,
            visibility=payload.get('visibility') or 'household',
            description=payload.get('description'),
            is_child_safe=bool(payload.get('is_child_safe', True)),
            slug=payload.get('slug'),
        )
        return space.to_dict()

    def create_space_channel(self, user, space_id: int, payload: dict):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatSpace
        from oneirodex.utils.chat_spaces import create_channel
        from oneirodex.utils.livekit_rtc import voice_room_name

        space = db.session.get(ChatSpace, space_id)
        if space is None or space.archived_at is not None:
            return None
        channel = create_channel(
            space=space, name=payload.get('name') or '',
            kind=(payload.get('kind') or 'channel').strip().lower(),
            created_by_user_id=user.id,
            is_child_safe=bool(payload.get('is_child_safe', True)),
        )
        result = channel.to_dict()
        if channel.kind == 'voice':
            result['room'] = voice_room_name(channel.id)
        return result

    def voice_room(self, user, space_id: int, channel_id: int):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatChannel, ChatSpace
        from oneirodex.utils.chat_spaces import user_is_space_member
        from oneirodex.utils.livekit_rtc import voice_room_name
        from oneirodex.utils.role_catalog import normalize_role

        space = db.session.get(ChatSpace, space_id)
        if space is None or not user_is_space_member(user, space):
            return None
        channel = db.session.get(ChatChannel, channel_id)
        if (
            channel is None or channel.space_id != space.id
            or channel.kind != 'voice' or channel.archived_at is not None
            or (normalize_role(getattr(user, 'role', None)) == 'child' and not channel.is_child_safe)
        ):
            return None
        row = channel.to_dict()
        row['room'] = voice_room_name(channel.id)
        return {'room': voice_room_name(channel.id), 'channel': row}

    def voice_space_visible(self, user, space_id: int) -> bool:
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatSpace
        from oneirodex.utils.chat_spaces import user_is_space_member

        space = db.session.get(ChatSpace, space_id)
        return bool(space is not None and user_is_space_member(user, space))

    def create_space_invite(self, space_id: int, user_id: int, expires_at, max_uses):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatSpace
        from oneirodex.utils.chat_spaces import create_space_invite

        space = db.session.get(ChatSpace, space_id)
        if space is None:
            return None
        invite = create_space_invite(
            space=space, created_by_user_id=user_id,
            expires_at=expires_at, max_uses=max_uses,
        )
        return invite.to_dict(include_token=True)

    def revoke_space_invite(self, invite_id: int) -> bool:
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatSpaceInvite
        from oneirodex.utils.chat_spaces import revoke_space_invite

        invite = db.session.get(ChatSpaceInvite, invite_id)
        if invite is None:
            return False
        revoke_space_invite(invite)
        return True

    def join_space(self, user, token: str):
        from oneirodex.utils.chat_spaces import redeem_space_invite

        space, error = redeem_space_invite(token, user)
        return (space.to_dict(), None) if not error else (None, error)

    def upload_emoji(self, user, *, slug: str, label: str, file, upload_folder: str | None):
        from oneirodex.utils.custom_emoji import upload_custom_emoji

        return upload_custom_emoji(
            slug=slug, label=label, file=file, uploader=user,
            upload_folder=upload_folder,
        ).to_dict()

    def delete_emoji(self, slug: str, *, upload_folder: str | None):
        from oneirodex.utils.custom_emoji import delete_custom_emoji

        return delete_custom_emoji(slug, upload_folder=upload_folder)

    def upload_attachment(self, user, channel_id: int, *, file, config):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ChatChannel
        from oneirodex.utils.chat import ensure_channel_membership, user_can_access_channel
        from oneirodex.utils.chat_attachments import (
            MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_MESSAGE,
            upload_attachment as persist_attachment,
        )

        channel = db.session.get(ChatChannel, channel_id)
        if channel is None or not user_can_access_channel(user, channel):
            return None
        ensure_channel_membership(channel, user)
        row = persist_attachment(
            channel=channel, user=user, file=file,
            upload_folder=config.get('UPLOAD_FOLDER'),
            storage_max_bytes=config.get('CHAT_ATTACHMENT_STORAGE_MAX_BYTES'),
            storage_max_files=config.get('CHAT_ATTACHMENT_STORAGE_MAX_FILES'),
        )
        return {
            'attachment': row.to_dict(),
            'limits': {
                'max_bytes': MAX_ATTACHMENT_BYTES,
                'max_per_message': MAX_ATTACHMENTS_PER_MESSAGE,
                'max_total_bytes': config.get('CHAT_ATTACHMENT_STORAGE_MAX_BYTES'),
                'max_total_files': config.get('CHAT_ATTACHMENT_STORAGE_MAX_FILES'),
            },
        }


def _admin_auth_error(flask_app, request, login_manager, auth):
    from oneirodex.utils.role_catalog import normalize_role

    if normalize_role(getattr(auth.user, 'role', None)) != 'admin':
        from .oidc_status import _login_redirect as admin_login_redirect

        return admin_login_redirect(
            flask_app, request, login_manager, auth,
            message='You must be an admin to access this page.',
            category='danger', include_next=False,
        )
    if auth.token is not None and not auth.has_scope('admin'):
        from oneirodex.utils.api_contract import api_error_payload

        body, status = api_error_payload(
            'This token does not have the admin scope', code='forbidden',
        )
        return JSONResponse(body, status_code=status)
    return None


def create_chat_reads_router(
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
    data = data_access or ChatReadData()
    routes = JsonRoutes(
        flask_app, find_user=find_user, find_token=find_token,
        commit_token_touch=commit_token_touch, load_user_id=load_user_id,
        login_manager=login_manager, database_scope=database_scope,
        defaults={
            'csrf': 'always', 'read_scope': 'read:social', 'write_scope': 'write:social',
            'signed_out': lambda routes, request, auth, scope=None: _login_redirect(
                flask_app, request, login_manager, auth),
            'missing_scope': refuse_missing_scope_detail,
            # Each handler answers for its own body, after its own checks.
            'raw_body': True, 'oversize': 'handler', 'max_body': _CHAT_MESSAGE_JSON_MAX_BYTES,
            'envelope': False, 'no_store': False, 'errors': 'propagate',
        },
    )
    router = routes.router

    def admin_only(handler):
        def guarded(ctx):
            denied = _admin_auth_error(flask_app, ctx.request, login_manager, ctx.auth)
            return denied if denied is not None else handler(ctx)
        return guarded

    def chat_channels(ctx):
        try:
            channels = data.channels(ctx.user)
            return JSONResponse({'channels': channels, 'rooms': channels})
        except Exception:  # noqa: BLE001 — keep the legacy read failure private
            return _error('Could not load chat channels', 'internal')

    def chat_channels_create(ctx):
        payload, refused = _chat_payload(ctx)
        if refused is not None:
            return refused
        try:
            created = data.create_channel(ctx.user, payload)
            return JSONResponse(api_ok_payload({
                'channel': created, 'room': created,
            }), status_code=201)
        except PermissionError as exc:
            return _error(str(exc), 'forbidden')
        except ValueError as exc:
            return _error(str(exc), 'bad_request')
        except Exception:  # noqa: BLE001 — keep persistence detail private
            return _error('Could not create chat channel', 'internal')

    def chat_channel_mute(ctx):
        from pydantic import ValidationError
        from oneirodex.schemas.chat import MuteChannelBody
        from oneirodex.utils.validation import format_validation_errors

        channel_id = ctx.path_params['channel_id']
        payload, refused = _chat_payload(ctx)
        if refused is not None:
            return refused
        try:
            body = MuteChannelBody.model_validate(payload)
        except ValidationError as exc:
            return _error(
                'Invalid request.', 'unprocessable', detail=format_validation_errors(exc),
            )
        try:
            muted = data.mute_channel(ctx.user, channel_id, body.muted)
        except PermissionError:
            muted = None
        if muted is None:
            return _error('Not found', 'not_found')
        return JSONResponse(api_ok_payload({'channel_id': channel_id, 'muted': muted}))

    def channel_action(action: str):
        def handler(ctx):
            try:
                payload = data.channel_action(ctx.user, ctx.path_params['channel_id'], action)
            except PermissionError as exc:
                if action == 'leave':
                    return _error('Not found', 'not_found')
                return _error(str(exc), 'forbidden')
            except ValueError as exc:
                return _error(str(exc), 'bad_request')
            except Exception:  # noqa: BLE001 — keep persistence detail private
                return _error('Could not update chat channel', 'internal')
            if payload is None:
                return _error('Not found', 'not_found')
            return JSONResponse(api_ok_payload(payload))
        return handler

    def chat_open_dm(ctx):
        payload, refused = _chat_payload(ctx)
        if refused is not None:
            return refused
        try:
            channel = data.open_dm(ctx.user, payload)
            if channel is None:
                return _error('User not found', 'not_found')
            return JSONResponse(api_ok_payload({'channel': channel}))
        except ValueError as exc:
            return _error(str(exc), 'bad_request')
        except Exception:  # noqa: BLE001 — keep persistence detail private
            return _error('Could not open chat conversation', 'internal')

    def chat_emoji_delete(ctx):
        try:
            if not data.delete_emoji(
                ctx.path_params['slug'], upload_folder=flask_app.config.get('UPLOAD_FOLDER'),
            ):
                return _error('Not found', 'not_found')
            return JSONResponse(api_ok_payload())
        except ValueError as exc:
            return _error(str(exc), 'bad_request')
        except Exception:  # noqa: BLE001 — keep storage detail private
            return _error('Could not delete chat emoji', 'internal')

    def chat_message_post(ctx):
        from oneirodex.runtime_native.db_session import native_db as db

        channel_id = ctx.path_params['channel_id']
        try:
            channel_visible = data.channel_visible(ctx.user, channel_id)
        except Exception:  # noqa: BLE001 — keep persistence detail private
            db.session.rollback()
            return _error('Could not post chat message', 'internal')
        if not channel_visible:
            return _error('Not found', 'not_found')
        payload, refused = _chat_payload(ctx)
        if refused is not None:
            return refused
        try:
            attachment_ids = _validated_attachment_ids(payload)
            if 'attachment_ids' in payload:
                payload['attachment_ids'] = attachment_ids
            message = data.post_message(ctx.user, channel_id, payload)
            if message is None:
                return _error('Not found', 'not_found')
            return JSONResponse(api_ok_payload({'message': message}), status_code=201)
        except (ValueError, PermissionError) as exc:
            db.session.rollback()
            code = 'forbidden' if isinstance(exc, PermissionError) else 'bad_request'
            return _error(str(exc), code)
        except Exception:  # noqa: BLE001 — keep persistence detail private
            db.session.rollback()
            return _error('Could not post chat message', 'internal')

    def chat_message_reaction(ctx):
        payload, refused = _chat_payload(ctx)
        if refused is not None:
            return refused
        try:
            result = data.toggle_reaction(
                ctx.user, ctx.path_params['message_id'], payload.get('emoji') or '',
            )
            if result is None:
                return _error('Not found', 'not_found')
            return JSONResponse(api_ok_payload(result))
        except PermissionError as exc:
            return _error(str(exc), 'forbidden')
        except ValueError as exc:
            return _error(str(exc), 'bad_request')
        except Exception:  # noqa: BLE001 — keep persistence detail private
            return _error('Could not update message reaction', 'internal')

    def chat_space_create(ctx):
        payload, refused = _chat_payload(ctx)
        if refused is not None:
            return refused
        visibility = payload.get('visibility') or 'household'
        if not isinstance(visibility, str) or visibility.strip().lower() not in {
            'household', 'invite',
        }:
            return _error('visibility must be household or invite', 'bad_request')
        payload['visibility'] = visibility.strip().lower()
        try:
            space = data.create_space(ctx.user, payload)
            return JSONResponse(api_ok_payload({'space': space}), status_code=201)
        except ValueError as exc:
            return _error(str(exc), 'bad_request')
        except Exception:  # noqa: BLE001 — keep persistence detail private
            return _error('Could not create chat space', 'internal')

    def chat_space_channel_create(ctx):
        payload, refused = _chat_payload(ctx)
        if refused is not None:
            return refused
        try:
            channel = data.create_space_channel(ctx.user, ctx.path_params['space_id'], payload)
            if channel is None:
                return _error('Space not found', 'not_found')
            return JSONResponse(api_ok_payload({'channel': channel}), status_code=201)
        except ValueError as exc:
            return _error(str(exc), 'bad_request')
        except Exception:  # noqa: BLE001 — keep persistence detail private
            return _error('Could not create space channel', 'internal')

    def chat_space_members(ctx):
        try:
            members = data.space_members(ctx.user, ctx.path_params['space_id'])
            if members is None:
                return _error('Space not found', 'not_found')
            return JSONResponse(api_ok_payload({'members': members}))
        except Exception:  # noqa: BLE001 — keep the legacy read failure private
            return _error('Could not load space members', 'internal')

    def chat_space_member_add(ctx):
        from pydantic import ValidationError
        from oneirodex.schemas.chat_spaces import AddSpaceMemberBody
        from oneirodex.utils.validation import format_validation_errors

        payload, refused = _chat_payload(ctx)
        if refused is not None:
            return refused
        try:
            body = AddSpaceMemberBody.model_validate(payload)
        except ValidationError as exc:
            return _error(
                'Invalid request.', 'unprocessable', detail=format_validation_errors(exc),
            )
        member = data.add_space_member(ctx.path_params['space_id'], body.user_id, body.role)
        if member is None:
            return _error('Space not found', 'not_found')
        return JSONResponse(api_ok_payload(member))

    def chat_space_member_remove(ctx):
        try:
            removed = data.remove_space_member(
                ctx.path_params['space_id'], ctx.path_params['user_id'],
            )
            if removed is None:
                return _error('Space not found', 'not_found')
            return JSONResponse(api_ok_payload({'removed': removed}))
        except Exception:  # noqa: BLE001 — keep persistence detail private
            return _error('Could not remove space member', 'internal')

    def chat_space_invites(ctx):
        try:
            invites = data.space_invites(ctx.path_params['space_id'])
            if invites is None:
                return _error('Space not found', 'not_found')
            return JSONResponse(api_ok_payload({'invites': invites}))
        except Exception:  # noqa: BLE001 — keep the legacy read failure private
            return _error('Could not load space invites', 'internal')

    def chat_space_invite_create(ctx):
        from datetime import datetime, timedelta, timezone

        payload, refused = _chat_payload(ctx)
        if refused is not None:
            return refused
        expires_at = None
        raw_expiry = payload.get('expires_at')
        if raw_expiry:
            try:
                expires_at = datetime.fromisoformat(str(raw_expiry).replace('Z', '+00:00'))
            except ValueError:
                return _error('expires_at must be an ISO timestamp', 'bad_request')
        elif payload.get('expires_in_hours'):
            try:
                hours = float(payload['expires_in_hours'])
            except (TypeError, ValueError):
                return _error('expires_in_hours must be a number', 'bad_request')
            expires_at = datetime.now(timezone.utc).replace(microsecond=0) + timedelta(hours=hours)
        try:
            invite = data.create_space_invite(
                ctx.path_params['space_id'], ctx.user.id, expires_at, payload.get('max_uses'),
            )
            if invite is None:
                return _error('Space not found', 'not_found')
            return JSONResponse(api_ok_payload({'invite': invite}), status_code=201)
        except ValueError as exc:
            return _error(str(exc), 'bad_request')
        except Exception:  # noqa: BLE001 — keep persistence detail private
            return _error('Could not create space invite', 'internal')

    def chat_space_invite_revoke(ctx):
        if not data.revoke_space_invite(ctx.path_params['invite_id']):
            return _error('Invite not found', 'not_found')
        return JSONResponse(api_ok_payload())

    def chat_space_join(ctx):
        payload, refused = _chat_payload(ctx)
        if refused is not None:
            return refused
        try:
            space, error = data.join_space(ctx.user, payload.get('token') or '')
            if error:
                return _error(error, 'bad_request')
            return JSONResponse(api_ok_payload({'space': space}))
        except Exception:  # noqa: BLE001 — keep persistence detail private
            return _error('Could not join chat space', 'internal')

    def chat_spaces(ctx):
        try:
            return JSONResponse(api_ok_payload({'spaces': data.spaces(ctx.user)}))
        except Exception:  # noqa: BLE001 — keep the legacy read failure private
            return _error('Could not load chat spaces', 'internal')

    def chat_messages(ctx):
        channel_id = ctx.path_params['channel_id']
        query_params = ctx.request.query_params
        if not data.channel_visible(ctx.user, channel_id):
            return _error('Not found', 'not_found')
        try:
            from oneirodex.utils.chat import parse_chat_limit

            limit = parse_chat_limit(
                first_query_value(query_params, 'limit'), default=50, maximum=100,
            )
        except ValueError as exc:
            return _error(str(exc), 'bad_request')
        before = first_query_value(query_params, 'before')
        since = first_query_value(query_params, 'since')
        before_id = int(before) if before and str(before).isdigit() else None
        since_id = int(since) if since and str(since).isdigit() else None
        try:
            payload = data.messages(
                ctx.user, channel_id, limit=limit, before_id=before_id, since_id=since_id,
            )
            if payload is None:
                return _error('Not found', 'not_found')
            return JSONResponse(payload)
        except Exception:  # noqa: BLE001 — keep the legacy read failure private
            return _error('Could not load chat messages', 'internal')

    def chat_search(ctx):
        query = (first_query_value(ctx.request.query_params, 'q') or '').strip()
        try:
            from oneirodex.utils.chat import parse_chat_limit

            limit = parse_chat_limit(
                first_query_value(ctx.request.query_params, 'limit'), default=20, maximum=50,
            )
            return JSONResponse({
                'results': data.search(ctx.user, query, limit=limit), 'q': query,
            })
        except ValueError as exc:
            return _error(str(exc), 'bad_request')
        except Exception:  # noqa: BLE001 — keep the legacy read failure private
            return _error('Could not search chat messages', 'internal')

    routes.add('/api/chat/channels', ['GET'], chat_channels)
    routes.add('/api/chat/channels', ['POST'], chat_channels_create)
    routes.add('/api/chat/channels/{channel_id:int}/mute', ['POST'], chat_channel_mute)
    routes.add('/api/chat/channels/{channel_id:int}/archive', ['POST'], channel_action('archive'))
    routes.add('/api/chat/channels/{channel_id:int}/leave', ['POST'], channel_action('leave'))
    routes.add('/api/chat/dm', ['POST'], chat_open_dm)
    routes.add('/api/chat/emoji/{slug}', ['DELETE'], admin_only(chat_emoji_delete))
    routes.add('/api/chat/channels/{channel_id:int}/messages', ['POST'], chat_message_post)
    routes.add('/api/chat/messages/{message_id:int}/reactions', ['POST'], chat_message_reaction)
    routes.add('/api/chat/spaces', ['POST'], admin_only(chat_space_create))
    routes.add(
        '/api/chat/spaces/{space_id:int}/channels', ['POST'],
        admin_only(chat_space_channel_create),
    )
    routes.add('/api/chat/spaces/{space_id:int}/members', ['GET'], chat_space_members)
    routes.add(
        '/api/chat/spaces/{space_id:int}/members', ['POST'], admin_only(chat_space_member_add),
    )
    routes.add(
        '/api/chat/spaces/{space_id:int}/members/{user_id:int}', ['DELETE'],
        admin_only(chat_space_member_remove),
    )
    routes.add(
        '/api/chat/spaces/{space_id:int}/invites', ['GET'], admin_only(chat_space_invites),
    )
    routes.add(
        '/api/chat/spaces/{space_id:int}/invites', ['POST'],
        admin_only(chat_space_invite_create),
    )
    routes.add(
        '/api/chat/spaces/invites/{invite_id:int}/revoke', ['POST'],
        admin_only(chat_space_invite_revoke),
    )
    routes.add('/api/chat/spaces/join', ['POST'], chat_space_join)
    routes.add('/api/chat/spaces', ['GET'], chat_spaces)
    routes.add('/api/chat/channels/{channel_id:int}/messages', ['GET'], chat_messages)
    routes.add('/api/chat/search', ['GET'], chat_search)

    # Uploads, file downloads and the voice room (whose typed path values
    # FastAPI validates) stay written out by hand.
    @router.post('/api/chat/emoji')
    async def chat_emoji_upload(request: Request):
        from .csrf_compat import csrf_error_response

        scope = database_scope(flask_app) if database_scope else nullcontext()
        with scope:
            auth = await run_blocking(request_auth_context,
                request, flask_app.config, find_user=find_user, find_token=find_token,
                commit_token_touch=commit_token_touch, load_user_id=load_user_id,
                login_manager=login_manager,
            )
            response = csrf_error_response(request, auth.session_data, flask_app.config)
            if response is None and auth.user is None:
                response = _login_redirect(flask_app, request, login_manager, auth)
            elif response is None and auth.token is not None and not auth.has_scope('write:social'):
                from oneirodex.utils.api_contract import api_error_payload

                body, status = api_error_payload(
                    'Missing scope: write:social', code='forbidden',
                    detail={'required_scope': 'write:social'},
                )
                response = JSONResponse(body, status_code=status)
            elif response is None:
                response = _admin_auth_error(flask_app, request, login_manager, auth)
            if response is None:
                from io import BytesIO

                from starlette.datastructures import UploadFile as StarletteUploadFile
                from werkzeug.datastructures import FileStorage

                from oneirodex.utils.custom_emoji import MAX_UPLOAD_BYTES

                form, too_large = await _bounded_form(request, MAX_UPLOAD_BYTES + 64 * 1024)
                if too_large:
                    from oneirodex.utils.api_contract import api_error_payload

                    body, status = api_error_payload(
                        'Request body too large', code='payload_too_large',
                    )
                    response = JSONResponse(body, status_code=status)
                else:
                    try:
                        upload = first_form_upload(form, 'file') or first_form_upload(form, 'image')
                        file = None
                        if isinstance(upload, StarletteUploadFile):
                            raw = await upload.read(MAX_UPLOAD_BYTES + 1)
                            file = FileStorage(
                                stream=BytesIO(raw), filename=upload.filename,
                                content_type=upload.content_type,
                            )
                        slug = str(first_form_value(form, 'slug') or '')
                        label = str(first_form_value(form, 'label') or '')
                    finally:
                        await form.close()
                    try:
                        emoji = await run_blocking(data.upload_emoji,
                            auth.user, slug=slug, label=label, file=file,
                            upload_folder=flask_app.config.get('UPLOAD_FOLDER'),
                        )
                        from oneirodex.utils.api_contract import api_ok_payload

                        response = JSONResponse(
                            api_ok_payload({'emoji': emoji}), status_code=201,
                        )
                    except ValueError as exc:
                        from oneirodex.utils.api_contract import api_error_payload

                        body, status = api_error_payload(str(exc), code='bad_request')
                        response = JSONResponse(body, status_code=status)
                    except Exception:  # noqa: BLE001 — keep storage detail private
                        from oneirodex.utils.api_contract import api_error_payload

                        body, status = api_error_payload(
                            'Could not upload chat emoji', code='internal',
                        )
                        response = JSONResponse(body, status_code=status)
            if auth.should_set_session_cookie:
                from .oidc_status import _set_session_cookie

                _set_session_cookie(response, flask_app, auth)
            from oneirodex.utils.security_headers import security_header_values

            for key, value in security_header_values(flask_app.config).items():
                response.headers.setdefault(key, value)
            return response

    @router.options('/api/chat/channels/{channel_id:int}/attachments')
    async def chat_attachment_upload_options(channel_id: int):
        # Flask automatically exposes OPTIONS for the legacy POST endpoint.
        # Chat probes this route to decide whether to show attachment controls.
        return Response(
            status_code=200, headers={'Allow': 'OPTIONS, POST'},
            media_type='text/html',
        )

    @router.post('/api/chat/channels/{channel_id:int}/attachments')
    async def chat_attachment_upload(request: Request, channel_id: int):
        from .csrf_compat import csrf_error_response

        scope = database_scope(flask_app) if database_scope else nullcontext()
        with scope:
            auth = await run_blocking(request_auth_context,
                request, flask_app.config, find_user=find_user, find_token=find_token,
                commit_token_touch=commit_token_touch, load_user_id=load_user_id,
                login_manager=login_manager,
            )
            response = csrf_error_response(request, auth.session_data, flask_app.config)
            if response is None and auth.user is None:
                response = _login_redirect(flask_app, request, login_manager, auth)
            elif response is None and auth.token is not None and not auth.has_scope('write:social'):
                from oneirodex.utils.api_contract import api_error_payload

                body, status = api_error_payload(
                    'Missing scope: write:social', code='forbidden',
                    detail={'required_scope': 'write:social'},
                )
                response = JSONResponse(body, status_code=status)
            if response is None:
                from io import BytesIO

                from starlette.datastructures import UploadFile as StarletteUploadFile
                from werkzeug.datastructures import FileStorage

                from oneirodex.utils.chat_attachments import MAX_ATTACHMENT_BYTES

                form, too_large = await _bounded_form(
                    request, MAX_ATTACHMENT_BYTES + 64 * 1024,
                )
                if too_large:
                    from oneirodex.utils.api_contract import api_error_payload

                    body, status = api_error_payload(
                        'Request body too large', code='payload_too_large',
                    )
                    response = JSONResponse(body, status_code=status)
                else:
                    try:
                        upload = first_form_upload(form, 'file') or first_form_upload(form, 'attachment')
                        file = None
                        if isinstance(upload, StarletteUploadFile):
                            raw = await upload.read(MAX_ATTACHMENT_BYTES + 1)
                            file = FileStorage(
                                stream=BytesIO(raw), filename=upload.filename,
                                content_type=upload.content_type,
                            )
                    finally:
                        await form.close()
                    try:
                        result = await run_blocking(data.upload_attachment,
                            auth.user, channel_id, file=file, config=flask_app.config,
                        )
                        if result is None:
                            from oneirodex.utils.api_contract import api_error_payload

                            body, status = api_error_payload('Not found', code='not_found')
                            response = JSONResponse(body, status_code=status)
                        else:
                            from oneirodex.utils.api_contract import api_ok_payload

                            response = JSONResponse(api_ok_payload(result), status_code=201)
                    except PermissionError as exc:
                        from oneirodex.runtime_native.db_session import native_db as db
                        from oneirodex.utils.api_contract import api_error_payload

                        db.session.rollback()
                        body, status = api_error_payload(str(exc), code='forbidden')
                        response = JSONResponse(body, status_code=status)
                    except ValueError as exc:
                        from oneirodex.runtime_native.db_session import native_db as db
                        from oneirodex.utils.api_contract import api_error_payload

                        db.session.rollback()
                        body, status = api_error_payload(str(exc), code='bad_request')
                        response = JSONResponse(body, status_code=status)
                    except Exception:  # noqa: BLE001 — keep storage detail private
                        from oneirodex.runtime_native.db_session import native_db as db
                        from oneirodex.utils.api_contract import api_error_payload

                        db.session.rollback()
                        body, status = api_error_payload(
                            'Could not upload chat attachment', code='internal',
                        )
                        response = JSONResponse(body, status_code=status)
            if auth.should_set_session_cookie:
                from .oidc_status import _set_session_cookie

                _set_session_cookie(response, flask_app, auth)
            from oneirodex.utils.security_headers import security_header_values

            for key, value in security_header_values(flask_app.config).items():
                response.headers.setdefault(key, value)
            return response

    @router.api_route('/api/chat/attachments/{file_name}', methods=['GET', 'HEAD'])
    def chat_attachment(request: Request, file_name: str):
        from starlette.responses import FileResponse

        scope = database_scope(flask_app) if database_scope else nullcontext()
        with scope:
            auth = request_auth_context(
                request, flask_app.config, find_user=find_user, find_token=find_token,
                commit_token_touch=commit_token_touch, load_user_id=load_user_id,
                login_manager=login_manager,
            )
            if auth.user is None:
                response = _login_redirect(flask_app, request, login_manager, auth)
            elif auth.token is not None and not auth.has_scope('read:social'):
                from oneirodex.utils.api_contract import api_error_payload

                body, status = api_error_payload(
                    'Missing scope: read:social', code='forbidden',
                    detail={'required_scope': 'read:social'},
                )
                response = JSONResponse(body, status_code=status)
            else:
                try:
                    attachment = data.attachment(auth.user, file_name)
                    if attachment is None:
                        from oneirodex.utils.api_contract import api_error_payload

                        body, status = api_error_payload('Not found', code='not_found')
                        response = JSONResponse(body, status_code=status)
                    else:
                        path, mime, original_name, download = attachment
                        response = FileResponse(
                            path, media_type=mime, filename=original_name,
                            content_disposition_type='attachment' if download else 'inline',
                        )
                        # Attachment access is channel-ACL scoped. Prevent a
                        # shared browser profile from reusing one account's
                        # cached bytes after an account switch.
                        response.headers['Cache-Control'] = 'private, no-store'
                except Exception:  # noqa: BLE001 — keep storage detail private
                    from oneirodex.utils.api_contract import api_error_payload

                    body, status = api_error_payload(
                        'Could not load chat attachment', code='internal',
                    )
                    response = JSONResponse(body, status_code=status)
            if auth.should_set_session_cookie:
                from .oidc_status import _set_session_cookie

                _set_session_cookie(response, flask_app, auth)
            from oneirodex.utils.security_headers import security_header_values

            for key, value in security_header_values(flask_app.config).items():
                response.headers.setdefault(key, value)
            return response

    @router.api_route(
        '/api/chat/spaces/{space_id}/voice/{channel_id}/room', methods=['GET', 'HEAD'],
    )
    def chat_space_voice_room(request: Request, space_id: int, channel_id: int):
        scope = database_scope(flask_app) if database_scope else nullcontext()
        with scope:
            auth = request_auth_context(
                request, flask_app.config, find_user=find_user, find_token=find_token,
                commit_token_touch=commit_token_touch, load_user_id=load_user_id,
                login_manager=login_manager,
            )
            if auth.user is None:
                response = _login_redirect(flask_app, request, login_manager, auth)
            elif auth.token is not None and not auth.has_scope('read:social'):
                from oneirodex.utils.api_contract import api_error_payload

                body, status = api_error_payload(
                    'Missing scope: read:social', code='forbidden',
                    detail={'required_scope': 'read:social'},
                )
                response = JSONResponse(body, status_code=status)
            else:
                try:
                    if (
                        hasattr(data, 'voice_space_visible')
                        and not data.voice_space_visible(auth.user, space_id)
                    ):
                        from oneirodex.utils.api_contract import api_error_payload

                        body, status = api_error_payload('Space not found', code='not_found')
                        response = JSONResponse(body, status_code=status)
                    else:
                        payload = data.voice_room(auth.user, space_id, channel_id)
                        if payload is None:
                            from oneirodex.utils.api_contract import api_error_payload

                            body, status = api_error_payload(
                                'Voice channel not found', code='not_found',
                            )
                            response = JSONResponse(body, status_code=status)
                        else:
                            from oneirodex.utils.api_contract import api_ok_payload

                            response = JSONResponse(api_ok_payload(payload))
                except Exception:  # noqa: BLE001 — keep the legacy read failure private
                    from oneirodex.utils.api_contract import api_error_payload

                    body, status = api_error_payload(
                        'Could not load voice channel', code='internal',
                    )
                    response = JSONResponse(body, status_code=status)
            if auth.should_set_session_cookie:
                from .oidc_status import _set_session_cookie

                _set_session_cookie(response, flask_app, auth)
            from oneirodex.utils.security_headers import security_header_values

            for key, value in security_header_values(flask_app.config).items():
                response.headers.setdefault(key, value)
            if request.method == 'HEAD':
                response.body = b''
            return response

    return router


def mount_chat_reads_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_chat_reads_router(flask_app, **kwargs))
    return app
