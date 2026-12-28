"""Keep copies of an admin's own GOG installers on this server, checked against GOG's sums.

Off unless ``ENABLE_GOG_COPIES`` is true. GOG sells its games without copy
protection and offers these installers to their buyer; nothing here works for a
title the signed-in admin does not own, or for any other store.

A copy is one title for one system and language. A single worker fetches them
one after another into ``GOG_COPIES_DIR/<title>/``. A file is written as
``.part``, goes on where it stopped after a restart, and only gets its own name
once its size and MD5 match. Finished files are never deleted here.
"""
from __future__ import annotations

import hashlib
import logging
import os
import re
import shutil
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit
from xml.etree import ElementTree

import requests
from sqlalchemy import or_, select, update

from oneirodex.models import GogCopy, StoreAccount, UserOwnedTitle
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.periodic_worker import PeriodicWorker
from oneirodex.utils.store_ownership_common import _outbound
from oneirodex.utils.store_sync_errors import StoreSyncError

logger = logging.getLogger(__name__)

API = 'https://api.gog.com/'
SYSTEMS = ('windows', 'mac', 'linux')
CHUNK = 1024 * 1024
SPARE_SPACE = 2 * 1024 ** 3
#: A copy whose worker has said nothing for this long is taken up again.
STALE = timedelta(minutes=3)
CHECK_EVERY = timedelta(days=1)
TRIES = 4
TITLES_SHOWN = 40


class CopyError(ValueError):
    """Something the admin can read and act on."""


class _Gone(Exception):
    """The copy was taken off the list, or the server is stopping."""


def enabled() -> bool:
    return str(os.getenv('ENABLE_GOG_COPIES', '')).strip().lower() in ('1', 'true', 'yes', 'on')


def folder() -> Path:
    return Path((os.getenv('GOG_COPIES_DIR') or '/gog-copies').strip())


def ready() -> bool:
    return folder().is_dir() and os.access(folder(), os.W_OK)


# -- talking to GOG ---------------------------------------------------------------

def _account(user_id: int | None) -> StoreAccount | None:
    return db.session.execute(
        select(StoreAccount).filter_by(user_id=user_id, store='gog')).scalars().first() if user_id else None


def _access(user_id: int | None) -> str:
    from oneirodex.utils.store_ownership_gog import _gog_tokens_for, _refresh_gog_access

    account = _account(user_id)
    if account is None:
        raise CopyError('Connect your GOG account on the Ownership page first.')
    try:
        return _refresh_gog_access(account, _gog_tokens_for(account))
    except StoreSyncError as exc:
        raise CopyError(str(exc)) from None


def _json(url: str, token: str | None = None, **kwargs) -> dict:
    # The sign-in goes to GOG's own API and nowhere else, whatever an answer says.
    if not url.startswith(API):
        raise CopyError('GOG named an address outside its own service.')
    headers = {'Authorization': f'Bearer {token}'} if token else {}
    answer = _outbound('GET', url, headers=headers, max_redirects=0, **kwargs)
    if answer.status_code in (401, 403):
        raise CopyError('GOG says this account may not download this.')
    if answer.status_code == 404:
        raise CopyError('GOG has no installers for this.')
    answer.raise_for_status()
    body = answer.json()
    if not isinstance(body, dict):
        raise CopyError('GOG sent an answer that could not be read.')
    return body


def _product(product_id: str) -> dict:
    return _json(f'{API}products/{quote(product_id, safe="")}', params={'expand': 'downloads,expanded_dlcs'})


def _installers(product: dict) -> list[dict]:
    rows = (product.get('downloads') or {}).get('installers') or []
    return [row for row in rows if isinstance(row, dict) and row.get('os') in SYSTEMS and row.get('files')]


def _version(rows: list[dict]) -> str | None:
    return next((str(row['version'])[:128] for row in rows if row.get('version')), None)


def _wanted(product: dict, copy: GogCopy, owned: set[str]) -> tuple[list[dict], str | None]:
    """The files of a copy, owned add-ons included, and the version they make up."""
    def fits(row):
        return row.get('os') == copy.system and row.get('language') == copy.language

    main = [row for row in _installers(product) if fits(row)]
    if not main:
        raise CopyError('GOG no longer offers this system and language.')
    rows = list(main)
    for addon in product.get('expanded_dlcs') or []:
        if isinstance(addon, dict) and str(addon.get('id')) in owned:
            rows += [row for row in _installers(addon) if fits(row)]
    if copy.extras:
        rows += (product.get('downloads') or {}).get('bonus_content') or []
    files = [{'link': str(item['downlink']), 'size': int(item.get('size') or 0)}
             for row in rows for item in row.get('files') or [] if item.get('downlink')]
    return files, _version(main)


def _owned_ids(user_id: int) -> set[str]:
    return set(db.session.execute(select(UserOwnedTitle.external_app_id).filter_by(
        user_id=user_id, store='gog')).scalars())


# -- what the admin asks for ---------------------------------------------------------

def _need_on() -> None:
    if not enabled():
        raise CopyError('GOG copies are off. Set ENABLE_GOG_COPIES=true.')


def _owned(user, product_id: str) -> UserOwnedTitle:
    row = db.session.execute(select(UserOwnedTitle).filter_by(
        user_id=user.id, store='gog', external_app_id=product_id)).scalars().first()
    if row is None:
        raise CopyError('This title is not in your GOG account.')
    return row


def offer(user, product_id: str) -> dict:
    """The systems and languages GOG has this title for."""
    _need_on()
    _owned(user, product_id)
    try:
        product = _product(product_id)
    except (requests.RequestException, ValueError) as exc:
        raise exc if isinstance(exc, CopyError) else CopyError('GOG could not be reached.') from None
    extras = (product.get('downloads') or {}).get('bonus_content') or []
    return {
        'title': str(product.get('title') or product_id),
        'installers': [{
            'system': row['os'], 'language': str(row.get('language') or ''),
            'language_name': str(row.get('language_full') or row.get('language') or ''),
            'version': row.get('version'), 'size': int(row.get('total_size') or 0),
        } for row in _installers(product)],
        'extras': len(extras), 'extras_size': sum(int(row.get('total_size') or 0) for row in extras),
    }


def ask(user, product_id: str, system: str, language: str, extras: bool) -> GogCopy:
    choice = offer(user, product_id)
    if not ready():
        raise CopyError(f'The folder {folder()} is not there or cannot be written to.')
    if not any(row['system'] == system and row['language'] == language for row in choice['installers']):
        raise CopyError('GOG does not offer that system and language.')
    db.session.rollback()  # the call above took a while; start from what is there now
    row = db.session.execute(select(GogCopy).filter_by(
        product_id=product_id, system=system, language=language)).scalars().first()
    if row is None:
        row = GogCopy(product_id=product_id, system=system, language=language,
                      title=choice['title'][:255], folder=_folder_name(choice['title'], product_id))
        db.session.add(row)
    elif row.status == 'downloading':
        raise CopyError('This one is being copied already.')
    row.owner_id, row.extras, row.status, row.error = user.id, bool(extras), 'waiting', None
    row.updated_at = datetime.now(timezone.utc)
    db.session.commit()
    return row


def again(copy_id: int) -> None:
    _need_on()
    done = db.session.execute(update(GogCopy).where(
        GogCopy.id == copy_id, GogCopy.status.in_(('failed', 'done'))).values(
        status='waiting', error=None, updated_at=datetime.now(timezone.utc)))
    db.session.commit()
    if not done.rowcount:
        raise CopyError('This one is on its way already.')


def forget(copy_id: int) -> bool:
    """Take a copy off the list and stop it. Finished files stay on disk."""
    row = db.session.get(GogCopy, copy_id)
    if row is None:
        return False
    busy = db.session.execute(select(GogCopy.id).filter_by(folder=row.folder, status='downloading')).first()
    if not busy:
        _drop_parts(folder() / row.folder)
    db.session.delete(row)
    db.session.commit()
    return True


def overview(user, search: str = '') -> dict:
    def shown(row: GogCopy) -> dict:
        return {
            'id': row.id, 'product_id': row.product_id, 'title': row.title, 'system': row.system,
            'language': row.language, 'extras': row.extras, 'status': row.status, 'error': row.error,
            'version': row.version, 'newer': row.newer, 'done_bytes': row.done_bytes,
            'total_bytes': row.total_bytes, 'folder': row.folder,
            'files': len(row.files or []), 'unchecked': sum(not item.get('md5') for item in row.files or []),
        }

    query = select(UserOwnedTitle).filter_by(user_id=user.id, store='gog').order_by(UserOwnedTitle.name)
    if search.strip():
        query = query.where(UserOwnedTitle.name.icontains(search.strip(), autoescape=True))
    titles = db.session.execute(query.limit(TITLES_SHOWN)).scalars().all() if enabled() else []
    return {
        'enabled': enabled(), 'folder': str(folder()), 'ready': ready(),
        'connected': _account(user.id) is not None,
        'free_bytes': shutil.disk_usage(folder()).free if ready() else None,
        'copies': [shown(row) for row in db.session.execute(select(GogCopy).order_by(GogCopy.title)).scalars()],
        'titles': [{'product_id': row.external_app_id, 'name': row.name or row.external_app_id} for row in titles],
    }


# -- files --------------------------------------------------------------------------

def _clean(name: str) -> str:
    name = re.sub(r'[\x00-\x1f\x7f<>:"/\\|?*]', '', name)
    return ' '.join(name.split()).strip(' .')[:150].strip(' .')


def _folder_name(title: str, product_id: str) -> str:
    """The title, or the title with GOG's number when another one has that folder."""
    name = _clean(title) or f'GOG {_clean(product_id)}'
    others = db.session.execute(select(GogCopy.folder).where(GogCopy.product_id != product_id)).scalars()
    if name.lower() in {other.lower() for other in others}:
        name = f'{name} ({_clean(product_id)})'
    return name


def _file_name(link: str) -> str:
    name = _clean(unquote(urlsplit(link).path).rsplit('/', 1)[-1])
    if not name or name.endswith('.part') or name == SUMS:
        raise CopyError('GOG sent a file without a usable name.')
    return name


SUMS = 'checksums.md5'


def _drop_parts(place: Path) -> None:
    try:
        for part in place.glob('*.part'):
            part.unlink(missing_ok=True)
    except OSError:
        pass


def _hash(path: Path, tick) -> hashlib._Hash:
    found = hashlib.md5(usedforsecurity=False)
    with open(path, 'rb') as handle:
        while chunk := handle.read(CHUNK):
            found.update(chunk)
            tick()
    return found


def _sum_for(link: str | None) -> tuple[str | None, int | None]:
    """(MD5, size) from GOG's own checksum file. Some extras have none."""
    if not link or not link.startswith('https://'):
        return None, None
    answer = _outbound('GET', link)
    if answer.status_code == 404:
        return None, None
    answer.raise_for_status()
    if b'<!' in answer.content:
        return None, None  # no document types: nothing GOG sends has one
    try:
        root = ElementTree.fromstring(answer.content)
        md5, size = (root.get('md5') or '').lower(), int(root.get('total_size') or 0)
    except (ElementTree.ParseError, ValueError):
        return None, None
    return (md5 if re.fullmatch(r'[0-9a-f]{32}', md5) else None), size or None


def _write_sums(place: Path, files: list[dict]) -> None:
    """``checksums.md5`` beside the files, in the form md5sum -c reads, older lines kept."""
    path, lines = place / SUMS, {}
    try:
        for line in path.read_text(encoding='utf-8').splitlines():
            md5, _, name = line.partition(' *')
            if name:
                lines[name] = md5
    except (OSError, UnicodeDecodeError):
        pass
    lines.update({item['name']: item['md5'] for item in files if item['md5']})
    if lines:
        part = place / f'{SUMS}.part'
        part.write_text(''.join(f'{lines[name]} *{name}\n' for name in sorted(lines)), encoding='utf-8')
        os.replace(part, path)


class _Progress:
    """Counts bytes, tells the page now and then, and notices when to stop."""

    def __init__(self, copy_id: int, stopping):
        self.copy_id, self.stopping, self.finished, self.current, self.told = copy_id, stopping, 0, 0, 0.0

    def __call__(self, current: int | None = None, *, now: bool = False) -> None:
        if current is not None:
            self.current = current
        if self.stopping():
            raise _Gone
        if not now and time.monotonic() - self.told < 2:
            return
        self.told = time.monotonic()
        self.save(done_bytes=self.finished + self.current)

    def save(self, **values) -> None:
        kept = db.session.execute(update(GogCopy).where(
            GogCopy.id == self.copy_id, GogCopy.status == 'downloading',
        ).values(updated_at=datetime.now(timezone.utc), **values))
        db.session.commit()
        if not kept.rowcount:
            raise _Gone


def _fetch(link: str, part: Path, size: int | None, md5: str | None, progress: _Progress) -> None:
    """Bring ``part`` to its full size and prove it, going on from what is there."""
    from oneirodex.utils.http_safe import safe_request
    from oneirodex.utils.security import validate_user_outbound_http_url

    if not link.startswith('https://'):
        raise CopyError('GOG sent a link without https.')
    have = part.stat().st_size if part.exists() else 0
    if size and have > size:
        part.unlink()
        have = 0
    if not size or have < size:
        with requests.Session() as session:
            headers = {'Accept-Encoding': 'identity', **({'Range': f'bytes={have}-'} if have else {})}
            with safe_request('GET', link, validator=validate_user_outbound_http_url, session=session,
                              headers=headers, stream=True, timeout=60) as answer:
                if have and answer.status_code != 206:
                    have = 0  # it does not go on from the middle, so start over
                if answer.status_code not in (200, 206):
                    raise requests.HTTPError(f'answered {answer.status_code}')
                with open(part, 'ab' if have else 'wb') as out:
                    for chunk in answer.iter_content(CHUNK):
                        out.write(chunk)
                        have += len(chunk)
                        if size and have > size:
                            break
                        progress(have)
                    out.flush()
                    os.fsync(out.fileno())
        if size and have < size:
            raise requests.ConnectionError('stopped early')
    if (size and have != size) or (md5 and _hash(part, progress).hexdigest() != md5):
        part.unlink()
        raise CopyError('A file did not match GOG’s checksum and was thrown away.')


def _one_file(file: dict, place: Path, token: str, progress: _Progress) -> dict:
    links = _json(file['link'], token)
    link = str(links.get('downlink') or '')
    name = _file_name(link)
    md5, size = _sum_for(links.get('checksum'))
    size = size or file['size'] or None
    target, part = place / name, place / f'{name}.part'
    if target.is_file() and (not size or target.stat().st_size == size) and (
            not md5 or _hash(target, progress).hexdigest() == md5):
        pass  # already here and right
    else:
        _fetch(link, part, size, md5, progress)
        os.replace(part, target)
    got = target.stat().st_size
    progress.finished += got
    progress(0, now=True)
    return {'name': name, 'size': got, 'md5': md5}


def _patiently(work, progress: _Progress, wait=time.sleep):
    """Try again after a lost connection; a new try also gets a fresh link."""
    for attempt in range(1, TRIES + 1):
        try:
            return work()
        except (requests.RequestException, CopyError) as exc:
            db.session.rollback()
            if attempt == TRIES or (isinstance(exc, CopyError) and 'checksum' not in str(exc)):
                raise
            for _ in range(5 * attempt):
                progress()
                wait(1)


def copy_one(copy_id: int, stopping=lambda: False) -> None:
    """Fetch every file of a claimed copy and settle its row."""
    row = db.session.get(GogCopy, copy_id)
    place, user_id, title = folder() / row.folder, row.owner_id, row.title
    progress = _Progress(copy_id, stopping)
    try:
        if not ready():
            raise CopyError(f'The folder {folder()} is not there or cannot be written to.')
        if user_id is None:
            raise CopyError('The member who asked for this copy is gone. Ask for it again.')
        files, version = _patiently(lambda: _wanted(_product(row.product_id), row, _owned_ids(user_id)), progress)
        total = sum(file['size'] for file in files)
        progress.save(total_bytes=total, done_bytes=0, version=version)
        place.mkdir(exist_ok=True)
        if place.is_symlink():
            raise CopyError('The folder of this title is a link.')
        waiting = sum(part.stat().st_size for part in place.iterdir() if part.is_file())
        if shutil.disk_usage(place).free < max(0, total - waiting) + SPARE_SPACE:
            raise CopyError('There is not enough free space for this.')
        done = [_patiently(lambda file=file: _one_file(file, place, _access(user_id), progress), progress)
                for file in files]
        _write_sums(place, done)
        progress.save(status='done', files=done, done_bytes=progress.finished, total_bytes=progress.finished,
                      newer=None, error=None, checked_at=datetime.now(timezone.utc))
        logger.info('[GOG COPIES] kept %s (%d files)', title, len(done))
    except _Gone:
        db.session.rollback()
        if db.session.get(GogCopy, copy_id) is None:
            _drop_parts(place)
    except (CopyError, requests.RequestException, OSError, ValueError, TypeError) as exc:
        db.session.rollback()
        if isinstance(exc, CopyError):
            said = str(exc)
        elif isinstance(exc, OSError) and not isinstance(exc, requests.RequestException):
            said = f'The file could not be written: {exc.strerror or type(exc).__name__}'
        else:
            # The message can hold a signed link.
            said = 'GOG could not be reached, or stopped answering. Try again later.'
        logger.warning('[GOG COPIES] %s failed: %s', title, type(exc).__name__)
        try:
            progress.save(status='failed', error=said[:300])
        except _Gone:
            pass


def claim() -> int | None:
    """The next copy to work on, marked as taken."""
    now = datetime.now(timezone.utc)
    row = db.session.execute(select(GogCopy).where(or_(
        GogCopy.status == 'waiting',
        (GogCopy.status == 'downloading') & (GogCopy.updated_at < now - STALE),
    )).order_by(GogCopy.updated_at).limit(1).with_for_update(skip_locked=True)).scalars().first()
    if row is not None:
        row.status, row.updated_at = 'downloading', now
    db.session.commit()
    return row.id if row is not None else None


def look_for_newer(stopping=lambda: False) -> None:
    """Once a day, note when GOG has another version of a finished copy. It is not fetched by itself."""
    due = datetime.now(timezone.utc) - CHECK_EVERY
    rows = db.session.execute(select(GogCopy.id).where(
        GogCopy.status == 'done', GogCopy.checked_at < due).limit(50)).scalars().all()
    for copy_id in rows:
        if stopping():
            return
        row = db.session.get(GogCopy, copy_id)
        if row is None:
            continue
        row.checked_at = datetime.now(timezone.utc)
        try:
            version = _version([item for item in _installers(_product(row.product_id))
                                if item['os'] == row.system and item.get('language') == row.language])
            row.newer = version if version and version != row.version else None
        except (requests.RequestException, ValueError):
            pass
        db.session.commit()


_worker = PeriodicWorker('oneirodex-gog-copies')


def start_gog_copies(app):
    """Background-worker entry point. No-op unless ENABLE_GOG_COPIES is on."""
    if not enabled():
        return None

    def run_once():
        try:
            with app.app_context():
                while not _worker.stopping and (copy_id := claim()) is not None:
                    copy_one(copy_id, lambda: _worker.stopping)
                look_for_newer(lambda: _worker.stopping)
        except Exception as exc:  # noqa: BLE001 -- the next round tries again
            logger.warning('[GOG COPIES] Could not run: %s', type(exc).__name__)

    return _worker.start(run_once, interval=15, delay=20)
