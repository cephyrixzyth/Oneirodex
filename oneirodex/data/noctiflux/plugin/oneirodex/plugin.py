"""Oneirodex elements for Noctiflux.

Install: copy this ``oneirodex`` folder into the directory named by
``NOCTIFLUX_ELEMENT_PLUGINS`` on the Noctiflux server and on every worker, then
restart them. Each element writes its result beside the original (or into the
library folder for downloads) and hands Noctiflux a small JSON receipt as the
working file. Oneirodex downloads that receipt to learn where the result is.

Results are written under a name no scan picks up (``.oneirodex-part`` while
working, ``.oneirodex-ready`` when done). Oneirodex gives the file its real
name when it takes it into the library, so a half-written file never shows up
as a game. Originals are never changed or removed here; that is Oneirodex's
decision, made after it has checked the result.
"""
from __future__ import annotations

import fnmatch
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile

PART = '.oneirodex-part'
READY = '.oneirodex-ready'
RECEIPT_FORMAT = 'oneirodex.noctiflux-receipt'
OUTPUT_LIMIT = 4000
DISC_SOURCES = {'.cue', '.gdi', '.toc', '.iso'}
RVZ_SOURCES = {'.iso', '.gcm', '.wbfs'}
REPACK_SOURCES = {'.7z', '.rar'}
ARCHIVES = {'.zip', '.7z', '.rar', '.001'}
#: Above this an ISO is a DVD image when Oneirodex did not say which it is.
CD_LIMIT = 900 * 1024 * 1024


class ToolFailed(RuntimeError):
    pass


# -- shared helpers ------------------------------------------------------------

def _var(step, name, default=''):
    value = (step.variables or {}).get(name)
    return default if value is None else str(value)


def _source(step):
    """The file Oneirodex sent, where it really is.

    ``step.file`` is Noctiflux' private working copy: it has no extension, and
    the tracks of a CUE or GDI are not beside it. The result has to land beside
    the original anyway, so work from the original's own path.
    """
    original = _var(step, 'file.original.path')
    if not original:
        return Path(step.file)
    source = Path(original)
    if not source.is_file():
        raise ToolFailed(f'{source} is not a file this worker can see')
    return source


def _receipt_folder(step):
    """Noctiflux only takes a new working file from its own job folder, which
    it also cleans up. Never put a receipt in the library."""
    working = Path(step.file)
    if _var(step, 'file.original.path') and working != Path(_var(step, 'file.original.path')):
        return working.parent
    return Path(tempfile.mkdtemp(prefix='oneirodex-receipt-'))


def _run(step, command, *, timeout=None):
    step.log('Running ' + ' '.join(str(part) for part in command))
    try:
        done = subprocess.run([str(part) for part in command], capture_output=True, text=True,
                              errors='replace', timeout=timeout, check=False)
    except FileNotFoundError:
        raise ToolFailed(f'{command[0]} is not installed on this worker') from None
    output = (done.stdout + done.stderr).strip()
    if output:
        step.log(output[-OUTPUT_LIMIT:])
    if done.returncode != 0:
        raise ToolFailed(f'{Path(str(command[0])).name} stopped with exit code {done.returncode}')
    return output


def _receipt(step, **fields):
    """Write the receipt and make it the working file. Returns the outcome."""
    body = {'format': RECEIPT_FORMAT, 'version': 1, 'job': _var(step, 'oneirodex.job') or None,
            'recipe': _var(step, 'oneirodex.recipe') or None, 'element': step.element, **fields}
    path = _receipt_folder(step) / 'oneirodex-receipt.json'
    path.write_text(json.dumps(body, indent=2), encoding='utf-8')
    step.use_file(path)
    if body.get('skipped'):
        step.log('Skipped: ' + body['skipped'])
    return body


def _skip(step, source, reason):
    _receipt(step, source=str(source), output=None, skipped=reason)
    return 'Skipped'


def _size(path):
    try:
        return Path(path).stat().st_size
    except OSError:
        return None


def _cue_companions(cue):
    found = []
    try:
        text = Path(cue).read_text(encoding='utf-8', errors='replace')
    except OSError:
        return found
    for match in re.finditer(r'(?im)^\s*FILE\s+"?([^"\r\n]+?)"?\s+\S+\s*$', text):
        name = Path(match.group(1).replace('\\', '/')).name
        if name:
            found.append(Path(cue).with_name(name))
    return found


def _gdi_companions(gdi):
    found = []
    try:
        lines = Path(gdi).read_text(encoding='utf-8', errors='replace').splitlines()[1:]
    except OSError:
        return found
    for line in lines:
        match = re.match(r'\s*\d+\s+\d+\s+\d+\s+\d+\s+("([^"]+)"|(\S+))', line)
        if match:
            found.append(Path(gdi).with_name(match.group(2) or match.group(3)))
    return found


def _source_bytes(source):
    total = _size(source) or 0
    suffix = Path(source).suffix.lower()
    companions = _cue_companions(source) if suffix == '.cue' else (
        _gdi_companions(source) if suffix == '.gdi' else [])
    for item in companions:
        total += _size(item) or 0
    return total


def _targets(source, extension):
    final = Path(source).with_suffix(extension)
    return final, Path(str(final) + PART), Path(str(final) + READY)


def _finish(step, source, part, ready, final):
    part.replace(ready)
    _receipt(step, source=str(source), output=str(ready), final_name=final.name,
             bytes_before=_source_bytes(source), bytes_after=_size(ready), skipped=None)


def _clear(*paths):
    for path in paths:
        try:
            Path(path).unlink()
        except OSError:
            pass


# -- elements ------------------------------------------------------------------

def disc_to_chd(step):
    source = _source(step)
    if source.suffix.lower() not in DISC_SOURCES:
        return _skip(step, source, f'{source.suffix or "this file"} is not a disc image chdman reads')
    final, part, ready = _targets(source, '.chd')
    if final.exists():
        return _skip(step, source, f'{final.name} already exists')
    media = step.settings.get('media') or 'auto'
    if media == 'auto':
        media = _var(step, 'oneirodex.media')
    if media not in ('cd', 'dvd'):
        media = 'dvd' if source.suffix.lower() == '.iso' and (_size(source) or 0) > CD_LIMIT else 'cd'
    chdman = step.settings.get('chdman') or 'chdman'
    _clear(part, ready)  # a cancelled or failed job can leave its result behind
    try:
        _run(step, [chdman, 'createcd' if media == 'cd' else 'createdvd', '-i', source, '-o', part, '-f'])
        if step.settings.get('verify', True):
            _run(step, [chdman, 'verify', '-i', part])
        with part.open('rb') as handle:
            if handle.read(8) != b'MComprHD':
                raise ToolFailed('chdman wrote something that is not a CHD')
    except Exception:
        _clear(part)
        raise
    _finish(step, source, part, ready, final)
    return 'Converted'


def disc_to_rvz(step):
    source = _source(step)
    if source.suffix.lower() not in RVZ_SOURCES:
        return _skip(step, source, f'{source.suffix or "this file"} is not a GameCube or Wii image')
    final, part, ready = _targets(source, '.rvz')
    if final.exists():
        return _skip(step, source, f'{final.name} already exists')
    tool = step.settings.get('dolphin_tool') or 'dolphin-tool'
    level = max(1, min(22, int(step.settings.get('level') or 5)))
    block = int(step.settings.get('block_size') or 131072)
    _clear(part, ready)  # a cancelled or failed job can leave its result behind
    try:
        _run(step, [tool, 'convert', '-i', source, '-o', part, '-f', 'rvz', '-c', 'zstd',
                    '-l', level, '-b', block])
        with part.open('rb') as handle:
            if handle.read(4) != b'RVZ\x01':
                raise ToolFailed('dolphin-tool wrote something that is not an RVZ')
    except Exception:
        _clear(part)
        raise
    _finish(step, source, part, ready, final)
    return 'Converted'


def _extract(step, tool, archive, into):
    _run(step, [tool, 'x', '-y', '-bd', '-o' + str(into), archive])
    root = Path(into).resolve()
    for folder, dirs, files in os.walk(root):
        for name in dirs + files:
            path = Path(folder, name)
            if path.is_symlink() or not path.resolve().is_relative_to(root):
                raise ToolFailed(f'{archive.name} holds a link or a path outside itself')


def repack_zip(step):
    source = _source(step)
    if source.suffix.lower() not in REPACK_SOURCES:
        return _skip(step, source, f'{source.suffix or "this file"} is not a 7z or rar archive')
    final, part, ready = _targets(source, '.zip')
    if final.exists():
        return _skip(step, source, f'{final.name} already exists')
    tool = step.settings.get('seven_zip') or '7z'
    _clear(part, ready)
    with tempfile.TemporaryDirectory(prefix='oneirodex-repack-') as scratch:
        try:
            _extract(step, tool, source, scratch)
            root = Path(scratch)
            with zipfile.ZipFile(part, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as out:
                for path in sorted(root.rglob('*')):
                    if path.is_file():
                        out.write(path, path.relative_to(root).as_posix())
            with zipfile.ZipFile(part) as check:
                bad = check.testzip()
                if bad:
                    raise ToolFailed(f'{bad} did not read back from the new zip')
        except Exception:
            _clear(part)
            raise
    _finish(step, source, part, ready, final)
    return 'Repacked'


def _first_part(path):
    name = path.name.lower()
    if re.search(r'\.part0*1\.rar$', name):
        return True
    if re.search(r'\.part\d+\.rar$', name):
        return False
    numbered = re.search(r'\.(\d{3})$', name)
    if numbered:
        return int(numbered.group(1)) == 1
    return path.suffix.lower() in ARCHIVES


def _safe_name(value, fallback):
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', ' ', value or '').strip().strip('.')
    return name[:150] or fallback


def unpack_download(step):
    source = Path(step.file)
    content = Path(_var(step, 'oneirodex.content') or source)
    destination = Path(_var(step, 'oneirodex.destination'))
    if not str(destination) or not destination.is_dir():
        raise ToolFailed('oneirodex.destination is not a folder this worker can see')
    if not content.exists():
        raise ToolFailed(f'{content} is not there')
    job = _safe_name(_var(step, 'oneirodex.job'), 'job')
    name = _safe_name(_var(step, 'oneirodex.name') or content.stem, 'download')
    patterns = [str(item).lower() for item in step.settings.get('drop_patterns') or []]
    tool = step.settings.get('seven_zip') or '7z'
    staging = destination / f'.oneirodex-incoming-{job}'
    shutil.rmtree(staging, ignore_errors=True)
    staging.mkdir(parents=True)

    def dropped(path):
        lowered = path.name.lower()
        return any(fnmatch.fnmatch(lowered, pattern) for pattern in patterns)

    files = [content] if content.is_file() else sorted(p for p in content.rglob('*') if p.is_file())
    archive_parts = re.compile(r'\.(r\d{2}|part\d+\.rar|\d{3}|z\d{2})$', re.IGNORECASE)
    try:
        for path in files:
            if dropped(path):
                continue
            if path.suffix.lower() in ARCHIVES or archive_parts.search(path.name):
                if _first_part(path):
                    _extract(step, tool, path, staging)
                continue
            relative = path.relative_to(content) if content.is_dir() else Path(path.name)
            target = staging / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, target)
        for path in sorted(staging.rglob('*'), reverse=True):
            if path.is_file() and dropped(path):
                path.unlink()
        if not any(staging.rglob('*')):
            shutil.rmtree(staging, ignore_errors=True)
            return _skip(step, content, 'nothing was left to deliver')
        final = destination / name
        counter = 2
        while final.exists():
            final = destination / f'{name} ({counter})'
            counter += 1
        staging.replace(final)
    except Exception:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    delivered = sum(p.stat().st_size for p in final.rglob('*') if p.is_file())
    _receipt(step, source=str(content), output=str(final), outputs=[str(final)],
             bytes_before=sum(_size(p) or 0 for p in files), bytes_after=delivered, skipped=None)
    return 'Delivered'
