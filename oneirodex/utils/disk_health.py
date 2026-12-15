"""Disk-level library health (INSP-23): identical files, loose files, missing paths.

Report only. Nothing here moves, renames or deletes a file.

* **Identical files** -- two or more game rows whose ROM hashes match (SHA-1,
  else MD5). Hashes come from scan/rehash, so the check is a database query.
* **Loose files** -- regular files at a library's scan root (or inside its
  letter buckets) that no game row points at. Sidecars (.nfo, .sfv, .sha256,
  images, text) are not counted. The walk is one level deep plus buckets and is
  capped, so a huge share cannot stall the request.
* **Missing paths** -- game rows whose last scan found the path gone.
"""

from __future__ import annotations

import os
from datetime import datetime, timezone

from sqlalchemy import func, select

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.models import Game, Library

SIDECAR_EXTENSIONS = frozenset({
    '.nfo', '.sfv', '.sha256', '.md5', '.sha1', '.txt', '.md', '.url', '.ini', '.json',
    '.xml', '.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.ico', '.db', '.ds_store',
})
MAX_ENTRIES_PER_LIBRARY = 5000
MAX_REPORTED = 500


def _norm(path: str | None) -> str:
    return os.path.normcase(os.path.normpath(path)) if path else ''


def identical_files(library_uuid: str | None = None, limit: int = MAX_REPORTED) -> list[dict]:
    """Groups of game rows that hold byte-identical files."""
    groups: list[dict] = []
    for column, kind in ((Game.file_sha1, 'sha1'), (Game.file_md5, 'md5')):
        query = select(column).where(column.isnot(None), column != '')
        if kind == 'md5':
            # MD5 only for rows that have no SHA-1; those were grouped above.
            query = query.where((Game.file_sha1.is_(None)) | (Game.file_sha1 == ''))
        if library_uuid:
            query = query.where(Game.library_uuid == library_uuid)
        query = query.group_by(column).having(func.count(Game.uuid) > 1).limit(limit)
        digests = [row for row in db.session.execute(query).scalars().all()]
        if not digests:
            continue
        rows_query = select(Game.uuid, Game.name, Game.library_uuid, Game.full_disk_path, column).where(
            column.in_(digests))
        if library_uuid:
            rows_query = rows_query.where(Game.library_uuid == library_uuid)
        by_digest: dict[str, list[dict]] = {}
        for uuid, name, lib_uuid, path, digest in db.session.execute(rows_query.order_by(Game.name)).all():
            by_digest.setdefault(digest, []).append(
                {'uuid': uuid, 'name': name, 'library_uuid': lib_uuid, 'path': path})
        for digest, games in by_digest.items():
            groups.append({'hash_kind': kind, 'hash': digest, 'games': games})
    groups.sort(key=lambda group: (-len(group['games']), group['games'][0]['name'] or ''))
    return groups[:limit]


def _is_bucket(name: str) -> bool:
    return len(name) == 2 and name[0] == '_' and (name[1].isalpha() or name[1] == '#')


def _root_files(root: str):
    """Files at the root and in letter buckets, capped."""
    seen = 0
    stack = [root]
    while stack:
        folder = stack.pop()
        try:
            entries = list(os.scandir(folder))
        except OSError:
            continue
        for entry in entries:
            seen += 1
            if seen > MAX_ENTRIES_PER_LIBRARY:
                return
            try:
                if entry.is_dir(follow_symlinks=False):
                    if folder == root and _is_bucket(entry.name):
                        stack.append(entry.path)
                    continue
                if entry.is_file(follow_symlinks=False):
                    yield entry
            except OSError:
                continue


def loose_files(allowed_bases, library_uuid: str | None = None, limit: int = MAX_REPORTED) -> list[dict]:
    """Files at a library root that no game row points at."""
    from oneirodex.utils.security import is_safe_path

    query = select(Library).where(Library.last_scan_folder.isnot(None))
    if library_uuid:
        query = query.where(Library.uuid == library_uuid)
    out: list[dict] = []
    for library in db.session.execute(query).scalars().all():
        root = library.last_scan_folder
        if not root or not os.path.isdir(root):
            continue
        safe, _error = is_safe_path(root, allowed_bases)
        if not safe:
            continue
        known = {
            _norm(path) for path in db.session.execute(
                select(Game.full_disk_path).where(Game.library_uuid == library.uuid)
            ).scalars().all() if path
        }
        for entry in _root_files(root):
            if os.path.splitext(entry.name)[1].lower() in SIDECAR_EXTENSIONS or entry.name.startswith('.'):
                continue
            if _norm(entry.path) in known:
                continue
            try:
                size = entry.stat(follow_symlinks=False).st_size
            except OSError:
                size = None
            out.append({'library_uuid': library.uuid, 'library_name': library.name,
                        'path': entry.path, 'name': entry.name, 'size': size})
            if len(out) >= limit:
                return out
    return out


def missing_paths(library_uuid: str | None = None, limit: int = MAX_REPORTED) -> list[dict]:
    query = select(Game.uuid, Game.name, Game.library_uuid, Game.full_disk_path).where(
        Game.path_status == 'missing')
    if library_uuid:
        query = query.where(Game.library_uuid == library_uuid)
    return [
        {'uuid': uuid, 'name': name, 'library_uuid': lib, 'path': path}
        for uuid, name, lib, path in db.session.execute(query.order_by(Game.name).limit(limit)).all()
    ]


def disk_health_report(allowed_bases, library_uuid: str | None = None) -> dict:
    identical = identical_files(library_uuid)
    loose = loose_files(allowed_bases, library_uuid)
    missing = missing_paths(library_uuid)
    return {
        'identical': identical,
        'loose_files': loose,
        'missing_paths': missing,
        'counts': {
            'identical_groups': len(identical),
            'identical_extra_copies': sum(len(group['games']) - 1 for group in identical),
            'loose_files': len(loose),
            'missing_paths': len(missing),
        },
        'limit': MAX_REPORTED,
        'read_only': True,
        'checked_at': datetime.now(timezone.utc).isoformat(),
    }
