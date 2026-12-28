"""Native ASGI routes for emulator save files and cheat catalogues.

The route adapter keeps Flask session and bearer-token semantics while isolating
all database and filesystem work behind ``EmulatorMutationData``.
"""
from __future__ import annotations

import json
from .form_compat import first_form_upload, first_form_value
from contextlib import nullcontext
from io import BytesIO
from typing import Any, Callable

from fastapi import APIRouter, FastAPI, Request
from starlette.responses import JSONResponse, Response

from .acquire_status import _login_redirect
from .oidc_status import _set_session_cookie
from .request_auth import request_auth_context
from .query_compat import first_query_value
from .off_loop import run_blocking
from .route_plumbing import status_error as _error

_MULTIPART_OVERHEAD_BYTES = 64 * 1024
_CHEAT_JSON_BODY_BYTES = 1024 * 1024 + _MULTIPART_OVERHEAD_BYTES
_MAX_CHEAT_CODES = 1000
_MAX_CHEAT_CODE_CHARS = 4096
_MAX_CHEAT_DESCRIPTION_CHARS = 1024
_MAX_CHEAT_NAME_CHARS = 160


class EmulatorMutationData:
    """Production adapter; tests replace it with an in-memory fake."""

    def game(self, game_uuid):
        from sqlalchemy import select
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import Game

        return db.session.execute(select(Game).filter_by(uuid=game_uuid)).scalars().first()

    def can_access(self, user, game):
        from oneirodex.utils.library_acl import user_can_access_game

        return user_can_access_game(user, game)

    def cheat_surface(self, game):
        from oneirodex.platform import cheat_surface_for_platform
        from oneirodex.utils.play_url import library_platform_key

        return cheat_surface_for_platform(library_platform_key(game))

    def list_cheats(self, game_uuid):
        from oneirodex.utils.emulator_cheats import list_cheat_files

        return list_cheat_files(game_uuid)

    def read_cheat(self, game_uuid, filename):
        from oneirodex.utils.emulator_cheats import read_cheat_file

        return read_cheat_file(game_uuid, filename)

    def store_cheat(self, game_uuid, filename, payload):
        from werkzeug.datastructures import FileStorage
        from oneirodex.utils.emulator_cheats import store_cheat_file

        return store_cheat_file(game_uuid, FileStorage(stream=BytesIO(payload), filename=filename))

    def create_cheat(self, game_uuid, *, name, codes, dialect=None):
        from oneirodex.utils.emulator_cheats import create_cheat_file

        return create_cheat_file(game_uuid, name=name, codes=codes, dialect=dialect)

    def delete_cheat(self, game_uuid, filename):
        from oneirodex.utils.emulator_cheats import delete_cheat_file

        return delete_cheat_file(game_uuid, filename)

    def save_sync_enabled(self):
        from oneirodex.utils.emulator_saves import save_sync_enabled

        return save_sync_enabled()

    def list_saves(self, user_id, game_uuid):
        from oneirodex.utils.emulator_saves import list_saves

        return list_saves(user_id, game_uuid)

    def is_state_slot(self, row):
        from oneirodex.utils.emulator_saves import is_state_slot

        return is_state_slot(row)

    def store_save(
        self, user_id, game_uuid, slot_name, filename, payload, *, expected_revision=None,
        device_name=None, picture=None, checkpoint=False,
    ):
        from werkzeug.datastructures import FileStorage
        from oneirodex.utils.emulator_saves import store_save

        return store_save(
            user_id=user_id, game_uuid=game_uuid, slot_name=slot_name,
            file_storage=FileStorage(stream=BytesIO(payload), filename=filename),
            expected_revision=expected_revision, device_name=device_name,
            picture=picture, checkpoint=checkpoint,
        )

    def read_save(self, row):
        from oneirodex.utils.emulator_saves import read_save_bytes

        return read_save_bytes(row)

    def delete_save(self, user_id, game_uuid, slot_name, *, expected_revision=None):
        from oneirodex.utils.emulator_saves import delete_save

        return delete_save(user_id, game_uuid, slot_name, expected_revision=expected_revision)

    def pc_cheats(self, game_uuid):
        from sqlalchemy import select
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import PcCheat

        return db.session.execute(select(PcCheat).filter_by(game_uuid=game_uuid).order_by(PcCheat.id.asc())).scalars().all()

    def create_pc_cheat(self, **values):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import PcCheat

        row = PcCheat(**values)
        db.session.add(row)
        db.session.commit()
        return row

    def delete_pc_cheat(self, game_uuid, cheat_id):
        from oneirodex.runtime_native.db_session import native_db as db
        from oneirodex.models import PcCheat

        row = db.session.get(PcCheat, cheat_id)
        if row is None or row.game_uuid != game_uuid:
            return False
        db.session.delete(row)
        db.session.commit()
        return True

    def bios_overview(self, flask_app):
        from oneirodex.utils.emulator_bios import bios_status_for_cores, bios_status_for_platforms, list_bios_files
        from oneirodex.utils.bios_install import volume_missing_markdown

        return {
            'files': list_bios_files(), 'cores': bios_status_for_cores(),
            'platforms': bios_status_for_platforms(),
            'import_source': flask_app.config.get('BIOS_IMPORT_SOURCE') or '',
            'missing_markdown': volume_missing_markdown(),
        }

    def firmware_source_isdir(self, source):
        import os

        return os.path.isdir(source)

    def firmware_source_allowed(self, source, flask_app):
        from oneirodex.utils.bios_install import firmware_import_allowed_bases
        from oneirodex.utils.security import is_safe_path

        return is_safe_path(source, firmware_import_allowed_bases(flask_app), logger=flask_app.logger)[0]

    def scan_firmware(self, source):
        from oneirodex.utils.bios_install import plan_firmware_import

        return plan_firmware_import(source)

    def install_firmware(self, source, *, selections, skipped, overwrite):
        from oneirodex.utils.bios_install import apply_firmware_import

        return apply_firmware_import(source, selections=selections, skipped=skipped, overwrite=overwrite)

    def upload_bios(self, filename, payload):
        from werkzeug.datastructures import FileStorage
        from oneirodex.utils.emulator_bios import store_bios_file

        return store_bios_file(FileStorage(stream=BytesIO(payload), filename=filename))


def create_emulator_mutations_router(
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
    data = data_access or EmulatorMutationData()

    async def run(request: Request, game_uuid: str, operation: str, filename: str | None = None):
        scope = database_scope(flask_app) if database_scope else nullcontext()
        with scope:
            auth = await run_blocking(request_auth_context,
                request, flask_app.config, find_user=find_user, find_token=find_token,
                commit_token_touch=commit_token_touch, load_user_id=load_user_id,
                login_manager=login_manager,
            )
            if request.method in {'POST', 'DELETE'}:
                from .csrf_compat import csrf_error_response

                response = csrf_error_response(request, auth.session_data, flask_app.config)
            else:
                response = None
            if response is None and auth.user is None:
                response = _login_redirect(flask_app, request, login_manager, auth)
            elif response is None:
                pc_mutation = operation == 'pc_cheat' or (operation == 'pc_cheats' and request.method == 'POST')
                if pc_mutation:
                    from oneirodex.utils.role_catalog import role_at_least

                    scope_ok = role_at_least(getattr(auth.user, 'role', None), 'librarian') and (
                        auth.token is None or auth.has_scope('admin')
                    )
                else:
                    if operation.startswith('save') and request.method in {'POST', 'DELETE'}:
                        from oneirodex.utils.role_catalog import normalize_role

                        role = normalize_role(getattr(auth.user, 'role', None))
                        scope_ok = auth.has_scope('write:saves') or (
                            role != 'child' and auth.has_scope('write:library')
                        )
                    else:
                        needed = 'write:library' if request.method in {'POST', 'DELETE'} else 'read:library'
                        scope_ok = auth.has_scope(needed)
                if not scope_ok:
                    message = (
                        'This token does not have the required library scope'
                        if auth.token is not None else 'Librarian or admin required'
                    )
                    response = _error(403, 'forbidden', message)
                else:
                    try:
                        response = await _dispatch(data, auth, request, game_uuid, operation, filename, flask_app)
                    except Exception:
                        flask_app.logger.exception('Emulator API request failed')
                        response = _error(500, 'internal', 'Something went wrong on our end. The error has been logged.')
            if auth.should_set_session_cookie:
                _set_session_cookie(response, flask_app, auth)
            return _finish(response, flask_app, request)

    async def run_bios(request: Request, operation: str):
        scope = database_scope(flask_app) if database_scope else nullcontext()
        with scope:
            auth = await run_blocking(request_auth_context,
                request, flask_app.config, find_user=find_user, find_token=find_token,
                commit_token_touch=commit_token_touch, load_user_id=load_user_id,
                login_manager=login_manager,
            )
            if request.method == 'POST':
                from .csrf_compat import csrf_error_response

                response = csrf_error_response(request, auth.session_data, flask_app.config)
            else:
                response = None
            if response is None and auth.user is None:
                response = _login_redirect(flask_app, request, login_manager, auth)
            if response is None:
                from oneirodex.utils.role_catalog import normalize_role

                is_admin = normalize_role(getattr(auth.user, 'role', None)) == 'admin'
                if not is_admin:
                    from .oidc_status import _login_redirect as admin_redirect

                    response = admin_redirect(
                        flask_app, request, login_manager, auth,
                        message='You must be an admin to access this page.',
                        category='danger', include_next=False,
                    )
                elif auth.token is not None and not auth.has_scope('admin'):
                    response = _error(403, 'forbidden', 'This token does not have the admin scope')
                else:
                    try:
                        if operation == 'overview' and request.method in {'GET', 'HEAD'}:
                            response = JSONResponse(await run_blocking(data.bios_overview, flask_app))
                        elif operation == 'scan':
                            source, error = await _firmware_source(data, flask_app, request)
                            if error:
                                response = error
                            else:
                                try:
                                    response = _ok(await run_blocking(data.scan_firmware, source))
                                except OSError:
                                    response = _error(500, 'internal', 'Could not read that firmware collection.')
                        elif operation == 'install':
                            source, error = await _firmware_source(data, flask_app, request)
                            if error:
                                response = error
                            else:
                                body = await _json(request) or {}
                                selections = body.get('selections') or {}
                                skipped = body.get('skipped') or []
                                if not isinstance(selections, dict):
                                    response = _error(400, 'bad_request', 'selections must be a map of filename to dump.')
                                elif not isinstance(skipped, list):
                                    response = _error(400, 'bad_request', 'skipped must be a list of filenames.')
                                else:
                                    try:
                                        result = await run_blocking(data.install_firmware,
                                            source,
                                            selections={str(key): str(value) for key, value in selections.items()},
                                            skipped=[str(name) for name in skipped],
                                            overwrite=bool(body.get('overwrite')),
                                        )
                                        response = _ok(result)
                                    except OSError:
                                        response = _error(500, 'internal', 'Could not write to the firmware volume. Check the mount is present and writable.')
                        elif operation == 'overview' and request.method == 'POST':
                            form, response = await _bounded_form(request, flask_app.config)
                            if form is not None:
                                try:
                                    upload = first_form_upload(form, 'file')
                                    if upload is None:
                                        response = _error(400, 'bad_request', 'Choose a firmware file to upload.')
                                    else:
                                        payload = await upload.read()
                                        try:
                                            response = _ok(await run_blocking(data.upload_bios, upload.filename, payload), status=201)
                                        except ValueError as exc:
                                            response = _error(422, 'unprocessable', str(exc))
                                        except OSError:
                                            response = _error(500, 'internal', 'Could not write to the firmware volume. Check the mount is present and writable.')
                                finally:
                                    await form.close()
                        else:
                            response = _error(405, 'bad_request', 'Method not allowed')
                    except Exception:
                        flask_app.logger.exception('Emulator firmware API request failed')
                        response = _error(500, 'internal', 'An error occurred while processing your request')
            if auth.should_set_session_cookie:
                _set_session_cookie(response, flask_app, auth)
            return _finish(response, flask_app, request)

    @router.api_route('/api/games/{game_uuid}/cheats', methods=['GET', 'POST', 'HEAD'])
    async def cheats(game_uuid: str, request: Request):
        return await run(request, game_uuid, 'cheats')

    @router.api_route('/api/games/{game_uuid}/cheats/{filename:path}', methods=['GET', 'DELETE', 'HEAD'])
    async def cheat_file(game_uuid: str, filename: str, request: Request):
        if not filename:
            from .response_compat import flask_route_not_found_response

            return flask_route_not_found_response(flask_app, request)
        return await run(request, game_uuid, 'cheat_file', filename)

    @router.api_route('/api/games/{game_uuid}/saves', methods=['GET', 'POST', 'HEAD'])
    async def saves(game_uuid: str, request: Request):
        return await run(request, game_uuid, 'saves')

    @router.options('/api/games/{game_uuid}/saves', include_in_schema=False)
    async def saves_options(game_uuid: str):
        return Response(
            status_code=200,
            headers={
                'Allow': 'HEAD, GET, OPTIONS, POST',
                'Content-Type': 'text/html; charset=utf-8',
            },
        )

    @router.api_route('/api/games/{game_uuid}/saves/{slot_name}', methods=['GET', 'DELETE', 'HEAD'])
    async def save_file(game_uuid: str, slot_name: str, request: Request):
        return await run(request, game_uuid, 'save_file', slot_name)

    @router.get('/api/games/{game_uuid}/saves/{slot_name}/history')
    async def save_history(game_uuid: str, slot_name: str, request: Request):
        return await run(request, game_uuid, 'save_history', slot_name)

    @router.post('/api/games/{game_uuid}/saves/{slot_name}/history/{generation_id}/restore')
    async def restore_history(game_uuid: str, slot_name: str, generation_id: int, request: Request):
        return await run(request, game_uuid, 'save_restore', slot_name)

    @router.options('/api/games/{game_uuid}/saves/{slot_name}', include_in_schema=False)
    async def save_file_options(game_uuid: str, slot_name: str):
        return Response(
            status_code=200,
            headers={
                'Allow': 'HEAD, GET, OPTIONS, DELETE',
                'Content-Type': 'text/html; charset=utf-8',
            },
        )

    @router.options('/api/games/{game_uuid}/pc_cheats', include_in_schema=False)
    async def pc_cheats_options(game_uuid: str):
        # Flask's automatic OPTIONS response preserves this method order.
        # Starlette's synthesized response sorts the same set differently.
        return Response(
            status_code=200,
            headers={
                'Allow': 'OPTIONS, GET, HEAD, POST',
                'Content-Type': 'text/html; charset=utf-8',
            },
        )

    @router.api_route('/api/games/{game_uuid}/pc_cheats', methods=['GET', 'POST', 'HEAD'])
    async def pc_cheats(game_uuid: str, request: Request):
        return await run(request, game_uuid, 'pc_cheats')

    @router.api_route('/api/games/{game_uuid}/pc_cheats/{cheat_id:int}', methods=['DELETE'])
    async def pc_cheat(game_uuid: str, cheat_id: int, request: Request):
        return await run(request, game_uuid, 'pc_cheat', str(cheat_id))

    @router.api_route('/api/emulator-bios', methods=['GET', 'POST', 'HEAD'])
    async def emulator_bios(request: Request):
        return await run_bios(request, 'overview')

    @router.api_route('/api/emulator-bios/scan', methods=['POST'])
    async def emulator_bios_scan(request: Request):
        return await run_bios(request, 'scan')

    @router.api_route('/api/emulator-bios/install', methods=['POST'])
    async def emulator_bios_install(request: Request):
        return await run_bios(request, 'install')

    return router


async def _dispatch(data, auth, request, game_uuid, operation, filename, flask_app):
    user = auth.user
    method = 'GET' if request.method == 'HEAD' else request.method
    pc_cheat_body = None
    if operation == 'pc_cheats' and method == 'POST':
        pc_cheat_body = await _json_for_validation(request)
        from pydantic import ValidationError
        from oneirodex.schemas.emulator_cheats import CreatePcCheatBody
        from oneirodex.utils.validation import format_validation_errors

        try:
            pc_cheat_body = CreatePcCheatBody.model_validate(pc_cheat_body)
        except ValidationError as exc:
            return _error(422, 'unprocessable', 'Invalid request.', detail=format_validation_errors(exc))

    if operation == 'pc_cheat' and method == 'DELETE':
        try:
            cheat_id = int(filename)
        except (TypeError, ValueError):
            return _error(400, 'bad_request', 'Invalid cheat id')
        if not await run_blocking(data.delete_pc_cheat, game_uuid, cheat_id):
            return _error(404, 'not_found', 'Cheat not found')
        return _ok({'removed': cheat_id})

    game = await run_blocking(data.game, game_uuid)
    if game is None:
        return _error(404, 'not_found', 'Game not found')
    pc_mutation = operation == 'pc_cheat' or (operation == 'pc_cheats' and method == 'POST')
    if not pc_mutation and not await run_blocking(data.can_access, user, game):
        return _error(403, 'forbidden', 'You do not have access to that game')

    if operation.startswith('cheat'):
        surface = await run_blocking(data.cheat_surface, game)
        if operation == 'cheats' and method == 'GET':
            return JSONResponse({'game_uuid': game_uuid, 'cheat_surface': surface,
                                 'cheats': await run_blocking(data.list_cheats, game_uuid) if surface == 'retroarch' else []})
        if surface != 'retroarch':
            return _error(403, 'forbidden', 'RetroArch cheats are not available for this platform',
                          cheat_surface=surface)
        from oneirodex.utils.role_catalog import normalize_role

        if method in {'POST', 'DELETE'} and normalize_role(getattr(user, 'role', None)) == 'child':
            return _error(403, 'forbidden', 'Children cannot modify cheats')
        if operation == 'cheat_file' and method == 'GET':
            try:
                payload = await run_blocking(data.read_cheat, game_uuid, filename)
            except (ValueError, FileNotFoundError):
                return _error(404, 'not_found', 'Cheat file not found')
            return _download(payload, filename, 'text/plain')
        if operation == 'cheat_file' and method == 'DELETE':
            try:
                await run_blocking(data.delete_cheat, game_uuid, filename)
            except ValueError as exc:
                return _error(400, 'bad_request', str(exc))
            return _ok()
        if operation == 'cheats' and method == 'POST':
            content_type = request.headers.get('content-type', '').lower()
            if content_type.startswith('multipart/form-data'):
                from oneirodex.utils.emulator_cheats import MAX_CHEAT_FILE_BYTES

                form, error = await _bounded_form(
                    request, flask_app.config,
                    max_bytes=MAX_CHEAT_FILE_BYTES + _MULTIPART_OVERHEAD_BYTES,
                )
                if error is not None:
                    return error
                try:
                    upload = first_form_upload(form, 'file')
                    if upload is not None and getattr(upload, 'filename', '').strip():
                        try:
                            payload = await upload.read()
                            row = await run_blocking(data.store_cheat, game_uuid, upload.filename, payload)
                        except ValueError as exc:
                            return _cheat_refusal(exc)
                        return JSONResponse(row, status_code=201)
                finally:
                    await form.close()
                return _error(400, 'bad_request', 'Send a .cht file, or a JSON body with name and codes')
            body, error = await _bounded_json(request, flask_app.config, _CHEAT_JSON_BODY_BYTES)
            if error is not None:
                return error
            if isinstance(body, dict):
                error = _validate_cheat_json_limits(body)
                if error is not None:
                    return error
                try:
                    row = await run_blocking(data.create_cheat, game_uuid, name=body.get('name'),
                                            codes=body.get('codes'), dialect=body.get('dialect'))
                except ValueError as exc:
                    return _cheat_refusal(exc)
                return JSONResponse(row, status_code=201)
            return _error(400, 'bad_request', 'Send a .cht file, or a JSON body with name and codes')

    if operation.startswith('save'):
        member_id = str(getattr(user, 'user_id', None) or user.id)
        expected_member_header = request.headers.get('x-oneirodex-save-member')
        if expected_member_header and expected_member_header != member_id:
            return _error(409, 'member_changed', 'This save belongs to a different member')
        if operation == 'save_history':
            from oneirodex.utils.emulator_saves import save_history

            before = first_query_value(request.query_params, 'before')
            if before and (not before.isascii() or not before.isdigit() or len(before) > 10):
                return _error(400, 'bad_request', 'Invalid history cursor')
            return JSONResponse(save_history(user.id, game_uuid, filename, int(before) if before else None))
        if operation == 'save_restore':
            from oneirodex.utils.emulator_saves import SaveQuotaExceeded, SaveRevisionConflict, restore_save_generation

            if not await run_blocking(data.save_sync_enabled):
                return _error(403, 'forbidden', 'Emulator save sync is disabled')
            try:
                revision = int(first_query_value(request.query_params, 'expected_revision', ''))
                row = restore_save_generation(user.id, game_uuid, filename,
                                              int(request.path_params['generation_id']), revision)
            except SaveRevisionConflict as exc:
                return _error(409, 'conflict', str(exc), detail={'current_revision': exc.current_revision})
            except SaveQuotaExceeded as exc:
                return _error(413, 'payload_too_large', str(exc))
            except FileNotFoundError:
                return _error(404, 'not_found', 'Saved version unavailable')
            except ValueError as exc:
                return _error(400, 'bad_request', str(exc))
            return JSONResponse(row.to_dict(), status_code=201)
        if operation == 'saves' and method == 'GET':
            rows = await run_blocking(data.list_saves, user.id, game_uuid)
            from oneirodex.utils.role_catalog import normalize_role

            role = normalize_role(getattr(user, 'role', None))
            can_write = auth.has_scope('write:saves') or (
                role != 'child' and auth.has_scope('write:library')
            )
            return JSONResponse({
                'enabled': await run_blocking(data.save_sync_enabled), 'game_uuid': game_uuid,
                'member_id': member_id,
                'csrf_token': _csrf_token(auth.session_data, flask_app.config),
                'can_write_own_save': can_write,
                'can_delete_own_save': can_write,
                'saves': [{**row.to_dict(), 'is_state': await run_blocking(data.is_state_slot, row)} for row in rows],
            })
        if operation == 'saves' and method == 'POST':
            if not await run_blocking(data.save_sync_enabled):
                return _error(403, 'forbidden', 'Emulator save sync is disabled')
            from oneirodex.utils.emulator_saves import MAX_SAVE_BYTES, PARKED_PREFIX

            form, error = await _bounded_form(
                request, flask_app.config,
                max_bytes=MAX_SAVE_BYTES + _MULTIPART_OVERHEAD_BYTES,
            )
            if error is not None:
                return error
            try:
                expected_member = first_form_value(form, 'expected_member')
                if expected_member and expected_member != member_id:
                    return _error(409, 'member_changed', 'This save belongs to a different member')
                upload = first_form_upload(form, 'file') or first_form_upload(form, 'save')
                if upload is None:
                    return _error(400, 'bad_request', 'multipart file field "file" is required')
                slot = (str(first_form_value(form, 'slot') or first_query_value(request.query_params, 'slot') or 'slot1')).strip()
                if slot.startswith(PARKED_PREFIX):
                    return _error(400, 'bad_request', 'That slot name is reserved')
                try:
                    payload = await upload.read()
                    revision_value = first_form_value(form, 'expected_revision')
                    expected_revision = int(revision_value) if revision_value not in (None, '') else None
                    picture = first_form_upload(form, 'picture')
                    extra = {'picture': await picture.read()} if picture is not None else {}
                    if first_form_value(form, 'checkpoint') == '1':
                        extra['checkpoint'] = True
                    row = await run_blocking(data.store_save,
                        user.id, game_uuid, slot, getattr(upload, 'filename', None), payload,
                        expected_revision=expected_revision,
                        device_name=getattr(auth.token, 'name', None) or 'Browser',
                        **extra,
                    )
                except ValueError as exc:
                    from oneirodex.utils.emulator_saves import SaveRevisionConflict

                    if isinstance(exc, SaveRevisionConflict):
                        return _error(
                            409, 'conflict', str(exc),
                            detail={'current_revision': exc.current_revision},
                        )
                    code = getattr(exc, 'code', 'bad_request')
                    return _error(413 if code == 'payload_too_large' else 400, code, str(exc))
                except RuntimeError as exc:
                    return _error(403, 'forbidden', str(exc))
                return JSONResponse(row.to_dict(), status_code=201)
            finally:
                await form.close()
        if operation == 'save_file' and method == 'GET':
            saves = await run_blocking(data.list_saves, user.id, game_uuid)
            row = next((item for item in saves if item.slot_name == filename), None)
            if row is None:
                return _error(404, 'not_found', 'Save not found')
            try:
                payload = await run_blocking(data.read_save, row)
            except FileNotFoundError:
                return _error(404, 'not_found', 'Save not found')
            except Exception:
                return _error(500, 'internal', 'Failed to read save')
            result = _download(payload, row.filename, 'application/octet-stream')
            result.headers['X-Oneirodex-Save-Revision'] = str(getattr(row, 'revision', 1))
            return result
        if operation == 'save_file' and method == 'DELETE':
            from oneirodex.utils.emulator_saves import SaveRevisionConflict

            try:
                revision = first_query_value(request.query_params, 'expected_revision')
                kwargs = {'expected_revision': int(revision)} if revision is not None else {}
                deleted = await run_blocking(data.delete_save, user.id, game_uuid, filename, **kwargs)
            except SaveRevisionConflict as exc:
                return _error(409, 'conflict', str(exc), detail={'current_revision': exc.current_revision})
            except ValueError:
                return _error(400, 'bad_request', 'Invalid save revision')
            if not deleted:
                return _error(404, 'not_found', 'Save not found')
            return _ok({'status': 'deleted', 'slot_name': filename})

    if operation.startswith('pc_cheat'):
        from oneirodex.utils.role_catalog import normalize_role, role_at_least

        if await run_blocking(data.cheat_surface, game) != 'pc_wand':
            surface = await run_blocking(data.cheat_surface, game)
            return _error(400, 'bad_request',
                          'PC cheats apply to PC titles. This platform uses the RetroArch cheat surface.',
                          cheat_surface=surface)
        methods = {
            'console': 'In-game console command', 'config': 'Config / ini file edit',
            'save': 'Save-file field (external editor)', 'launch_flag': 'Launch option / command-line flag',
            'note': 'Note',
        }
        if operation == 'pc_cheats' and method == 'GET':
            rows = await run_blocking(data.pc_cheats, game_uuid)
            return _ok({
                'game_uuid': game_uuid,
                'methods': [{'id': key, 'label': label} for key, label in methods.items()],
                'cheats': [row.to_dict() for row in rows],
                'stance': 'Notes only — Oneirodex never modifies game files or injects into a running game. Single-player use.',
            })
        if not role_at_least(normalize_role(getattr(user, 'role', None)), 'librarian'):
            return _error(403, 'forbidden', 'Librarian or admin required')
        if auth.token is not None and not auth.has_scope('admin'):
            return _error(403, 'forbidden', 'This token does not have the admin scope')
        if operation == 'pc_cheats' and method == 'POST':
            body = pc_cheat_body
            label = body.label
            method = (body.method or 'note').strip().lower()
            if method not in methods:
                return _error(400, 'bad_request', f"method must be one of: {', '.join(sorted(methods))}")
            row = await run_blocking(data.create_pc_cheat,
                game_uuid=game_uuid, method=method, label=label[:160],
                payload=(body.payload or '').strip() or None,
                notes=(body.notes or '').strip()[:1000] or None,
                single_player_only=bool(body.single_player_only),
                created_by_user_id=getattr(user, 'id', None),
            )
            return _ok({'cheat': row.to_dict()}, status=201)
    return _error(405, 'bad_request', 'Method not allowed')


def _csrf_token(session_data, config):
    from oneirodex.runtime_native.session_compat import generate_csrf_token

    secret = config.get('WTF_CSRF_SECRET_KEY') or config.get('SECRET_KEY')
    field = str(config.get('WTF_CSRF_FIELD_NAME') or 'csrf_token')
    return generate_csrf_token(session_data, secret, field_name=field)


async def _json(request):
    try:
        value = await request.json()
    except Exception:
        return None
    return value if isinstance(value, dict) else None


async def _json_for_validation(request):
    """Mirror validate_body: default absent/malformed JSON to an object.

    Keep a successfully parsed non-object value intact so Pydantic returns the
    same root validation error as the Flask decorator.
    """
    try:
        value = await request.json()
    except Exception:
        return {}
    return {} if value is None else value


async def _firmware_source(data, flask_app, request):
    body = await _json(request) or {}
    raw = body.get('source') or ''
    raw = raw.strip() if isinstance(raw, str) else ''
    if not raw:
        configured = flask_app.config.get('BIOS_IMPORT_SOURCE') or ''
        raw = configured.strip() if isinstance(configured, str) else ''
    if not raw:
        return None, _error(400, 'bad_request', 'Set a firmware collection folder, or configure BIOS_IMPORT_SOURCE.')
    if not await run_blocking(data.firmware_source_isdir, raw):
        return None, _error(404, 'not_found', 'That folder does not exist on the server.')
    if not await run_blocking(data.firmware_source_allowed, raw, flask_app):
        return None, _error(403, 'forbidden',
                            'That folder is outside the allowed directories. Point BIOS_IMPORT_SOURCE at it, or use a path under a library root.')
    return raw, None


def _body_limit(config):
    try:
        value = int(config.get('MAX_CONTENT_LENGTH') or 32 * 1024 * 1024)
    except (TypeError, ValueError, OverflowError):
        value = 32 * 1024 * 1024
    return max(0, value)


def _too_large(config, limit_bytes=None):
    if limit_bytes is None:
        limit_mb = config.get('MAX_UPLOAD_MB', max(1, _body_limit(config) // (1024 * 1024)))
    else:
        limit_mb = max(1, (limit_bytes + (1024 * 1024) - 1) // (1024 * 1024))
    return _error(
        413, 'payload_too_large',
        f'The upload request is too large. Maximum size is {limit_mb}MB.',
    )


async def _bounded_form(request, config, *, max_bytes=None):
    """Read no more than the configured or route-specific request limit."""
    limit = _body_limit(config)
    if max_bytes is not None:
        limit = min(limit, max(0, int(max_bytes)))
    declared = request.headers.get('content-length')
    try:
        if declared is not None and int(declared) > limit:
            return None, _too_large(config, limit if max_bytes is not None else None)
    except ValueError:
        return None, _error(400, 'bad_request', 'Invalid content length')

    chunks = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > limit:
            return None, _too_large(config, limit if max_bytes is not None else None)
        chunks.append(chunk)
    body = b''.join(chunks)
    delivered = False

    async def receive():
        nonlocal delivered
        if delivered:
            return {'type': 'http.disconnect'}
        delivered = True
        return {'type': 'http.request', 'body': body, 'more_body': False}

    from starlette.requests import Request as StarletteRequest

    parsed_request = StarletteRequest(request.scope, receive)
    try:
        return await parsed_request.form(), None
    except Exception:
        return None, _error(400, 'bad_request', 'Invalid multipart form data')


async def _bounded_json(request, config, max_bytes):
    """Parse bounded JSON without trusting Content-Length or request.json()."""
    limit = min(_body_limit(config), max(0, int(max_bytes)))
    declared = request.headers.get('content-length')
    try:
        if declared is not None and int(declared) > limit:
            return None, _too_large(config, limit)
    except ValueError:
        return None, _error(400, 'bad_request', 'Invalid content length')

    chunks = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > limit:
            return None, _too_large(config, limit)
        chunks.append(chunk)
    try:
        return json.loads(b''.join(chunks)), None
    except (UnicodeDecodeError, json.JSONDecodeError, ValueError, RecursionError):
        return None, None


def _validate_cheat_json_limits(body):
    """Reject extreme easy-create payloads before generating the .cht string."""
    name = body.get('name')
    if name is not None and not isinstance(name, str):
        return _error(400, 'bad_request', 'name must be text')
    if isinstance(name, str) and len(name) > _MAX_CHEAT_NAME_CHARS:
        return _error(413, 'payload_too_large', 'Cheat name is too long')

    dialect = body.get('dialect')
    if dialect is not None and not isinstance(dialect, str):
        return _error(400, 'bad_request', 'dialect must be text')
    if isinstance(dialect, str) and len(dialect) > 32:
        return _error(413, 'payload_too_large', 'Cheat dialect is too long')

    codes = body.get('codes')
    if not isinstance(codes, list):
        return None
    if len(codes) > _MAX_CHEAT_CODES:
        return _error(
            413, 'payload_too_large',
            f'Cheat files may contain at most {_MAX_CHEAT_CODES} codes',
        )
    for row in codes:
        if not isinstance(row, dict):
            continue
        code = row.get('code')
        if code is not None:
            if not isinstance(code, (str, int, float, bool)):
                return _error(400, 'bad_request', 'Cheat codes must be text or numbers')
            if len(str(code)) > _MAX_CHEAT_CODE_CHARS:
                return _error(413, 'payload_too_large', 'A cheat code is too long')
        desc = row.get('desc') or row.get('description')
        if desc is not None:
            if not isinstance(desc, str):
                return _error(400, 'bad_request', 'Code descriptions must be text')
            if len(desc) > _MAX_CHEAT_DESCRIPTION_CHARS:
                return _error(413, 'payload_too_large', 'A cheat description is too long')
    return None


def _ok(payload=None, status=200):
    from oneirodex.utils.api_contract import api_ok_payload

    return JSONResponse(api_ok_payload(payload), status_code=status)


def _download(payload, name, mime):
    from starlette.responses import StreamingResponse
    from werkzeug.utils import secure_filename

    safe_name = secure_filename(str(name or 'download')) or 'download'
    return StreamingResponse(BytesIO(payload), media_type=mime,
                             headers={
                                 'Cache-Control': 'no-cache',
                                 'Content-Disposition': f'attachment; filename="{safe_name}"',
                                 'Content-Length': str(len(payload)),
                             })


def _finish(response: Response, flask_app, request):
    from oneirodex.utils.security_headers import security_header_values

    for key, value in security_header_values(flask_app.config).items():
        response.headers.setdefault(key, value)
    if request.method == 'HEAD':
        if hasattr(response, 'body_iterator'):
            response.body_iterator = _empty_body()
        else:
            response.body = b''
    return response


async def _empty_body():
    if False:  # make this an async generator while yielding no response bytes
        yield b''


def mount_emulator_mutation_routes(app: FastAPI, flask_app, **kwargs):
    app.include_router(create_emulator_mutations_router(flask_app, **kwargs))
    return app


def _cheat_refusal(exc: ValueError):
    """Map a cheat refusal (size, file cap, bad input) to its status code."""
    code = getattr(exc, 'code', 'bad_request')
    status = {'payload_too_large': 413, 'conflict': 409}.get(code, 400)
    return _error(status, code, str(exc))
