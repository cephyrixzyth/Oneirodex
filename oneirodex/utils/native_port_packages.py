"""Port builds the operator placed beside a ROM library (RECOMP-01 phase 2).

A household that wants the companion to install a recompiled port puts the
project's release archive in a ``Ports/<slug>/`` folder in the ROM's folder or
in one of its nearest parents (usually the library root), for example::

    /roms/n64/Ports/zelda64recomp/Zelda64Recompiled-1.2-Windows.zip
    /roms/n64/Ports/zelda64recomp/Zelda64Recompiled-1.2-Linux.zip

Oneirodex never fetches port builds itself. The operating system an archive
is for is read from its file name. The companion then downloads the archive
through the normal download path (``kind=port``) and installs it beside the
game. See docs/dev/recomp-support.md.
"""

from __future__ import annotations

import os
import re
from typing import Any

PORTS_DIR_NAMES = ('Ports', 'ports')
MAX_PARENT_LEVELS = 3
PORT_OSES = ('windows', 'linux', 'macos')
_ARCHIVE_SUFFIXES = ('.zip',)
_OS_PATTERNS = {
    'windows': re.compile(r'(^|[^a-z0-9])(win(dows)?(32|64)?|x64-windows)([^a-z0-9]|$)'),
    'linux': re.compile(r'(^|[^a-z0-9])(linux|appimage|steamdeck|deck|flatpak)([^a-z0-9]|$)'),
    'macos': re.compile(r'(^|[^a-z0-9])(mac(os)?|osx|darwin|apple)([^a-z0-9]|$)'),
}
_SLUG_RE = re.compile(r'^[a-z0-9][a-z0-9._-]{0,63}$')


def archive_os(filename: str) -> str | None:
    """``windows`` / ``linux`` / ``macos`` from an archive name, or ``None``
    when the name names no system or more than one."""
    name = filename.lower()
    found = [os_name for os_name, pattern in _OS_PATTERNS.items() if pattern.search(name)]
    return found[0] if len(found) == 1 else None


def _start_dir(rom_path: str | None) -> str | None:
    if not rom_path:
        return None
    path = os.path.normpath(str(rom_path))
    if os.path.isfile(path):
        return os.path.dirname(path)
    return path if os.path.isdir(path) else os.path.dirname(path)


def _candidate_dirs(rom_path: str | None, slug: str):
    start = _start_dir(rom_path)
    if not start:
        return
    current = start
    seen: set[str] = set()
    for _ in range(MAX_PARENT_LEVELS + 1):
        for ports_name in PORTS_DIR_NAMES:
            candidate = os.path.join(current, ports_name, slug)
            key = os.path.normcase(candidate)
            if key not in seen:
                seen.add(key)
                yield candidate
        parent = os.path.dirname(current)
        if not parent or parent == current:
            return
        current = parent


def port_packages(rom_path: str | None, slug: str) -> list[dict[str, Any]]:
    """Archives found for one port: ``[{os, filename, size, path}]``.

    The nearest ``Ports/<slug>`` folder that holds a usable archive wins, and
    within it the newest archive per system is kept, so an operator can drop
    a new release in without removing the old one first.
    """
    if not slug or not _SLUG_RE.match(slug):
        return []
    for folder in _candidate_dirs(rom_path, slug):
        if not os.path.isdir(folder):
            continue
        best: dict[str, dict[str, Any]] = {}
        try:
            with os.scandir(folder) as entries:
                for entry in entries:
                    if not entry.is_file(follow_symlinks=False):
                        continue
                    if not entry.name.lower().endswith(_ARCHIVE_SUFFIXES):
                        continue
                    os_name = archive_os(entry.name)
                    if os_name is None:
                        continue
                    stat = entry.stat(follow_symlinks=False)
                    current = best.get(os_name)
                    if current is None or stat.st_mtime > current['_mtime']:
                        best[os_name] = {
                            'os': os_name,
                            'filename': entry.name,
                            'size': int(stat.st_size),
                            'path': entry.path,
                            '_mtime': stat.st_mtime,
                        }
        except OSError:
            continue
        if best:
            return [
                {k: v for k, v in best[os_name].items() if k != '_mtime'}
                for os_name in PORT_OSES if os_name in best
            ]
    return []


def parse_port_version(version_uuid: str | None) -> tuple[str, str]:
    """``"<slug>:<os>"`` → ``(slug, os)``; ``ValueError`` when malformed."""
    text = (version_uuid or '').strip().lower()
    slug, sep, os_name = text.partition(':')
    if not sep or not _SLUG_RE.match(slug) or os_name not in PORT_OSES:
        raise ValueError('version_uuid for a port must be "<slug>:<windows|linux|macos>"')
    return slug, os_name


def resolve_port_file(game, version_uuid: str | None) -> tuple[str, str, str]:
    """The archive path for a port download, or ``LookupError``.

    The port must apply to the game (same rules as the details page), so a
    member can only fetch an archive for a port the game shows.
    """
    from oneirodex.utils.native_ports import native_ports_for

    slug, os_name = parse_port_version(version_uuid)
    if not any(port['slug'] == slug for port in native_ports_for(game, with_packages=False)):
        raise LookupError('Port does not apply to this game')
    for package in port_packages(getattr(game, 'full_disk_path', None), slug):
        if package['os'] == os_name:
            return package['path'], package['path'], f'{slug}:{os_name}'
    raise LookupError('No port build for that system in the Ports folder')
