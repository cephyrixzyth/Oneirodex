"""Noctiflux connection settings, path map and starter pack.

Noctiflux is a self-hosted file-processing server. Oneirodex hands it a game
file (or a finished download), Noctiflux runs it through a blueprint on one of
its workers, and Oneirodex takes the result back into the library. This module
holds what that needs to know:

* the server URL and API token (the token is a reusable secret, encrypted with
  the credential key ring like the other connector secrets),
* a path map, because Oneirodex and Noctiflux usually see the same share at
  different mount points (``/roms`` here, ``/media/roms`` there),
* what happens to originals after a verified swap (an admin's choice: move
  them to a folder outside the libraries, or delete them),
* which Noctiflux blueprint runs each recipe. The starter pack shipped in
  ``oneirodex/data/noctiflux`` can be imported with one call, which fills the
  recipe table in.

Everything is stored in the ``arr_settings`` connector blob under
``noctiflux_*`` keys, so no schema change is needed for settings.
"""
from __future__ import annotations

import io
import json
import os
from pathlib import Path, PurePosixPath, PureWindowsPath
from typing import Any
import zipfile

from sqlalchemy import select

from oneirodex.models import GlobalSettings
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.noctiflux_client import NoctifluxClient, NoctifluxError
from oneirodex.utils.security import validate_connector_http_url

DATA_DIR = Path(__file__).resolve().parent.parent / 'data' / 'noctiflux'
TOKEN_MASK = '***'
ORIGINALS_MODES = ('keep', 'delete')

#: The recipes Oneirodex knows how to send and take back.
RECIPES: dict[str, dict[str, Any]] = {
    'chd': {
        'label': 'Compress disc to CHD',
        'kind': 'game',
        'blueprint_file': 'disc-to-chd.json',
        'element': 'oneirodex.disc_to_chd',
        'sources': ('.cue', '.gdi', '.toc', '.iso'),
        'output': '.chd',
        # chdman cannot read these systems' images as CD/DVD (or the emulators
        # in use do not load CHD for them), so the recipe is not offered.
        'platforms_excluded': ('NGC', 'WII', 'XBOX', 'X360', 'PS3', 'WII_U'),
    },
    'rvz': {
        'label': 'Compress GameCube/Wii disc to RVZ',
        'kind': 'game',
        'blueprint_file': 'disc-to-rvz.json',
        'element': 'oneirodex.disc_to_rvz',
        'sources': ('.iso', '.gcm', '.wbfs'),
        'output': '.rvz',
        'platforms_only': ('NGC', 'WII'),
    },
    'zip': {
        'label': 'Repack archive as zip',
        'kind': 'game',
        'blueprint_file': 'repack-zip.json',
        'element': 'oneirodex.repack_zip',
        'sources': ('.7z', '.rar'),
        'output': '.zip',
    },
    'download': {
        'label': 'Unpack download into library',
        'kind': 'download',
        'blueprint_file': 'unpack-download.json',
        'element': 'oneirodex.unpack_download',
    },
}

#: Systems whose ISOs are DVD images to chdman.
DVD_PLATFORMS = frozenset({'PS2', 'PSP'})


class NoctifluxConfigError(ValueError):
    pass


# -- stored settings -------------------------------------------------------------

def _settings_row() -> GlobalSettings | None:
    return db.session.execute(
        select(GlobalSettings).order_by(GlobalSettings.id).limit(1),
    ).scalars().first()


def _stored() -> dict[str, Any]:
    from oneirodex.utils.secret_store import read_arr_settings

    return read_arr_settings(_settings_row())


def settings() -> dict[str, Any]:
    """The live settings with defaults filled in (token in clear: server use only)."""
    raw = _stored()
    recipes = raw.get('noctiflux_recipes')
    return {
        'enabled': bool(raw.get('noctiflux_enabled')),
        'url': str(raw.get('noctiflux_url') or '').strip(),
        'token': str(raw.get('noctiflux_api_token') or ''),
        'path_map': str(raw.get('noctiflux_path_map') or ''),
        'originals': raw.get('noctiflux_originals') if raw.get('noctiflux_originals') in ORIGINALS_MODES else 'keep',
        'originals_dir': str(raw.get('noctiflux_originals_dir') or '').strip(),
        'forget_finished': raw.get('noctiflux_forget_finished', True) is not False,
        'recipes': {k: str(v) for k, v in recipes.items() if k in RECIPES and v} if isinstance(recipes, dict) else {},
    }


def public_settings() -> dict[str, Any]:
    """Settings for the admin page: the token is only said to be there."""
    current = settings()
    token = current.pop('token')
    current['token_configured'] = bool(token)
    current['recipe_catalog'] = [
        {'key': key, 'label': recipe['label'], 'kind': recipe['kind'],
         'sources': list(recipe.get('sources') or []), 'output': recipe.get('output'),
         'blueprint_id': current['recipes'].get(key)}
        for key, recipe in RECIPES.items()
    ]
    current['ready'] = is_ready(current | {'token': token})
    return current


def is_ready(current: dict | None = None) -> bool:
    current = current or settings()
    return bool(current['enabled'] and current['url'] and current['token'])


def save_settings(payload: dict[str, Any]) -> dict[str, Any]:
    from oneirodex.utils.secret_store import write_arr_settings

    if not isinstance(payload, dict):
        raise NoctifluxConfigError('Settings must be an object')
    row = _settings_row()
    if row is None:
        row = GlobalSettings()
        db.session.add(row)
    current = _stored()
    if 'enabled' in payload:
        current['noctiflux_enabled'] = bool(payload.get('enabled'))
    if 'url' in payload:
        url = str(payload.get('url') or '').strip().rstrip('/')
        if url:
            ok, result = validate_connector_http_url(url)
            if not ok:
                raise NoctifluxConfigError(result)
            url = result.rstrip('/')
        current['noctiflux_url'] = url
    if 'token' in payload:
        token = str(payload.get('token') or '').strip()
        if token == '':
            current.pop('noctiflux_api_token', None)
        elif token != TOKEN_MASK:
            if len(token) > 512:
                raise NoctifluxConfigError('The API token is too long')
            current['noctiflux_api_token'] = token
    if 'path_map' in payload:
        raw_map = str(payload.get('path_map') or '').strip()
        if len(raw_map) > 4000:
            raise NoctifluxConfigError('The path map is too long')
        for local, _remote in parse_path_map(raw_map):
            if not os.path.isabs(local):
                raise NoctifluxConfigError(f'{local} is not a full path on this server')
        current['noctiflux_path_map'] = raw_map
    if 'originals' in payload:
        mode = str(payload.get('originals') or 'keep')
        if mode not in ORIGINALS_MODES:
            raise NoctifluxConfigError('originals is keep or delete')
        current['noctiflux_originals'] = mode
    if 'originals_dir' in payload:
        folder = str(payload.get('originals_dir') or '').strip()
        if folder:
            folder = _validate_originals_dir(folder)
        current['noctiflux_originals_dir'] = folder
    if 'forget_finished' in payload:
        current['noctiflux_forget_finished'] = bool(payload.get('forget_finished'))
    if 'recipes' in payload:
        recipes = payload.get('recipes') or {}
        if not isinstance(recipes, dict):
            raise NoctifluxConfigError('recipes must be an object')
        cleaned = dict(current.get('noctiflux_recipes') or {})
        for key, value in recipes.items():
            if key not in RECIPES:
                raise NoctifluxConfigError(f'Unknown recipe: {key}')
            value = str(value or '').strip()
            if len(value) > 64:
                raise NoctifluxConfigError('A blueprint id is at most 64 characters')
            if value:
                cleaned[key] = value
            else:
                cleaned.pop(key, None)
        current['noctiflux_recipes'] = cleaned
    write_arr_settings(row, current)
    db.session.commit()
    return public_settings()


def _validate_originals_dir(folder: str) -> str:
    """The originals folder must exist and sit outside every library folder, or
    the next scan would list every kept original as a game again."""
    path = os.path.abspath(folder)
    if not os.path.isdir(path):
        raise NoctifluxConfigError(f'{path} is not a folder on this server')
    for root in _library_roots():
        if _inside(path, root):
            raise NoctifluxConfigError(
                f'{path} overlaps the library folder {root}; pick a folder outside every library')
    return path


def _library_roots() -> list[str]:
    from oneirodex.models import Library

    rows = db.session.execute(select(Library.last_scan_folder)).scalars().all()
    return [os.path.abspath(row) for row in rows if row]


def _inside(path: str, root: str) -> bool:
    try:
        return os.path.commonpath([os.path.abspath(path), os.path.abspath(root)]) == os.path.abspath(root)
    except ValueError:
        return False


def client(current: dict | None = None) -> NoctifluxClient:
    current = current or settings()
    if not current['url'] or not current['token']:
        raise NoctifluxError('Set the Noctiflux URL and API token first')
    return NoctifluxClient(current['url'], current['token'])


# -- path map --------------------------------------------------------------------

def parse_path_map(raw: str | None) -> list[tuple[str, str]]:
    """``local=>remote`` pairs separated by ``|`` or new lines, longest local first."""
    pairs: list[tuple[str, str]] = []
    for chunk in (raw or '').replace('\r', '\n').replace('\n', '|').split('|'):
        chunk = chunk.strip()
        if not chunk or '=>' not in chunk:
            continue
        local, _, remote = chunk.partition('=>')
        local, remote = local.strip(), remote.strip()
        if local and remote:
            pairs.append((local, remote))
    pairs.sort(key=lambda pair: len(_norm(pair[0])), reverse=True)
    return pairs


def _norm(path: str) -> str:
    return (path or '').replace('\\', '/').rstrip('/')


def _swap_prefix(path: str, pairs: list[tuple[str, str]], *, reverse: bool) -> str | None:
    candidate = _norm(path)
    ordered = sorted(pairs, key=lambda pair: len(_norm(pair[1 if reverse else 0])), reverse=True)
    for local, remote in ordered:
        source, target = (remote, local) if reverse else (local, remote)
        prefix = _norm(source)
        if not prefix:
            continue
        if candidate == prefix or candidate.startswith(prefix + '/'):
            rest = candidate[len(prefix):].lstrip('/')
            joined = _norm(target) + ('/' + rest if rest else '')
            if _is_windows_path(target):
                return str(PureWindowsPath(joined))
            return joined or '/'
    return None


def _is_windows_path(path: str) -> bool:
    return len(path) >= 2 and path[1] == ':' or path.startswith('\\\\')


def to_remote(path: str, raw_map: str | None = None) -> str:
    """This server's path as Noctiflux sees it. With no map, the same path."""
    pairs = parse_path_map(settings()['path_map'] if raw_map is None else raw_map)
    if not pairs:
        return path
    mapped = _swap_prefix(path, pairs, reverse=False)
    if mapped is None:
        raise NoctifluxConfigError(f'{path} is not under any folder in the Noctiflux path map')
    return mapped


def to_local(path: str, raw_map: str | None = None) -> str:
    """A path Noctiflux reported, as this server sees it."""
    pairs = parse_path_map(settings()['path_map'] if raw_map is None else raw_map)
    if not pairs:
        return path
    mapped = _swap_prefix(path, pairs, reverse=True)
    if mapped is None:
        raise NoctifluxConfigError(f'Noctiflux reported {path}, which is outside the path map')
    return os.path.normpath(mapped) if not _is_windows_path(mapped) else mapped


# -- recipes ---------------------------------------------------------------------

def platform_key(game) -> str:
    platform = getattr(getattr(game, 'library', None), 'platform', None)
    return getattr(platform, 'name', '') or ''


def recipe_applies(key: str, platform: str) -> bool:
    recipe = RECIPES[key]
    if recipe['kind'] != 'game':
        return False
    if recipe.get('platforms_only') and platform not in recipe['platforms_only']:
        return False
    return platform not in (recipe.get('platforms_excluded') or ())


def media_for(platform: str) -> str:
    return 'dvd' if platform in DVD_PLATFORMS else 'cd'


# -- starter pack ----------------------------------------------------------------

def starter_blueprint(key: str) -> dict:
    recipe = RECIPES[key]
    return json.loads((DATA_DIR / 'blueprints' / recipe['blueprint_file']).read_text(encoding='utf-8'))


def install_starter_pack(keys: list[str] | None = None) -> dict[str, Any]:
    """Import the starter blueprints into Noctiflux and remember their ids."""
    current = settings()
    hf = client(current)
    installed = {}
    errors = {}
    for key in keys or list(RECIPES):
        if key not in RECIPES:
            errors[key] = 'Unknown recipe'
            continue
        try:
            stored = hf.import_blueprint(starter_blueprint(key))
        except NoctifluxError as exc:
            errors[key] = str(exc)
            continue
        identifier = stored.get('id') or stored.get('uid')
        if identifier:
            installed[key] = str(identifier)
        else:
            errors[key] = 'Noctiflux did not say which id it gave the blueprint'
    if installed:
        save_settings({'recipes': installed})
    return {'installed': installed, 'errors': errors, 'settings': public_settings()}


def plugin_archive() -> bytes:
    """The Noctiflux element plugin and Docker Mod as one zip for the admin."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', compression=zipfile.ZIP_DEFLATED) as out:
        for path in sorted(DATA_DIR.rglob('*')):
            if path.is_file() and '__pycache__' not in path.parts:
                out.write(path, PurePosixPath('oneirodex-noctiflux', path.relative_to(DATA_DIR).as_posix()).as_posix())
    return buffer.getvalue()


def test_connection() -> dict[str, Any]:
    current = settings()
    hf = client(current)
    status = hf.status()
    blueprints = hf.blueprints()
    try:
        workers = hf.workers()
    except NoctifluxError:
        workers = []
    known = {row.get('id') for row in blueprints}
    return {
        'ok': True,
        'status': {key: status.get(key) for key in ('version', 'queued', 'processing', 'processed')
                   if key in status} or status,
        'blueprints': [{'id': row.get('id'), 'name': row.get('name'), 'kind': row.get('kind'),
                        'enabled': row.get('enabled')} for row in blueprints],
        'workers': [{'name': row.get('name'), 'enabled': row.get('enabled')} for row in workers],
        'missing_recipes': [key for key, value in current['recipes'].items() if value not in known],
    }
