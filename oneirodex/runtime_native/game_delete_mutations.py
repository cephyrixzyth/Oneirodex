"""Native admin route for removing a game from the library."""
from __future__ import annotations

from contextlib import nullcontext
import errno
import json
import logging
import os
import shutil
import stat
from pathlib import Path
from typing import Any, Callable
from uuid import uuid4

from anyio import from_thread
from fastapi import APIRouter, FastAPI, Request
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse

from .acquire_status import _login_redirect
from .bounded_request_body import BODY_TOO_LARGE, read_bounded_body
from .oidc_status import _set_session_cookie
from .request_auth import request_auth_context


class GameDeleteMutationData:
    def scan_running(self) -> bool:
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import ScanJob

        return db.session.execute(
            select(ScanJob.id).where(ScanJob.status == 'Running').limit(1),
        ).first() is not None

    def delete_game(self, game_uuid: str, *, config, disk_deletion=None) -> None:
        from oneirodex.utils.services.game_delete import delete_game

        delete_game(game_uuid, config=config, disk_deletion=disk_deletion)

    def delete_disk_game(self, game_uuid, path, *, app, allowed_bases):
        from oneirodex.runtime_native.db_session import native_db
        from oneirodex.utils.services.game_disk_delete import delete_game_from_disk

        return delete_game_from_disk(
            native_db.session, game_uuid, path, allowed_bases=allowed_bases,
            delete_catalog=lambda uuid, job: self.delete_game(uuid, config=app.config, disk_deletion=job),
        )

    def game(self, game_uuid):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game

        return db.session.execute(
            select(Game).filter_by(uuid=game_uuid),
        ).scalars().first()

    def games_under(self, path):
        """Library games whose files sit at or below ``path``.

        Compared in Python rather than with SQL LIKE so the same case and
        separator folding as the overlap check applies, and so a game recorded
        through a symlinked root is still found. One column pair per game is
        cheap even for large libraries, and this only runs on a delete.
        """
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game

        rows = db.session.execute(
            select(Game.uuid, Game.name, Game.full_disk_path)
            .where(Game.full_disk_path.isnot(None)),
        ).all()
        targets = _path_forms(path)
        found = []
        for row in rows:
            # Text forms only (no stat walk per game): realpath already catches
            # games recorded through a symlink, and this stays fast on large
            # libraries over network shares.
            forms = _path_forms(row.full_disk_path)
            if any(form == target or form.startswith(target + '/') for form in forms for target in targets):
                found.append(row)
        return found

    def allowed_bases(self, app):
        from oneirodex.utils.security import get_allowed_base_directories

        return get_allowed_base_directories(app)

    def safe_path(self, path, allowed_bases):
        from oneirodex.utils.security import is_safe_path_strict

        return is_safe_path_strict(path, allowed_bases)

    def folder_entry(self, path):
        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import UnmatchedFolder

        return db.session.execute(
            select(UnmatchedFolder).filter_by(folder_path=path),
        ).scalars().first()

    def remove_folder_entry(self, entry):
        from oneirodex.runtime_native.db_session import native_db as db

        if entry is not None:
            db.session.delete(entry)
            db.session.commit()

    def restore_folder_entry(self, entry) -> bool:
        """Recreate a deleted unmatched-folder row after staged cleanup fails."""
        if entry is None:
            return True

        from sqlalchemy import select

        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import UnmatchedFolder

        try:
            existing = db.session.execute(
                select(UnmatchedFolder).filter_by(folder_path=entry.folder_path, library_uuid=entry.library_uuid),
            ).scalars().first()
            if existing is not None:
                return True

            values = {
                column.key: getattr(entry, column.key)
                for column in UnmatchedFolder.__table__.columns
            }
            db.session.add(UnmatchedFolder(**values))
            db.session.commit()
            return True
        except Exception:
            db.session.rollback()
            logging.getLogger(__name__).exception(
                'Could not restore unmatched-folder row after staged cleanup failed'
            )
            return False

    def rollback(self):
        from oneirodex.runtime_native.db_session import native_db as db

        db.session.rollback()

    def remove_path(self, path):
        if os.path.isfile(path):
            os.remove(path)
        else:
            shutil.rmtree(path)

    def ensure_path_removable(self, path):
        """Fail before staging when the current user cannot remove the path."""
        required_directories = {os.path.dirname(path) or os.curdir}
        if os.path.isdir(path) and not os.path.islink(path):
            pending = [path]
            while pending:
                directory = pending.pop()
                try:
                    entries = list(os.scandir(directory))
                except PermissionError:
                    raise
                if entries:
                    # Removing children requires write and search permission
                    # on their containing directory, as shutil.rmtree does.
                    required_directories.add(directory)
                pending.extend(
                    entry.path for entry in entries
                    if entry.is_dir(follow_symlinks=False)
                )

        for directory in required_directories:
            if not os.access(directory, os.W_OK | os.X_OK):
                raise PermissionError(
                    f'Insufficient permissions to remove path within {directory}'
                )

    def stage_path(self, path):
        """Move a path aside so a failed database delete can restore it."""
        staged = f'{path}.delete-{uuid4().hex}'
        os.replace(path, staged)
        return staged

    def restore_staged_path(self, staged, path):
        os.replace(staged, path)

    def discard_staged_path(self, staged):
        try:
            if os.path.isdir(staged) and not os.path.islink(staged):
                shutil.rmtree(staged)
            else:
                os.unlink(staged)
        except OSError:
            # The route restores the staged path and its DB row before it
            # reports a failed deletion to the caller.
            logging.getLogger(__name__).warning(
                'Folder delete committed but staged path cleanup failed'
            )
            return False
        return True

    def path_exists(self, path):
        return os.path.exists(path)

    def game_path_stat(self, path):
        try:
            return os.stat(path)
        except (FileNotFoundError, NotADirectoryError):
            return None

    def delete_image_record_and_file(self, image_id, *, config):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Image

        image = db.session.get(Image, image_id)
        if image is None:
            return None
        root = Path(config['IMAGE_SAVE_PATH']).resolve()
        relative = Path(str(image.url or ''))
        if not str(image.url or '').strip() or relative.is_absolute() or any(
            part in ('..', '') for part in relative.parts
        ):
            raise ValueError('Invalid image path')
        target = (root / relative).resolve()
        try:
            target.relative_to(root)
        except ValueError as exc:
            raise ValueError('Invalid image path') from exc
        staged = None
        if target.exists():
            if target.is_dir():
                # Preserve the existing failure for directories.
                target.unlink()
            staged = target.with_name(f'.{target.name}.delete-{uuid4().hex}')
            os.replace(target, staged)
        try:
            db.session.delete(image)
            db.session.commit()
        except Exception:
            if staged is not None and staged.exists():
                try:
                    os.replace(staged, target)
                except OSError:
                    logging.getLogger(__name__).error(
                        'Could not restore image after a failed database delete'
                    )
            raise
        if staged is not None:
            try:
                staged.unlink()
            except OSError:
                # The record is committed. Leave the unreferenced staged file
                # for operator cleanup rather than report a false DB failure.
                logging.getLogger(__name__).warning(
                    'Image delete committed but staged file cleanup failed'
                )
        return image


def create_game_delete_mutation_router(
    app, *, find_user: Callable[[int], Any | None],
    find_token: Callable[[str], Any | None], commit_token_touch: Callable[[Any], None],
    load_user_id=None, login_manager=None, data_access=None, database_scope=None,
):
    router = APIRouter()
    data = data_access or GameDeleteMutationData()

    @router.post('/delete_game/{game_uuid}')
    async def delete_game(game_uuid: str, request: Request):
        return await _handle(
            request, app=app, data=data, game_uuid=game_uuid,
            find_user=find_user, find_token=find_token,
            commit_token_touch=commit_token_touch, load_user_id=load_user_id,
            login_manager=login_manager, database_scope=database_scope,
        )

    @router.post('/delete_folder')
    async def delete_folder(request: Request):
        return await _handle(
            request, app=app, data=data, game_uuid=None, folder_request=True,
            find_user=find_user, find_token=find_token,
            commit_token_touch=commit_token_touch, load_user_id=load_user_id,
            login_manager=login_manager, database_scope=database_scope,
        )

    @router.post('/delete_full_game')
    async def delete_full_game(request: Request):
        return await _handle(
            request, app=app, data=data, game_uuid=None, full_disk=True,
            find_user=find_user, find_token=find_token,
            commit_token_touch=commit_token_touch, load_user_id=load_user_id,
            login_manager=login_manager, database_scope=database_scope,
        )

    @router.post('/delete_image')
    async def delete_image(request: Request):
        return await _handle(
            request, app=app, data=data, image_request=True,
            find_user=find_user, find_token=find_token,
            commit_token_touch=commit_token_touch, load_user_id=load_user_id,
            login_manager=login_manager, database_scope=database_scope,
        )

    return router


def mount_game_delete_mutation_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_game_delete_mutation_router(flask_app, **kwargs))
    return app


async def _handle(
    request, *, app, data, game_uuid=None, folder_request=False, full_disk=False,
    image_request=False, find_user, find_token,
    commit_token_touch, load_user_id, login_manager, database_scope,
):
    payload = {}
    too_large = False
    if full_disk:
        from .library_admin_mutations import _json_object_or_form

        payload, too_large = await _json_object_or_form(
            request, app.config, preserve_non_object_json=True,
        )
    return await run_in_threadpool(
        _handle_in_scope, request, app=app, data=data, game_uuid=game_uuid,
        folder_request=folder_request, full_disk=full_disk, image_request=image_request,
        payload=payload, too_large=too_large,
        find_user=find_user, find_token=find_token, commit_token_touch=commit_token_touch,
        load_user_id=load_user_id, login_manager=login_manager, database_scope=database_scope,
    )

async def _read_delete_json(request, config):
    content_type = request.headers.get('content-type', '').split(';', 1)[0].strip().lower()
    is_json = content_type == 'application/json' or (
        content_type.startswith('application/') and content_type.endswith('+json')
    )
    if not is_json:
        return {}, False
    limit = min(int(config.get('MAX_CONTENT_LENGTH') or 64 * 1024), 64 * 1024)
    body = await read_bounded_body(request, limit)
    if body is BODY_TOO_LARGE:
        return body, True
    try:
        return json.loads(body), True
    except (ValueError, UnicodeDecodeError):
        return {}, True


def _handle_in_scope(
    request, *, app, data, game_uuid, folder_request, full_disk, image_request,
    payload, too_large, find_user, find_token, commit_token_touch,
    load_user_id, login_manager, database_scope,
):
    scope = database_scope(app) if database_scope else nullcontext()
    with scope:
        auth = request_auth_context(
            request, app.config, find_user=find_user, find_token=find_token,
            commit_token_touch=commit_token_touch, load_user_id=load_user_id,
            login_manager=login_manager,
        )
        from .csrf_compat import csrf_error_response

        csrf = None
        if auth.token is None:
            csrf_token = None
            if full_disk and isinstance(payload, dict) and request.headers.get('X-CSRFToken') is None:
                csrf_token = payload.get('__form__', {}).get(
                    str(app.config.get('WTF_CSRF_FIELD_NAME') or 'csrf_token'),
                )
            csrf = csrf_error_response(
                request, auth.session_data, app.config, token=csrf_token,
            )
        if csrf is not None:
            if (
                full_disk
                and isinstance(payload, dict)
                and '__form__' in payload
            ):
                from .csrf_compat import csrf_html_error_response

                csrf = csrf_html_error_response(csrf)
            response = csrf
        elif auth.user is None:
            response = _login_redirect(app, request, login_manager, auth)
        else:
            from oneirodex.utils.role_catalog import normalize_role

            role = normalize_role(getattr(auth.user, 'role', None) or '')
            if role != 'admin':
                if (
                    full_disk
                    and isinstance(payload, dict)
                    and '__form__' in payload
                ):
                    from .response_compat import flask_redirect_response

                    flashes = list(auth.session_data.get('_flashes') or [])
                    flashes.append(('danger', 'You must be an admin to access this page.'))
                    auth.session_data['_flashes'] = flashes
                    response = flask_redirect_response('/login')
                    _set_session_cookie(response, app, auth)
                else:
                    response = _error('Admin required', 'forbidden', 403)
            elif auth.token is not None and not auth.has_scope('admin'):
                response = _error('This token does not have the admin scope', 'forbidden', 403)
            elif folder_request or image_request:
                payload, is_json = from_thread.run(_read_delete_json, request, app.config)
                if payload is BODY_TOO_LARGE:
                    response = _error('Request body is too large.', 'payload_too_large', 413)
                elif folder_request:
                    response = _delete_folder(app, data, payload, is_json=is_json)
                else:
                    response = _delete_image(request, app, data, payload)
            elif full_disk:
                response = _delete_full_game(
                    app, data, payload, too_large=too_large,
                )
            else:
                response = _delete(app, data, game_uuid)
        if auth.should_set_session_cookie:
            _set_session_cookie(response, app, auth)
        from oneirodex.utils.security_headers import security_header_values

        for key, value in security_header_values(app.config).items():
            response.headers.setdefault(key, value)
        return response


def _delete(app, data, game_uuid):
    from werkzeug.exceptions import NotFound
    from oneirodex.utils.services.game_disk_delete import GameDeletionConflict

    if data.scan_running():
        return _error(
            'A scan is running. Deleting games is available again as soon as it finishes.',
            'forbidden', 403,
        )
    try:
        data.delete_game(game_uuid, config=app.config)
    except NotFound:
        return _error('Game not found.', 'not_found', 404)
    except GameDeletionConflict:
        return _error(
            'A Delete from server for this game is still finishing or waiting for storage recovery. Try again later.',
            'conflict', 409,
        )
    except Exception:
        return _error("Couldn't remove that game. Nothing was changed.", 'internal', 500)
    from oneirodex.utils.api_contract import api_ok_payload

    return JSONResponse(api_ok_payload({'message': 'Game removed from library successfully.'}))


def _error(message, code, status, *, body_status=None):
    from oneirodex.utils.api_contract import api_error_payload

    payload, status = api_error_payload(
        message, code=code, status=status, body_status=body_status,
    )
    return JSONResponse(payload, status_code=status)


def _comparable_path(path):
    # normcase folds case (and, on Windows, separators to backslashes), so
    # turn separators back into '/' for the prefix checks.
    return os.path.normcase(os.path.abspath(str(path))).replace('\\', '/').rstrip('/')


def _path_forms(path):
    """``path`` as written and with symlinks resolved, both comparable."""
    text = str(path)
    forms = {_comparable_path(text)}
    try:
        forms.add(_comparable_path(os.path.realpath(text)))
    except (OSError, ValueError):
        pass
    return {form for form in forms if form}


def _file_identity(path):
    try:
        info = os.stat(path)
    except (OSError, ValueError):
        return None
    return (info.st_dev, info.st_ino)


def _identity_chain(path):
    """(device, inode) of ``path`` and every directory above it."""
    chain = []
    current = os.path.abspath(str(path))
    while True:
        identity = _file_identity(current)
        if identity is not None:
            chain.append(identity)
        parent = os.path.dirname(current)
        if parent == current:
            return chain
        current = parent


def _path_within(inner, outer):
    """True when ``inner`` is ``outer`` or sits below it on disk.

    Text comparison alone misses a second name for the same folder (a
    symlink, or the same share bind-mounted twice), so resolved paths and
    file identities are compared too.
    """
    inner_forms = _path_forms(inner)
    for outer_form in _path_forms(outer):
        for inner_form in inner_forms:
            if inner_form == outer_form or inner_form.startswith(outer_form + '/'):
                return True
    outer_identity = _file_identity(outer)
    return outer_identity is not None and outer_identity in _identity_chain(inner)


def _paths_overlap(first, second):
    return _path_within(first, second) or _path_within(second, first)


def _duplicate_keep_refusal(data, keep_game_uuid, folder_path, entry):
    """Why deleting a duplicate folder would risk the copy being kept, or None.

    A duplicate folder is only ever deleted in favour of a library game. Refuse
    when that game is gone or its files are missing (the folder may then be the
    only copy) and when either path contains the other, because deleting one
    would take the kept copy with it.
    """
    if not isinstance(keep_game_uuid, str) or not keep_game_uuid.strip():
        return 'Pick the library game to keep.'
    if entry is None or getattr(entry, 'status', None) != 'Duplicate':
        return 'This folder is no longer listed as a duplicate. Refresh the list and try again.'
    matched = getattr(entry, 'matched_game_uuid', None)
    if matched and matched != keep_game_uuid.strip():
        return 'This duplicate was matched to a different library game. Refresh the list and try again.'
    game = data.game(keep_game_uuid.strip())
    kept_path = getattr(game, 'full_disk_path', None) if game is not None else None
    if not kept_path:
        return 'The library copy is no longer in the library, so this folder may be the only copy. Nothing was deleted.'
    if _paths_overlap(kept_path, folder_path):
        return 'This folder and the library copy share files on disk. Nothing was deleted.'
    if not data.path_exists(os.path.abspath(kept_path)):
        return "The library copy's files are missing on the server, so this folder may be the only copy. Nothing was deleted."
    return None


def _delete_folder(app, data, body, *, is_json):
    if not is_json:
        return _error(
            'The request Content-Type must be application/json.',
            'bad_request', 415, body_status='error',
        )
    folder_path = body.get('folder_path') if isinstance(body, dict) else None
    # Validate and delete one spelling: the safety check strips whitespace,
    # so the delete must too or it could act on a path that was never checked.
    folder_path = folder_path.strip() if isinstance(folder_path, str) else None
    if not folder_path:
        return _error('Path is required.', 'bad_request', 400, body_status='error')
    if data.scan_running():
        return _error(
            'A scan is running. Deleting is available again as soon as it finishes.',
            'forbidden', 403, body_status='error',
        )
    allowed_bases = data.allowed_bases(app)
    is_safe, _error_message = data.safe_path(folder_path, allowed_bases)
    if not is_safe:
        return _error('Access denied.', 'forbidden', 403, body_status='error')
    full_path = os.path.abspath(folder_path)
    entry = data.folder_entry(folder_path)
    keep_game_uuid = body.get('keep_game_uuid') if isinstance(body, dict) else None
    if keep_game_uuid is not None:
        refusal = _duplicate_keep_refusal(data, keep_game_uuid, full_path, entry)
        if refusal is not None:
            return _error(refusal, 'conflict', 409, body_status='error')
    games_under = getattr(data, 'games_under', None)
    inside = games_under(full_path) if callable(games_under) else []
    if inside:
        names = ', '.join(str(getattr(row, 'name', '') or 'a game') for row in inside[:3])
        more = f' and {len(inside) - 3} more' if len(inside) > 3 else ''
        return _error(
            f'This folder holds library games ({names}{more}). Use Delete from server on '
            'those games instead. Nothing was deleted.',
            'conflict', 409, body_status='error',
        )
    if not data.path_exists(full_path):
        data.remove_folder_entry(entry)
        return _error(
            'The specified path does not exist. Entry removed if it was in the database.',
            'not_found', 404, body_status='error',
        )
    staged_path = None

    def rollback_and_restore():
        rollback = getattr(data, 'rollback', None)
        if callable(rollback):
            rollback()
        if staged_path is not None:
            try:
                data.restore_staged_path(staged_path, full_path)
            except OSError:
                logging.getLogger(__name__).exception(
                    'Could not restore folder after a failed database delete'
                )

    try:
        ensure_path_removable = getattr(data, 'ensure_path_removable', None)
        if callable(ensure_path_removable):
            ensure_path_removable(full_path)
        stage_path = getattr(data, 'stage_path', None)
        if callable(stage_path):
            staged_path = stage_path(full_path)
        else:
            data.remove_path(full_path)
            if data.path_exists(full_path):
                return _error('Could not delete the item. Database entry retained.', 'internal', 500, body_status='error')
        data.remove_folder_entry(entry)
        if staged_path is not None:
            discarded = data.discard_staged_path(staged_path)
            if discarded is False:
                try:
                    data.restore_staged_path(staged_path, full_path)
                    staged_path = None
                    restore_folder_entry = getattr(data, 'restore_folder_entry', None)
                    if entry is not None and (
                        not callable(restore_folder_entry)
                        or restore_folder_entry(entry) is False
                    ):
                        raise RuntimeError('Could not restore unmatched-folder row')
                except Exception:
                    logging.getLogger(__name__).exception(
                        'Could not restore folder after staged cleanup failed'
                    )
                    return _error(
                        'Could not complete the deletion. Administrator recovery may be required.',
                        'internal', 500, body_status='error',
                    )
                # Cleanup stopped part-way: some files may already be gone, so
                # this is not the folder as it was.
                if entry is None:
                    message = (
                        'Could not finish deleting the item. Some files may already be removed; '
                        'what is left of the folder was put back.'
                    )
                else:
                    message = (
                        'Could not finish deleting the item. Some files may already be removed; '
                        'what is left of the folder and its database entry were put back.'
                    )
                return _error(message, 'internal', 500, body_status='error')
        from oneirodex.utils.api_contract import api_ok_payload

        return JSONResponse(api_ok_payload({
            'status': 'success',
            'message': 'Item deleted successfully. Database entry removed.',
        }))
    except PermissionError:
        rollback_and_restore()
        return _error(
            'Failed to delete the item due to insufficient permissions. Database entry retained.',
            'forbidden', 403, body_status='error',
        )
    except Exception:
        rollback_and_restore()
        return _error('Could not delete the item. Database entry retained.', 'internal', 500, body_status='error')


def _delete_full_game(app, data, payload, *, too_large=False):
    from pydantic import ValidationError

    from oneirodex.schemas.admin_game_delete import DeleteFullGameBody
    from oneirodex.utils.validation import format_validation_errors
    from oneirodex.utils.services.game_disk_delete import (
        GameDeletionConflict, GameDeletionLinked, GameDeletionRecoveryPending,
        GameDeletionScanRunning, GameDeletionUnsupported,
    )

    if too_large:
        return _error('Request body is too large.', 'bad_request', 413)
    if isinstance(payload, dict):
        form = payload.get('__form__', {})
        body = dict(form) if form else dict(payload)
        body.pop('__form__', None)
        body.pop(str(app.config.get('WTF_CSRF_FIELD_NAME') or 'csrf_token'), None)
    else:
        # Keep JSON scalars and arrays intact so Pydantic produces the same
        # root-level validation detail as the legacy schema validator.
        body = payload
    try:
        parsed = DeleteFullGameBody.model_validate(body)
    except ValidationError as exc:
        from oneirodex.utils.api_contract import api_error_payload

        response, status = api_error_payload(
            'Invalid request.', code='unprocessable',
            detail=format_validation_errors(exc),
        )
        return JSONResponse(response, status_code=status)

    if data.scan_running():
        return _error(
            'A scan is running. Deleting games is available again as soon as it finishes.',
            'forbidden', 403,
        )
    game = data.game(parsed.game_uuid)
    if game is None:
        return _error('Game not found.', 'not_found', 404)
    full_path = game.full_disk_path
    is_directory = False
    cleanup_pending = False
    try:
        try:
            disk_entry = data.game_path_stat(full_path) if full_path else None
            if disk_entry is not None:
                allowed_bases = data.allowed_bases(app)
                is_safe, _error_message = data.safe_path(full_path, allowed_bases)
                if not is_safe:
                    return _error('Access denied.', 'forbidden', 403)
                is_directory = stat.S_ISDIR(disk_entry.st_mode)
                cleanup_pending = data.delete_disk_game(
                    parsed.game_uuid, full_path, app=app, allowed_bases=allowed_bases,
                )
        except OSError as exc:
            if isinstance(exc, PermissionError) or exc.errno == errno.EROFS:
                message = (
                    'The server cannot write to the games folder. Check that the games mount '
                    'is read/write and the Oneirodex service account has permission to delete files.'
                )
                return _error(message, 'forbidden', 403)
            raise
        if disk_entry is None:
            if full_path:
                return _error(
                    "The game's files aren't on the server right now, so nothing was deleted. "
                    'If the games share is mounted, use Remove from library in this menu instead.',
                    'unavailable', 503,
                )
            data.delete_game(parsed.game_uuid, config=app.config)
    except GameDeletionLinked:
        data.rollback()
        return _error(
            'This game is a link (symlink or junction) to files elsewhere. Oneirodex does not delete '
            'through links. Use Remove from library, then delete the files on the server.',
            'conflict', 409,
        )
    except GameDeletionConflict:
        data.rollback()
        return _error('The game or its storage changed. Reload the game and try again.', 'conflict', 409)
    except GameDeletionScanRunning:
        return _error(
            'A scan is running. Deleting games is available again as soon as it finishes.',
            'forbidden', 403,
        )
    except GameDeletionUnsupported:
        data.rollback()
        return _error(
            'The games mount forces file ownership or permissions, so Oneirodex cannot delete safely '
            'there. Nothing was deleted. Use Remove from library, then delete the files on the server.',
            'unavailable', 503,
        )
    except GameDeletionRecoveryPending:
        return _error(
            'Game deletion is waiting for storage recovery. Oneirodex retries every minute and gives '
            'up after a day, leaving the files in place.',
            'unavailable', 503,
        )
    except Exception:
        rollback = getattr(data, 'rollback', None)
        if callable(rollback):
            rollback()
        return _error('Error deleting game from disk.', 'internal', 500)

    if cleanup_pending:
        message = 'Game removed from the library. Server files are pending cleanup.'
    elif disk_entry is None:
        message = 'Game was not present on disk; removed from the library.'
    elif is_directory:
        message = 'Game and its folder have been deleted successfully.'
    else:
        message = 'Game file has been deleted successfully.'
    from oneirodex.utils.api_contract import api_ok_payload

    result = {'message': message}
    if cleanup_pending:
        result['cleanup_pending'] = True
    return JSONResponse(api_ok_payload(result))


def _delete_image(request, app, data, body):
    from pydantic import ValidationError

    from oneirodex.schemas.admin_game_images import DeleteGameImageBody
    from oneirodex.utils.validation import format_validation_errors

    try:
        parsed = DeleteGameImageBody.model_validate({} if body is None else body)
    except ValidationError as exc:
        from oneirodex.utils.api_contract import api_error_payload

        payload, status = api_error_payload(
            'Invalid request.', code='unprocessable',
            detail=format_validation_errors(exc),
        )
        return JSONResponse(payload, status_code=status)
    if data.scan_running():
        return _error(
            'A scan is running. Deleting images is available again as soon as it finishes.',
            'forbidden', 403,
        )
    try:
        image = data.delete_image_record_and_file(
            parsed.image_id, config=app.config,
        )
        if image is None:
            return _error('Image not found', 'not_found', 404)
    except Exception:
        rollback = getattr(data, 'rollback', None)
        if callable(rollback):
            rollback()
        return _error(
            'An unexpected error occurred while deleting the image',
            'internal', 500,
        )
    result = {'message': 'Image deleted successfully'}
    if parsed.is_cover:
        root_path = request.scope.get('root_path', '').rstrip('/')
        result['default_cover'] = f'{root_path}/static/newstyle/default_cover.jpg'
    from oneirodex.utils.api_contract import api_ok_payload

    return JSONResponse(api_ok_payload(result))
