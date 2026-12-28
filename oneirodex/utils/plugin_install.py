"""Install, switch and remove event-hook plugins from the admin page.

A plugin is a zip with a ``plugin.json`` (see ``plugin_hooks``). Its code runs
on this server, so the whole path is guarded:

* Off unless ``ENABLE_PLUGIN_INSTALL`` and ``ENABLE_PLUGIN_HOOKS`` are both true.
* The admin first sees what is in the package; installing needs the checksum
  that look returned, so what was looked at is what lands on disk.
* A new or updated plugin is off until an admin turns it on.
* The zip may only hold plain files inside one folder, within fixed limits.

Plugins put in the folder by hand keep working and can be switched here, but
only what was installed here can be removed here.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import re
import shutil
import stat
import tempfile
import threading
import zipfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

from oneirodex.utils import plugin_hooks as hooks

MAX_PACKAGE = 20 * 1024 * 1024
MAX_UNPACKED = 64 * 1024 * 1024
MAX_FILES = 500
RECEIPT = '.installed.json'
#: Kept when a plugin is updated, so it has somewhere to remember things.
DATA_FOLDER = 'data'
_SLUG = re.compile(r'[a-z0-9][a-z0-9-]{0,63}')
_RESERVED = {'con', 'prn', 'aux', 'nul', *(f'{name}{n}' for name in ('com', 'lpt') for n in range(1, 10))}
_changing = threading.Lock()


class PluginError(ValueError):
    pass


def install_enabled() -> bool:
    return hooks.hooks_enabled() and str(os.getenv('ENABLE_PLUGIN_INSTALL', '')).strip().lower() in (
        '1', 'true', 'yes', 'on')


def fetch_package(url: str) -> bytes:
    """The zip at an https address."""
    import requests

    from oneirodex.utils.http_safe import BlockedOutboundUrl, ResponseTooLarge, safe_request_limited
    from oneirodex.utils.security import validate_user_outbound_http_url

    if not url.lower().startswith('https://'):
        raise PluginError('Use a link that starts with https://')
    try:
        with requests.Session() as session:
            answer = safe_request_limited('GET', url, validator=validate_user_outbound_http_url,
                                          max_response_bytes=MAX_PACKAGE, session=session, timeout=30)
            if answer.status_code != 200:
                raise PluginError(f'That address answered {answer.status_code}.')
            if not answer.url.lower().startswith('https://'):
                raise PluginError('That address leads to one without https.')
            return answer.content
    except BlockedOutboundUrl:
        raise PluginError('That address is not allowed.') from None
    except ResponseTooLarge:
        raise PluginError('That package is larger than 20 MB.') from None
    except requests.RequestException as exc:
        raise PluginError(f'Could not reach that address: {type(exc).__name__}') from None


# -- reading a package -----------------------------------------------------------

def _files(archive: zipfile.ZipFile) -> dict[PurePosixPath, zipfile.ZipInfo]:
    """Every file by its path, or PluginError when one is not a plain file in the folder."""
    found: dict[PurePosixPath, zipfile.ZipInfo] = {}
    seen, total = set(), 0
    for item in archive.infolist():
        if item.is_dir():
            continue
        name = item.filename
        path = PurePosixPath(name)
        kind = stat.S_IFMT(item.external_attr >> 16)
        if ('\\' in name or ':' in name or '\0' in name or path.is_absolute() or '..' in path.parts
                or not path.parts or any(part != part.rstrip(' .') or part.split('.')[0].lower() in _RESERVED
                                         for part in path.parts)):
            raise PluginError(f'The package holds an unsafe file name: {name[:120]}')
        if kind not in (0, stat.S_IFREG):
            raise PluginError(f'The package holds a link or device: {name[:120]}')
        if item.flag_bits & 1:
            raise PluginError('The package has a password.')
        if str(path).lower() in seen:
            raise PluginError(f'The package holds the same file twice: {name[:120]}')
        seen.add(str(path).lower())
        total += item.file_size
        found[path] = item
        if len(found) > MAX_FILES:
            raise PluginError(f'The package holds more than {MAX_FILES} files.')
        if total > MAX_UNPACKED:
            raise PluginError('The package is larger than 64 MB unpacked.')
    return found


def _inside(files: dict[PurePosixPath, zipfile.ZipInfo]) -> tuple[str, dict[PurePosixPath, zipfile.ZipInfo]]:
    """(name of the folder everything is in, files below it). Downloads from a code host have one."""
    if PurePosixPath('plugin.json') in files:
        return '', files
    tops = {path.parts[0] for path in files}
    if len(tops) == 1:
        top = next(iter(tops))
        if PurePosixPath(top, 'plugin.json') in files:
            return top, {PurePosixPath(*path.parts[1:]): item for path, item in files.items()}
    raise PluginError('There is no plugin.json in this package.')


def _unpack(archive: zipfile.ZipFile, files: dict[PurePosixPath, zipfile.ZipInfo], target: Path) -> None:
    left = MAX_UNPACKED
    for path, item in files.items():
        place = target.joinpath(*path.parts)
        place.parent.mkdir(parents=True, exist_ok=True)
        with archive.open(item) as source, open(place, 'xb') as out:
            # The sizes in a zip are only claims, so count what really comes out.
            while chunk := source.read(1024 * 1024):
                left -= len(chunk)
                if left < 0:
                    raise PluginError('The package is larger than 64 MB unpacked.')
                out.write(chunk)
        if (item.external_attr >> 16) & 0o100:
            place.chmod(0o755)


def _slug_for(folder: Path, top: str) -> str:
    try:
        raw = json.loads((folder / 'plugin.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        raise PluginError('plugin.json cannot be read.') from None
    if not isinstance(raw, dict):
        raise PluginError('plugin.json must be an object.')
    given = raw.get('id')
    if given is None:
        given = re.sub(r'[^a-z0-9]+', '-', str(raw.get('name') or top).lower()).strip('-')[:64].strip('-')
    if not isinstance(given, str) or not _SLUG.fullmatch(given) or given in _RESERVED:
        raise PluginError('plugin.json needs an "id" of small letters, digits and hyphens.')
    return given


def _receipt(folder: Path) -> dict | None:
    try:
        data = json.loads((folder / RECEIPT).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _describe(hook: hooks.Hook, files, digest: str, before: Path) -> dict:
    receipt = _receipt(before)
    return {
        **hook.to_dict(),
        'sha256': digest,
        'files': [{'path': str(path), 'size': item.file_size} for path, item in sorted(files.items())],
        'replaces': before.exists(),
        'same': bool(receipt and receipt.get('sha256') == digest),
    }


def open_package(data: bytes, *, confirm: str | None = None, source: str = '', by: str = '') -> dict:
    """Look into a package, or with its checksum in ``confirm`` install it, switched off."""
    if not install_enabled():
        raise PluginError('Installing plugins is off.')
    digest = hashlib.sha256(data).hexdigest()
    if confirm is not None and confirm != digest:
        raise PluginError('The package changed since you looked at it. Look at it again.')
    root = hooks.hooks_dir()
    try:
        root.mkdir(parents=True, exist_ok=True)
        staging = Path(tempfile.mkdtemp(prefix='.incoming-', dir=root))
    except OSError as exc:
        raise PluginError(f'The plugin folder {root} cannot be written to: {exc.strerror}') from None
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            top, files = _inside(_files(archive))
            _unpack(archive, files, staging)
        slug = _slug_for(staging, top)
        hook = hooks._load_one(staging)
        if hook.error:
            raise PluginError(f'plugin.json: {hook.error}')
        hook.slug = slug
        target = root / slug
        report = _describe(hook, files, digest, target)
        if confirm is None:
            return report
        with _changing:
            _swap(staging, target, {'sha256': digest, 'source': source[:500], 'by': by[:120],
                                    'at': datetime.now(timezone.utc).isoformat(timespec='seconds')})
        hooks.get_runner().hooks(refresh=True)
        return report
    except (zipfile.BadZipFile, NotImplementedError, EOFError, RuntimeError, UnicodeError):
        raise PluginError('This is not a zip file that can be read.') from None
    except OSError as exc:
        raise PluginError(f'The package could not be unpacked: {exc.strerror or type(exc).__name__}') from None
    finally:
        shutil.rmtree(staging, ignore_errors=True)


def _swap(staging: Path, target: Path, receipt: dict) -> None:
    if target.is_symlink() or (target.exists() and _receipt(target) is None):
        raise PluginError(f'A plugin put there by hand already uses the folder {target.name}. Remove it first.')
    for name in (RECEIPT, hooks.OFF_MARKER):
        if (staging / name).is_dir():
            raise PluginError('The package holds an unsafe file name.')
    (staging / RECEIPT).write_text(json.dumps(receipt), encoding='utf-8')
    (staging / hooks.OFF_MARKER).write_text('', encoding='utf-8')
    staging.chmod(0o755)
    if not target.exists():
        staging.rename(target)
        return
    old = Path(tempfile.mkdtemp(prefix='.outgoing-', dir=target.parent))
    kept = target / DATA_FOLDER
    if kept.is_dir() and not kept.is_symlink():
        shutil.rmtree(staging / DATA_FOLDER, ignore_errors=True)
        shutil.copytree(kept, staging / DATA_FOLDER, symlinks=True)
    target.rename(old / target.name)
    try:
        staging.rename(target)
    except OSError:
        (old / target.name).rename(target)
        raise
    shutil.rmtree(old, ignore_errors=True)


# -- afterwards -------------------------------------------------------------------

def _folder(slug: str) -> Path:
    if slug not in {hook.slug for hook in hooks.load_hooks()}:
        raise LookupError(slug)
    return hooks.hooks_dir() / slug


def switch(slug: str, on: bool) -> None:
    marker = _folder(slug) / hooks.OFF_MARKER
    try:
        with _changing:
            marker.unlink(missing_ok=True) if on else marker.touch()
    except OSError as exc:
        raise PluginError(f'The plugin folder cannot be written to: {exc.strerror}') from None
    hooks.get_runner().hooks(refresh=True)


def remove(slug: str) -> None:
    folder = _folder(slug)
    if folder.is_symlink() or _receipt(folder) is None:
        raise PluginError('This plugin was put there by hand, so remove its folder by hand.')
    try:
        with _changing:
            shutil.rmtree(folder)
    except OSError as exc:
        raise PluginError(f'The plugin could not be removed: {exc.strerror}') from None
    hooks.get_runner().hooks(refresh=True)


def status() -> dict:
    receipts = {hook.slug: _receipt(hook.folder) for hook in hooks.load_hooks()}
    return {'install_enabled': install_enabled(),
            'installed': {slug: {key: row.get(key) for key in ('sha256', 'source', 'by', 'at')}
                          for slug, row in receipts.items() if row}}
