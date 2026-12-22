"""Send files to Noctiflux, follow the jobs, and take the results back.

Two kinds of job:

``game``
    A library file is converted beside itself (a CUE/BIN to CHD, an ISO to
    RVZ, a 7z to zip). Noctiflux' Oneirodex element writes ``<name>.chd
    .oneirodex-ready`` and a receipt. Oneirodex then checks the result, renames
    it to its real name, repoints the game, rewrites any ``.m3u`` beside it,
    and moves the originals to the originals folder or deletes them, as the
    admin chose. Nothing on disk changes until that check passes.

``download``
    A finished download is unpacked into a library folder by Noctiflux. When
    it is delivered, Oneirodex queues a scan of that library.

Oneirodex polls Noctiflux (``poll_jobs``) rather than waiting for a callback,
so Noctiflux never needs a route back into Oneirodex. A job that cannot finish
yet (someone is playing the game) waits for the next poll.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import logging
import os
from pathlib import Path
import re
import shutil
import threading
from typing import Any

from sqlalchemy import func, select

from oneirodex.models import Game, NoctifluxJob, Library, PlaySession
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import noctiflux_bridge as bridge
from oneirodex.utils.noctiflux_client import NoctifluxError

logger = logging.getLogger(__name__)

READY = '.oneirodex-ready'
RECEIPT_FORMAT = 'oneirodex.noctiflux-receipt'
#: A job Noctiflux has not listed by now was never queued there.
UNSEEN_LIMIT = timedelta(minutes=30)
#: How many of the newest Noctiflux records for a path are checked for our job.
SEARCH_DEPTH = 8
ACTIVE_PLAY_WINDOW = timedelta(minutes=10)
MAGIC = {'.chd': b'MComprHD', '.rvz': b'RVZ\x01', '.zip': b'PK\x03\x04'}
ARCHIVE_FIRST = re.compile(r'(\.part0*1\.rar|\.rar|\.7z|\.zip|\.001)$', re.IGNORECASE)


class NoctifluxJobError(ValueError):
    pass


ATTEMPT_VARIABLE = 'oneirodex.attempt'
_SEND_LOCK = threading.Lock()


def _now():
    return datetime.now(timezone.utc)


class _ConfigApp:
    def __init__(self, config):
        self.config = config or {}


def _allowed_bases() -> list[str]:
    from oneirodex.utils.runtime_config import get_runtime_config
    from oneirodex.utils.security import get_allowed_base_directories

    return get_allowed_base_directories(_ConfigApp(get_runtime_config()))


def _check_inside_bases(path: str) -> None:
    from oneirodex.utils.security import is_safe_path

    ok, error = is_safe_path(path, _allowed_bases())
    if not ok:
        raise NoctifluxJobError(error or f'{path} is outside the library folders')


# -- choosing what to send ------------------------------------------------------

def companions(source: str) -> list[str]:
    """Files a CUE or GDI sheet points at, in the same folder, that exist."""
    path = Path(source)
    suffix = path.suffix.lower()
    found: list[Path] = []
    try:
        text = path.read_text(encoding='utf-8', errors='replace')
    except OSError:
        return []
    if suffix == '.cue':
        for match in re.finditer(r'(?im)^\s*FILE\s+"?([^"\r\n]+?)"?\s+\S+\s*$', text):
            found.append(path.with_name(Path(match.group(1).replace('\\', '/')).name))
    elif suffix == '.gdi':
        for line in text.splitlines()[1:]:
            match = re.match(r'\s*\d+\s+\d+\s+\d+\s+\d+\s+("([^"]+)"|(\S+))', line)
            if match:
                found.append(path.with_name(match.group(2) or match.group(3)))
    seen = []
    for item in found:
        if item.is_file() and str(item) not in seen and item != path:
            seen.append(str(item))
    return seen


def sources_for(game: Game, key: str) -> list[str]:
    """The files of ``game`` this recipe would convert, in a stable order."""
    recipe = bridge.RECIPES[key]
    allowed = tuple(recipe.get('sources') or ())
    root = game.full_disk_path or ''
    if not root:
        return []
    output = recipe.get('output') or ''
    if os.path.isfile(root):
        candidates = [root]
    elif os.path.isdir(root):
        try:
            candidates = sorted(os.path.join(root, name) for name in os.listdir(root))
        except OSError:
            return []
    else:
        return []
    picked = []
    sheets = [c for c in candidates if c.lower().endswith(('.cue', '.gdi', '.toc'))]
    covered = {os.path.normcase(item) for sheet in sheets for item in companions(sheet)}
    for candidate in candidates:
        if not os.path.isfile(candidate) or not candidate.lower().endswith(allowed):
            continue
        if os.path.normcase(candidate) in covered:
            continue  # a track of a CUE/GDI that is sent itself
        if output and os.path.exists(os.path.splitext(candidate)[0] + output):
            continue
        picked.append(candidate)
    return picked


def recipes_for_game(game: Game) -> list[dict[str, Any]]:
    """The recipes that would do something for this game right now."""
    current = bridge.settings()
    platform = bridge.platform_key(game)
    rows = []
    for key, recipe in bridge.RECIPES.items():
        if recipe['kind'] != 'game' or not bridge.recipe_applies(key, platform):
            continue
        files = sources_for(game, key)
        rows.append({'key': key, 'label': recipe['label'], 'files': [os.path.basename(f) for f in files],
                     'ready': bool(files) and key in current['recipes']})
    return rows


def _originals_ready(current: dict) -> None:
    if current['originals'] == 'keep' and not current['originals_dir']:
        raise NoctifluxJobError(
            'Choose an originals folder in the Noctiflux settings, or choose to delete originals')


def _active_for(path: str) -> NoctifluxJob | None:
    return db.session.execute(
        select(NoctifluxJob).where(NoctifluxJob.source_path == path,
                                   NoctifluxJob.status.in_(NoctifluxJob.ACTIVE)).limit(1)
    ).scalars().first()


def _submit(job: NoctifluxJob, current: dict, variables: dict[str, str]) -> None:
    try:
        job.remote_path = bridge.to_remote(job.source_path, current['path_map'])
        bridge.client(current).submit([job.remote_path], job.blueprint_id,
                                      {'oneirodex.job': job.uuid, 'oneirodex.recipe': job.recipe,
                                       ATTEMPT_VARIABLE: str((job.attempts or 0) + 1), **variables})
        job.status = 'sent'
        job.message = None
    except (NoctifluxError, bridge.NoctifluxConfigError) as exc:
        job.status = 'failed'
        job.message = str(exc)
        job.finished_at = _now()
    job.attempts = (job.attempts or 0) + 1
    db.session.commit()


def send_game(game_uuid: str, key: str, *, user_id: int | None = None) -> list[dict]:
    # One at a time: the "already with Noctiflux" check and the insert must not
    # interleave, or a double click sends the same file twice.
    with _SEND_LOCK:
        return _send_game(game_uuid, key, user_id=user_id)


def _send_game(game_uuid: str, key: str, *, user_id: int | None = None) -> list[dict]:
    current = bridge.settings()
    if not bridge.is_ready(current):
        raise NoctifluxJobError('Noctiflux is not set up. Turn it on and add its URL and API token.')
    recipe = bridge.RECIPES.get(key)
    if not recipe or recipe['kind'] != 'game':
        raise NoctifluxJobError('Unknown recipe')
    blueprint = current['recipes'].get(key)
    if not blueprint:
        raise NoctifluxJobError(f'No Noctiflux blueprint is chosen for "{recipe["label"]}"')
    _originals_ready(current)
    game = db.session.execute(select(Game).where(Game.uuid == game_uuid)).scalars().first()
    if game is None:
        raise LookupError('Game not found')
    platform = bridge.platform_key(game)
    if not bridge.recipe_applies(key, platform):
        raise NoctifluxJobError(f'"{recipe["label"]}" does not apply to this system')
    files = sources_for(game, key)
    if not files:
        raise NoctifluxJobError(f'{game.name} has no file "{recipe["label"]}" can work on')
    jobs = []
    for path in files:
        _check_inside_bases(path)
        if _active_for(path):
            raise NoctifluxJobError(f'{os.path.basename(path)} is already with Noctiflux')
    for path in files:
        job = NoctifluxJob(kind='game', game_uuid=game.uuid, library_uuid=game.library_uuid,
                           requested_by=user_id, recipe=key, blueprint_id=blueprint,
                           source_path=path, status='queued',
                           bytes_before=_bytes_with_companions(path),
                           source_hashes={'crc': game.file_crc, 'md5': game.file_md5,
                                          'sha1': game.file_sha1, 'ra_hash': game.ra_hash})
        db.session.add(job)
        db.session.commit()
        _submit(job, current, {'oneirodex.media': bridge.media_for(platform)})
        jobs.append(job.to_dict())
    return jobs


def send_download(content_path: str, library_uuid: str, *, name: str | None = None,
                  user_id: int | None = None) -> dict:
    with _SEND_LOCK:
        return _send_download(content_path, library_uuid, name=name, user_id=user_id)


def _send_download(content_path: str, library_uuid: str, *, name: str | None = None,
                   user_id: int | None = None) -> dict:
    current = bridge.settings()
    if not bridge.is_ready(current):
        raise NoctifluxJobError('Noctiflux is not set up. Turn it on and add its URL and API token.')
    blueprint = current['recipes'].get('download')
    if not blueprint:
        raise NoctifluxJobError('No Noctiflux blueprint is chosen for "Unpack download into library"')
    library = db.session.get(Library, library_uuid)
    if library is None:
        raise LookupError('Library not found')
    destination = library.last_scan_folder or ''
    if not destination or not os.path.isdir(destination):
        raise NoctifluxJobError(f'{library.name} has no scanned folder yet; scan it once first')
    content = os.path.abspath(content_path or '')
    if not os.path.exists(content):
        raise NoctifluxJobError(f'{content} is not there')
    _check_inside_bases(content)
    entry = _download_entry(content)
    if entry is None:
        raise NoctifluxJobError(f'{content} holds no files')
    if _active_for(entry):
        raise NoctifluxJobError(f'{os.path.basename(content)} is already with Noctiflux')
    job = NoctifluxJob(kind='download', library_uuid=library.uuid, requested_by=user_id,
                       recipe='download', blueprint_id=blueprint, source_path=entry,
                       destination_dir=destination, status='queued', bytes_before=_tree_bytes(content),
                       source_hashes={'content': content, 'name': (name or Path(content).stem)[:150]})
    db.session.add(job)
    db.session.commit()
    try:
        variables = {
            'oneirodex.content': bridge.to_remote(content, current['path_map']),
            'oneirodex.destination': bridge.to_remote(destination, current['path_map']),
            'oneirodex.name': (name or Path(content).stem)[:150],
        }
    except bridge.NoctifluxConfigError as exc:
        job.status, job.message, job.finished_at = 'failed', str(exc), _now()
        db.session.commit()
        return job.to_dict()
    _submit(job, current, variables)
    return job.to_dict()


def _download_entry(content: str) -> str | None:
    """The file Noctiflux is handed: the first archive part, else the largest file."""
    if os.path.isfile(content):
        return content
    best, best_size, first_archive = None, -1, None
    for folder, _dirs, files in os.walk(content):
        for name in sorted(files):
            full = os.path.join(folder, name)
            if first_archive is None and ARCHIVE_FIRST.search(name) and not re.search(
                    r'\.part(0*[2-9]|0*\d{2,})\.rar$', name, re.IGNORECASE):
                first_archive = full
            try:
                size = os.path.getsize(full)
            except OSError:
                continue
            if size > best_size:
                best, best_size = full, size
    return first_archive or best


def _tree_bytes(path: str) -> int:
    if os.path.isfile(path):
        return os.path.getsize(path)
    total = 0
    for folder, _dirs, files in os.walk(path):
        for name in files:
            try:
                total += os.path.getsize(os.path.join(folder, name))
            except OSError:
                pass
    return total


def _bytes_with_companions(path: str) -> int:
    total = 0
    for item in [path, *companions(path)]:
        try:
            total += os.path.getsize(item)
        except OSError:
            pass
    return total


# -- following jobs ----------------------------------------------------------------

def poll_jobs(*, limit: int = 50) -> dict[str, int]:
    """One pass over the jobs still out with Noctiflux."""
    current = bridge.settings()
    counts = {'checked': 0, 'done': 0, 'failed': 0}
    jobs = db.session.execute(
        select(NoctifluxJob).where(NoctifluxJob.status.in_(('sent', 'processing', 'finishing')))
        .order_by(NoctifluxJob.id).limit(limit)
    ).scalars().all()
    if not jobs or not bridge.is_ready(current):
        return counts
    hf = bridge.client(current)
    for job in jobs:
        counts['checked'] += 1
        try:
            _poll_one(hf, job, current)
        except NoctifluxError as exc:
            # Noctiflux is down or busy: leave the job where it is.
            job.message = str(exc)
            db.session.commit()
            if exc.status is None:
                break
        except Exception as exc:  # noqa: BLE001 - one bad job must not stop the rest
            logger.exception('Noctiflux job %s could not be finished', job.uuid)
            _fail(job, f'Oneirodex could not finish this job: {type(exc).__name__}: {exc}')
        if job.status == 'done':
            counts['done'] += 1
        elif job.status == 'failed':
            counts['failed'] += 1
    return counts


def _fail(job: NoctifluxJob, message: str) -> None:
    job.status = 'failed'
    job.message = message[:2000]
    job.finished_at = _now()
    db.session.commit()


def _find_record(hf, job: NoctifluxJob) -> dict | None:
    for row in hf.search(job.remote_path or job.source_path, limit=SEARCH_DEPTH):
        identifier = row.get('id')
        if not identifier:
            continue
        record = hf.file(str(identifier))
        variables = record.get('variables') or {}
        if variables.get('oneirodex.job') != job.uuid:
            continue
        # A job sent again keeps its uuid, so the record of the earlier failed
        # attempt matches too. Only the record of this attempt counts.
        attempt = variables.get(ATTEMPT_VARIABLE)
        if attempt is not None and str(attempt) != str(job.attempts or 1):
            continue
        if attempt is None and (job.attempts or 1) > 1:
            continue
        return record
    return None


def _poll_one(hf, job: NoctifluxJob, current: dict) -> None:
    if job.noctiflux_file_id:
        record = hf.file(job.noctiflux_file_id)
    else:
        record = _find_record(hf, job)
        if record is None:
            created = job.created_at if job.created_at.tzinfo else job.created_at.replace(tzinfo=timezone.utc)
            if _now() - created > UNSEEN_LIMIT:
                _fail(job, 'Noctiflux never listed this file. Check the path map and the blueprint.')
            return
        job.noctiflux_file_id = str(record.get('id'))
        db.session.commit()
    status = record.get('status')
    if status == 'processing':
        if job.status != 'processing':
            job.status = 'processing'
            db.session.commit()
        return
    if status == 'failed':
        _fail(job, 'Noctiflux: ' + (record.get('failure') or 'the blueprint failed'))
        return
    if status != 'done':
        return
    receipt = _receipt(hf, job)
    if receipt.get('skipped'):
        job.status = 'skipped'
        job.message = 'Noctiflux skipped it: ' + str(receipt['skipped'])
        job.finished_at = _now()
        db.session.commit()
        _forget(hf, job, current)
        return
    if job.kind == 'download':
        finish_download(job, receipt, current)
    else:
        finish_game(job, receipt, current)
    if job.status == 'done':
        _forget(hf, job, current)


def _receipt(hf, job: NoctifluxJob) -> dict:
    raw = hf.download(job.noctiflux_file_id)
    try:
        receipt = json.loads(raw)
    except ValueError:
        raise NoctifluxJobError('The blueprint did not end with an Oneirodex element, so there is no receipt')
    if not isinstance(receipt, dict) or receipt.get('format') != RECEIPT_FORMAT:
        raise NoctifluxJobError('The result is not an Oneirodex receipt')
    if receipt.get('job') not in (None, job.uuid):
        raise NoctifluxJobError('The receipt belongs to another job')
    return receipt


def _forget(hf, job: NoctifluxJob, current: dict) -> None:
    if not current.get('forget_finished') or not job.noctiflux_file_id:
        return
    try:
        hf.forget([job.noctiflux_file_id])
    except NoctifluxError as exc:
        logger.info('Noctiflux kept its record of %s: %s', job.uuid, exc)


def _someone_playing(game_uuid: str) -> bool:
    # play_sessions stores naive UTC times.
    cutoff = (_now() - ACTIVE_PLAY_WINDOW).replace(tzinfo=None)
    count = db.session.execute(
        select(func.count()).select_from(PlaySession).where(
            PlaySession.game_uuid == game_uuid, PlaySession.status == 'active',
            PlaySession.last_heartbeat_at >= cutoff,
        )
    ).scalar_one()
    return bool(count)


def _same_dir(a: str, b: str) -> bool:
    return os.path.normcase(os.path.dirname(os.path.abspath(a))) == os.path.normcase(
        os.path.dirname(os.path.abspath(b)))


def _check_magic(path: str) -> None:
    expected = MAGIC.get(os.path.splitext(path)[1].lower())
    if expected is None:
        return
    with open(path, 'rb') as handle:
        if handle.read(len(expected)) != expected:
            raise NoctifluxJobError(f'{os.path.basename(path)} is not a valid {os.path.splitext(path)[1]} file')


def finish_game(job: NoctifluxJob, receipt: dict, current: dict) -> None:
    """Check the converted file and swap it in. Leaves ``job`` done, failed or
    still finishing (when someone is playing)."""
    if job.game_uuid and _someone_playing(job.game_uuid):
        job.status = 'finishing'
        job.message = 'Waiting for the current play session to end before swapping files.'
        db.session.commit()
        return
    output = bridge.to_local(str(receipt.get('output') or ''), current['path_map'])
    final_name = os.path.basename(str(receipt.get('final_name') or ''))
    # ``output_path`` is saved just before the rename below. Finding it set, the
    # ready file gone and the final file present means an earlier run stopped
    # between the rename and its commit, so pick up after the rename.
    resumed = bool(
        output and output.endswith(READY) and final_name and job.output_path
        and job.output_path == os.path.join(os.path.dirname(output), final_name)
        and not os.path.exists(output) and os.path.isfile(job.output_path)
    )
    if not resumed and (not output or not output.endswith(READY) or not os.path.isfile(output)):
        return _fail(job, f'The converted file is not where Noctiflux said: {output}')
    if not _same_dir(output, job.source_path):
        return _fail(job, 'The converted file is not in the same folder as the original')
    expected = bridge.RECIPES[job.recipe].get('output') or ''
    if not final_name or final_name != os.path.basename(output)[:-len(READY)] or \
            not final_name.lower().endswith(expected):
        return _fail(job, 'The receipt names a file Oneirodex did not expect')
    final = os.path.join(os.path.dirname(output), final_name)
    if not resumed and os.path.exists(final):
        return _fail(job, f'{final_name} already exists; Oneirodex will not replace it')
    try:
        _check_magic(final if resumed else output)
        if os.path.getsize(final if resumed else output) <= 0:
            raise NoctifluxJobError('The converted file is empty')
    except (OSError, NoctifluxJobError) as exc:
        return _fail(job, str(exc))
    if not os.path.exists(job.source_path):
        return _fail(job, 'The original file is gone; nothing was swapped')

    originals = [job.source_path, *companions(job.source_path)]
    if not resumed:
        # A cancel may have been saved while this poll was talking to Noctiflux.
        db.session.refresh(job)
        if job.status not in NoctifluxJob.ACTIVE:
            return
        job.output_path = final
        db.session.commit()
        os.replace(output, final)
    job.bytes_after = os.path.getsize(final)
    _rewrite_playlists(job.source_path, final)
    game = db.session.execute(select(Game).where(Game.uuid == job.game_uuid)).scalars().first() \
        if job.game_uuid else None
    if game is not None:
        if game.full_disk_path and os.path.normcase(os.path.abspath(game.full_disk_path)) == \
                os.path.normcase(os.path.abspath(job.source_path)):
            game.full_disk_path = final
        game.last_updated = _now()
    db.session.commit()

    problems = _settle_originals(job, originals, current)
    if game is not None:
        game.size = _tree_bytes(game.full_disk_path) if game.full_disk_path and \
            os.path.exists(game.full_disk_path) else game.size
    job.status = 'done'
    job.finished_at = _now()
    job.message = '; '.join(problems) if problems else None
    db.session.commit()


def _settle_originals(job: NoctifluxJob, originals: list[str], current: dict) -> list[str]:
    problems = []
    if current['originals'] == 'delete':
        for path in originals:
            try:
                os.remove(path)
            except OSError as exc:
                problems.append(f'Could not delete {os.path.basename(path)}: {exc.strerror or exc}')
        return problems
    target = os.path.join(current['originals_dir'], job.uuid)
    try:
        os.makedirs(target, exist_ok=True)
    except OSError as exc:
        return [f'Originals stayed in place; could not make {target}: {exc.strerror or exc}']
    for path in originals:
        try:
            shutil.move(path, os.path.join(target, os.path.basename(path)))
        except OSError as exc:
            problems.append(f'Could not move {os.path.basename(path)}: {exc.strerror or exc}')
    job.originals_kept_at = target
    return problems


def _rewrite_playlists(old: str, new: str) -> None:
    """Point any .m3u in the same folder at the new file name."""
    folder = os.path.dirname(old)
    old_name, new_name = os.path.basename(old), os.path.basename(new)
    try:
        names = os.listdir(folder)
    except OSError:
        return
    for name in names:
        if not name.lower().endswith('.m3u'):
            continue
        path = os.path.join(folder, name)
        try:
            with open(path, encoding='utf-8', errors='replace') as handle:
                lines = handle.read().splitlines()
        except OSError:
            continue
        changed = False
        for index, line in enumerate(lines):
            if line.strip().replace('\\', '/').split('/')[-1] == old_name:
                lines[index] = line.replace(old_name, new_name)
                changed = True
        if changed:
            temporary = path + '.oneirodex-part'
            with open(temporary, 'w', encoding='utf-8') as handle:
                handle.write('\n'.join(lines) + '\n')
            os.replace(temporary, path)


def finish_download(job: NoctifluxJob, receipt: dict, current: dict) -> None:
    outputs = receipt.get('outputs') or ([receipt['output']] if receipt.get('output') else [])
    destination = os.path.abspath(job.destination_dir or '')
    delivered = []
    for item in outputs:
        local = bridge.to_local(str(item), current['path_map'])
        if os.path.dirname(os.path.abspath(local)) != destination or not os.path.exists(local):
            return _fail(job, f'Noctiflux delivered {local}, which is not in {destination}')
        delivered.append(local)
    if not delivered:
        return _fail(job, 'Noctiflux delivered nothing')
    job.output_path = delivered[0]
    job.bytes_after = sum(_tree_bytes(path) for path in delivered)
    library = db.session.get(Library, job.library_uuid) if job.library_uuid else None
    if library is not None:
        try:
            from oneirodex.utils.scan_queue import enqueue_library_refresh_jobs, maybe_drain_scan_queue

            enqueue_library_refresh_jobs([{'uuid': library.uuid, 'name': library.name,
                                           'folder': library.last_scan_folder or destination}])
            db.session.commit()
            maybe_drain_scan_queue()
        except Exception as exc:  # noqa: BLE001 - delivery stands even if the scan is not queued
            job.message = f'Delivered; the library scan could not be queued: {type(exc).__name__}'
    job.status = 'done'
    job.finished_at = _now()
    db.session.commit()


# -- reading ---------------------------------------------------------------------

def list_jobs(*, game_uuid: str | None = None, limit: int = 100) -> list[dict]:
    query = select(NoctifluxJob).order_by(NoctifluxJob.id.desc()).limit(max(1, min(limit, 500)))
    if game_uuid:
        query = query.where(NoctifluxJob.game_uuid == game_uuid)
    rows = db.session.execute(query).scalars().all()
    names = {}
    uuids = {row.game_uuid for row in rows if row.game_uuid}
    if uuids:
        names = dict(db.session.execute(select(Game.uuid, Game.name).where(Game.uuid.in_(uuids))).all())
    out = []
    for row in rows:
        item = row.to_dict()
        item['game_name'] = names.get(row.game_uuid)
        out.append(item)
    return out


def summary() -> dict[str, Any]:
    done = db.session.execute(
        select(func.count(), func.coalesce(func.sum(NoctifluxJob.bytes_before - NoctifluxJob.bytes_after), 0))
        .where(NoctifluxJob.status == 'done', NoctifluxJob.kind == 'game',
               NoctifluxJob.bytes_after.is_not(None), NoctifluxJob.bytes_before.is_not(None))
    ).one()
    active = db.session.execute(
        select(func.count()).select_from(NoctifluxJob).where(NoctifluxJob.status.in_(NoctifluxJob.ACTIVE))
    ).scalar_one()
    failed = db.session.execute(
        select(func.count()).select_from(NoctifluxJob).where(NoctifluxJob.status == 'failed')
    ).scalar_one()
    return {'converted': int(done[0]), 'bytes_saved': int(done[1] or 0), 'active': int(active),
            'failed': int(failed)}


def cancel_job(job_uuid: str) -> dict:
    job = db.session.execute(select(NoctifluxJob).where(NoctifluxJob.uuid == job_uuid)).scalars().first()
    if job is None:
        raise LookupError('Job not found')
    if job.status not in NoctifluxJob.ACTIVE:
        raise NoctifluxJobError('Only a job that is still running can be cancelled')
    if job.noctiflux_file_id:
        try:
            bridge.client().cancel([job.noctiflux_file_id])
        except NoctifluxError as exc:
            logger.info('Noctiflux cancel for %s failed: %s', job.uuid, exc)
    job.status = 'cancelled'
    job.message = 'Cancelled in Oneirodex. A file Noctiflux already finished stays as .oneirodex-ready.'
    job.finished_at = _now()
    db.session.commit()
    return job.to_dict()


def retry_job(job_uuid: str) -> dict:
    job = db.session.execute(select(NoctifluxJob).where(NoctifluxJob.uuid == job_uuid)).scalars().first()
    if job is None:
        raise LookupError('Job not found')
    if job.status not in ('failed', 'cancelled'):
        raise NoctifluxJobError('Only a failed or cancelled job can be sent again')
    if not os.path.exists(job.source_path):
        raise NoctifluxJobError('The original file is gone')
    if _active_for(job.source_path):
        raise NoctifluxJobError('That file is already with Noctiflux')
    current = bridge.settings()
    if job.kind == 'game':
        _originals_ready(current)
    job.status, job.noctiflux_file_id, job.finished_at = 'queued', None, None
    job.output_path = None
    job.created_at = _now()
    db.session.commit()
    variables: dict[str, str] = {}
    if job.kind == 'game' and job.game_uuid:
        game = db.session.execute(select(Game).where(Game.uuid == job.game_uuid)).scalars().first()
        variables['oneirodex.media'] = bridge.media_for(bridge.platform_key(game)) if game else 'cd'
    elif job.kind == 'download':
        saved = job.source_hashes or {}
        content = saved.get('content') or job.source_path
        variables = {'oneirodex.content': bridge.to_remote(content, current['path_map']),
                     'oneirodex.destination': bridge.to_remote(job.destination_dir or '', current['path_map']),
                     'oneirodex.name': str(saved.get('name') or Path(content).stem)[:150]}
    _submit(job, current, variables)
    return job.to_dict()


def completed_downloads(*, limit: int = 50) -> dict[str, Any]:
    """Finished qBittorrent downloads as this server sees them, with the
    libraries they can be unpacked into."""
    from oneirodex.utils.arr_hardlink_pipeline import list_completed_torrents, map_remote_path
    from oneirodex.utils.runtime_config import get_runtime_config

    config = get_runtime_config()
    try:
        torrents = list_completed_torrents(limit=limit, config=config)
    except RuntimeError as exc:
        raise NoctifluxJobError(str(exc)) from None
    sent = {row.source_hashes.get('content'): row.status for row in db.session.execute(
        select(NoctifluxJob).where(NoctifluxJob.kind == 'download').order_by(NoctifluxJob.id.desc()).limit(500)
    ).scalars() if isinstance(row.source_hashes, dict)}
    rows = []
    for item in torrents:
        local = os.path.abspath(map_remote_path(item.get('content_path') or '', config=config) or '')
        rows.append({'name': item.get('name'), 'hash': item.get('hash'), 'size': item.get('size'),
                     'content_path': local, 'exists': os.path.exists(local),
                     'noctiflux_status': sent.get(local)})
    libraries = [{'uuid': lib.uuid, 'name': lib.name, 'platform': getattr(lib.platform, 'name', None)}
                 for lib in db.session.execute(select(Library).order_by(Library.name)).scalars()
                 if lib.last_scan_folder]
    return {'downloads': rows, 'libraries': libraries}
