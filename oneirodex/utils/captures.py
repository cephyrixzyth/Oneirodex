"""Screenshots and clips from a folder, matched to the game and the play session.

Files already there are only read; the browser players may add one. Inside it, a folder named after a member holds that
member's own captures, ``shared`` holds the household's, and anything else is
shown to admins until they share it. Which game a file belongs to is taken from
its Steam folder, its name or the folder it is in, and failing those from what
its owner was playing at that moment.
"""
from __future__ import annotations

import logging
import os
import re
import shutil
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import and_, delete, func, or_, select, text
from sqlalchemy.exc import IntegrityError

from oneirodex.models import Game, GameCapture, PlaySession, User
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.periodic_worker import PeriodicWorker
from oneirodex.utils.title_grouping import normalize_title

logger = logging.getLogger(__name__)

IMAGES = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
          '.gif': 'image/gif'}
CLIPS = {'.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
         '.mkv': 'video/x-matroska'}
SHARED_FOLDER = 'shared'
#: Folders other programs keep small copies in.
SKIP_FOLDERS = {'thumbnails', 'thumbs', '@eadir', '#recycle', '$recycle.bin'}
#: What a browser player may hand over: name ending -> the bytes such a file starts with, and where.
KEPT = {'.webm': (0, b'\x1a\x45\xdf\xa3'), '.mp4': (4, b'ftyp'), '.png': (0, b'\x89PNG\r\n\x1a\n')}
MAX_KEPT_BYTES = 100 * 1024 * 1024
#: Room that has to stay free on the drive after keeping one.
KEEP_FREE_BYTES = 1024 ** 3
MAX_DEPTH = 8
MAX_FILES = 200_000
PAGE = 60
POLL_SECONDS = 600
THUMB_WIDTH = 480
#: A capture this long before or after a session still belongs to it.
SESSION_SLACK = timedelta(minutes=2)
_LOCK = 0x6F64_6361  # any fixed number; only this module uses it


class CaptureError(ValueError):
    pass


def captures_folder() -> Path:
    return Path((os.getenv('CAPTURES_DIR') or '/captures').strip())


def is_set_up() -> bool:
    return captures_folder().is_dir()


# -- what a file name says ----------------------------------------------------

_LONG = re.compile(r'(?<!\d)(20\d\d)[-._ ]?(\d\d)[-._ ]?(\d\d)[-_. T]*(\d\d)[-._ :h]?(\d\d)[-._ :m]?(\d\d)', re.I)
_US = re.compile(r'(?<!\d)(\d{1,2})_(\d{1,2})_(20\d\d) (\d{1,2})_(\d\d)_(\d\d) ([AP])M', re.I)
_SHORT = re.compile(r'(?<!\d)(\d\d)(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)(?!\d)')
_TAGS = re.compile(r'\s*[(\[][^)\]]*[)\]]')
_WORDS = re.compile(r'\b(screen ?shots?|captures?|clips?|dvr)\b\s*$', re.I)


def _moment(match: re.Match, style: str) -> datetime | None:
    parts = match.groups()
    try:
        if style == 'us':
            month, day, year, hour, minute, second = map(int, parts[:6])
            hour = hour % 12 + (12 if parts[6].upper() == 'P' else 0)
        else:
            year, month, day, hour, minute, second = map(int, parts)
            year += 2000 if style == 'short' else 0
        # Programs write the clock on the wall, so read it on the server's clock.
        return datetime(year, month, day, hour, minute, second).astimezone(timezone.utc)
    except (ValueError, OverflowError, OSError):
        return None


def read_name(stem: str) -> tuple[str, datetime | None]:
    """(what stands before the date, when) from a file name without its ending."""
    for style, pattern in (('long', _LONG), ('us', _US), ('short', _SHORT)):
        for match in pattern.finditer(stem):
            when = _moment(match, style)
            if when:
                return stem[:match.start()], when
    return stem, None


def _title(value: str) -> str:
    return normalize_title(_WORDS.sub('', _TAGS.sub('', value).strip(' -_.')))


@dataclass
class Found:
    path: str
    kind: str
    size: int
    modified: int
    taken_at: datetime


def look(root: Path) -> dict[str, Found]:
    """Every capture below ``root``. Links are not followed."""
    found: dict[str, Found] = {}
    base = str(root).rstrip(os.sep)
    for here, folders, names in os.walk(base, followlinks=False):
        depth = here[len(base):].count(os.sep)
        folders[:] = [] if depth >= MAX_DEPTH else sorted(
            name for name in folders if not name.startswith('.') and name.lower() not in SKIP_FOLDERS)
        for name in names:
            stem, ending = os.path.splitext(name)
            kind = 'image' if ending.lower() in IMAGES else 'clip' if ending.lower() in CLIPS else None
            if kind is None or name.startswith('.'):
                continue
            full = os.path.join(here, name)
            try:
                stat = os.lstat(full)
                path = os.path.relpath(full, base).replace(os.sep, '/')
                path.encode('utf-8')
            except (OSError, UnicodeEncodeError):
                continue
            if not os.path.isfile(full) or os.path.islink(full) or not stat.st_size or len(path) > 1024:
                continue
            when = read_name(stem)[1] or datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc)
            found[path] = Found(path, kind, stat.st_size, stat.st_mtime_ns, when)
            if len(found) >= MAX_FILES:
                return found
    return found


# -- which game ----------------------------------------------------------------

class Matcher:
    """Answers "which game?" for many files after reading the library once."""

    def __init__(self):
        self.by_title: dict[str, set[str]] = defaultdict(set)
        self.by_steam: dict[int, set[str]] = defaultdict(set)
        for uuid, name, disk_path, steam in db.session.execute(
                select(Game.uuid, Game.name, Game.full_disk_path, Game.steam_app_id)):
            folder = os.path.basename((disk_path or '').rstrip('/\\'))
            for value in {name or '', folder, os.path.splitext(folder)[0]}:
                key = _title(value)
                if key:
                    self.by_title[key].add(uuid)
            if steam:
                self.by_steam[steam].add(uuid)

    def candidates(self, path: str, *, first_is_member: bool = False) -> tuple[set[str], str]:
        *folders, name = path.split('/')
        for at, folder in enumerate(folders[1:], start=1):
            if folder.lower() == 'screenshots' and folders[at - 1].isdigit() and len(folders[at - 1]) < 10:
                games = self.by_steam.get(int(folders[at - 1]))
                if games:
                    return games, 'steam'
        before = read_name(os.path.splitext(name)[0])[0]
        # A member's own folder says whose it is, not which game, even if a game is called that.
        for value in [before, *reversed(folders[1:] if first_is_member else folders)]:
            games = self.by_title.get(_title(value))
            if games:
                return games, 'name'
        return set(), ''


def _session(owner_id: int | None, when: datetime, games: set[str]) -> PlaySession | None:
    """The one game this member was playing then, among ``games`` if any are given."""
    if owner_id is None:
        return None
    naive = when.astimezone(timezone.utc).replace(tzinfo=None)
    query = select(PlaySession).where(
        PlaySession.user_id == owner_id, PlaySession.started_at <= naive + SESSION_SLACK,
        func.coalesce(PlaySession.ended_at, PlaySession.last_heartbeat_at) >= naive - SESSION_SLACK)
    if games:
        query = query.where(PlaySession.game_uuid.in_(games))
    rows = db.session.execute(query.order_by(PlaySession.started_at.desc()).limit(20)).scalars().all()
    return rows[0] if len({row.game_uuid for row in rows}) == 1 else None


def _match(row: GameCapture, matcher: Matcher) -> None:
    games, how = matcher.candidates(row.path, first_is_member=row.owner_id is not None or row.path.lower().startswith(f'{SHARED_FOLDER}/'))
    session = _session(row.owner_id, row.taken_at, games)
    row.session_id = session.id if session else None
    if session:
        row.game_uuid, row.matched_by = session.game_uuid, how or 'session'
    elif len(games) == 1:
        row.game_uuid, row.matched_by = next(iter(games)), how
    else:
        # Two games by that name and no session to tell them apart: say so rather than guess.
        row.game_uuid, row.matched_by = None, None


def _owner(path: str, members: dict[str, int]) -> int | None:
    first, _, rest = path.partition('/')
    return members.get(first.lower()) if rest and first.lower() != SHARED_FOLDER else None


_last_state: tuple | None = None


def _something_new() -> bool:
    """Whether games or play sessions changed since the last round, so no answer may now be one."""
    global _last_state

    state = tuple(db.session.execute(select(
        select(func.count(Game.id)).scalar_subquery(), select(func.max(Game.id)).scalar_subquery(),
        select(func.max(PlaySession.id)).scalar_subquery(),
        select(func.max(PlaySession.last_heartbeat_at)).scalar_subquery())).one())
    changed, _last_state = state != _last_state, state
    return changed


def refresh(root: Path | None = None) -> dict | None:
    """Bring the list in line with the folder. None when another process is at it.

    A folder that is gone or empty changes nothing: a share that did not mount
    looks exactly like that, and what members chose by hand would be lost.
    """
    root = root or captures_folder()
    if not root.is_dir():
        return {'files': 0, 'added': 0, 'removed': 0}
    if not db.session.execute(text('SELECT pg_try_advisory_xact_lock(:key)'), {'key': _LOCK}).scalar():
        db.session.rollback()
        return None
    found = look(root)
    if not found:
        db.session.rollback()
        return {'files': 0, 'added': 0, 'removed': 0}
    members = {name.lower(): number for number, name in db.session.execute(select(User.id, User.name))}
    held = {row.path: row for row in db.session.execute(select(GameCapture)).scalars()}
    matcher = Matcher()
    again = _something_new()
    added = 0
    for path, file in found.items():
        row, owner = held.get(path), _owner(path, members)
        if row is None:
            row = GameCapture(path=path, owner_id=owner, shared=path.lower().startswith(f'{SHARED_FOLDER}/'))
            db.session.add(row)
            added += 1
            changed = True
        else:
            changed = row.modified != file.modified or (owner is not None and row.owner_id != owner)
            if owner is not None:
                row.owner_id = owner
        if changed:
            row.kind, row.size, row.modified, row.taken_at = file.kind, file.size, file.modified, file.taken_at
        # A game added since, or a session that came in later, may answer it now.
        if row.matched_by != 'hand' and (changed or (again and row.game_uuid is None)):
            _match(row, matcher)
    gone = [row.id for path, row in held.items() if path not in found]
    for start in range(0, len(gone), 1000):
        db.session.execute(delete(GameCapture).where(GameCapture.id.in_(gone[start:start + 1000])))
    db.session.commit()
    _drop_thumbs(gone)
    return {'files': len(found), 'added': added, 'removed': len(gone)}


# -- what a member sees ---------------------------------------------------------

def _is_admin(user) -> bool:
    return getattr(user, 'role', None) == 'admin'


def _seen(user, query):
    """Limit ``query`` over GameCapture to what ``user`` may see."""
    from oneirodex.utils.library_acl import apply_game_access_filters

    allowed = apply_game_access_filters(select(Game.uuid), user)
    shared = and_(GameCapture.shared.is_(True), GameCapture.game_uuid.in_(allowed))
    if getattr(user, 'role', None) != 'child':
        # With no game to judge it by, a shared capture is kept from children.
        shared = or_(shared, and_(GameCapture.shared.is_(True), GameCapture.game_uuid.is_(None)))
    rules = [GameCapture.owner_id == user.id, shared]
    if _is_admin(user):
        rules.append(GameCapture.owner_id.is_(None))
    return query.where(or_(*rules))


def find(user, capture_id: int) -> GameCapture:
    row = db.session.execute(_seen(user, select(GameCapture).where(GameCapture.id == capture_id))).scalars().first()
    if row is None:
        raise LookupError('Capture not found')
    return row


def may_change(user, row: GameCapture) -> bool:
    return row.owner_id == user.id or (row.owner_id is None and _is_admin(user))


def _payload(user, rows: list[GameCapture]) -> list[dict]:
    games = dict(db.session.execute(select(Game.uuid, Game.name).where(
        Game.uuid.in_({row.game_uuid for row in rows if row.game_uuid}))).all()) if rows else {}
    owners = dict(db.session.execute(select(User.id, User.name).where(
        User.id.in_({row.owner_id for row in rows if row.owner_id}))).all()) if rows else {}
    return [{
        'id': row.id, 'kind': row.kind, 'name': row.path.rsplit('/', 1)[-1], 'size': row.size,
        'taken_at': row.taken_at.isoformat(), 'shared': row.shared, 'matched_by': row.matched_by,
        'in_session': row.session_id is not None, 'can_change': may_change(user, row),
        'owner': None if row.owner_id is None else {'id': row.owner_id, 'name': owners.get(row.owner_id)},
        'mine': row.owner_id == user.id,
        'game': {'uuid': row.game_uuid, 'name': games[row.game_uuid]} if row.game_uuid in games else None,
    } for row in rows]


def listing(user, *, game_uuid: str | None = None, kind: str | None = None, only: str | None = None,
            page: int = 1) -> dict:
    """``only``: ``mine``, ``unmatched``, or None for everything the member may see."""
    query = _seen(user, select(GameCapture))
    if game_uuid:
        query = query.where(GameCapture.game_uuid == game_uuid)
    if kind in ('image', 'clip'):
        query = query.where(GameCapture.kind == kind)
    if only == 'mine':
        query = query.where(GameCapture.owner_id == user.id)
    elif only == 'unmatched':
        query = query.where(GameCapture.game_uuid.is_(None))
    rows = db.session.execute(query.order_by(GameCapture.taken_at.desc(), GameCapture.id.desc())
                              .offset((max(1, page) - 1) * PAGE).limit(PAGE + 1)).scalars().all()
    return {'captures': _payload(user, rows[:PAGE]), 'more': len(rows) > PAGE, 'set_up': is_set_up()}


def clips_with_system(user, most: int) -> list[dict]:
    """The newest clips this member may see, each with the system of its game."""
    from oneirodex.models import Library

    rows = db.session.execute(
        _seen(user, select(GameCapture.id, Game.name, Library.platform)
              .outerjoin(Game, Game.uuid == GameCapture.game_uuid)
              .outerjoin(Library, Library.uuid == Game.library_uuid))
        .where(GameCapture.kind == 'clip').order_by(GameCapture.taken_at.desc(), GameCapture.id.desc()).limit(most)
    ).all()
    return [{'url': f'/api/captures/{capture_id}/file', 'title': name or 'Clip',
             'system': getattr(platform, 'value', None)} for capture_id, name, platform in rows]


def games_with_captures(user) -> list[dict]:
    rows = db.session.execute(
        _seen(user, select(Game.uuid, Game.name, func.count(GameCapture.id).label('captures'))
              .select_from(GameCapture).join(Game, Game.uuid == GameCapture.game_uuid))
        .group_by(Game.uuid, Game.name).order_by(func.lower(Game.name))).all()
    return [{'uuid': row.uuid, 'name': row.name, 'captures': row.captures} for row in rows]


def change(user, row: GameCapture, body: dict) -> dict:
    if not may_change(user, row):
        raise CaptureError('Only the member it belongs to can change this')
    if 'shared' in body:
        if not isinstance(body['shared'], bool):
            raise CaptureError('shared is true or false')
        row.shared = body['shared']
    if 'game_uuid' in body:
        from oneirodex.utils.library_acl import apply_game_access_filters

        wanted = body['game_uuid']
        if wanted is not None:
            wanted = db.session.execute(apply_game_access_filters(
                select(Game.uuid).where(Game.uuid == str(wanted)), user)).scalar()
            if wanted is None:
                raise CaptureError('That game is not in the library')
        row.game_uuid, row.matched_by = wanted, 'hand'
        session = _session(row.owner_id, row.taken_at, {wanted}) if wanted else None
        row.session_id = session.id if session else None
    db.session.commit()
    return _payload(user, [row])[0]


def can_keep(user) -> bool:
    """Whether a browser player may add to the folder: only when it was mounted writable."""
    return is_set_up() and os.access(captures_folder(), os.W_OK) and _member_folder(user) is not None


def _member_folder(user) -> Path | None:
    name = str(user.name or '')
    if not name or name.startswith('.') or name != name.strip(' .') or re.search(r'[/\\:*?"<>|\x00-\x1f]', name) \
            or name.lower() == SHARED_FOLDER or name.lower() in SKIP_FOLDERS:
        return None
    root = captures_folder()
    try:
        # A share made on Windows may spell it differently; the owner is found either way.
        for entry in root.iterdir():
            if entry.name.lower() == name.lower() and entry.is_dir() and not entry.is_symlink():
                return entry
    except OSError:
        return None
    return root / name


def keep(user, game: Game, data: bytes) -> dict:
    """Write a clip or picture from the browser player into the member's own folder."""
    ending = next((end for end, (at, start) in KEPT.items() if data[at:at + len(start)] == start), None)
    if ending is None:
        raise CaptureError('Send a WebM or MP4 clip, or a PNG picture')
    folder = _member_folder(user) if can_keep(user) else None
    if folder is None:
        raise CaptureError('The captures folder cannot be written to')
    now = datetime.now(timezone.utc).replace(microsecond=0)
    title = re.sub(r'[/\\:*?"<>|\x00-\x1f]', ' ', game.name or 'Game')
    title = re.sub(r'\s+', ' ', title).strip(' .')[:80].strip(' .') or 'Game'
    stem = f'{title} {now.astimezone():%Y-%m-%d %H-%M-%S}'
    try:
        if shutil.disk_usage(captures_folder()).free < len(data) + KEEP_FREE_BYTES:
            raise CaptureError('The captures drive is nearly full')
        folder.mkdir(exist_ok=True)
        for number in range(1, 100):
            target = folder / f'{stem}{f" {number}" if number > 1 else ""}{ending}'
            try:
                with target.open('xb') as out:
                    out.write(data)
                break
            except FileExistsError:
                continue
        else:
            raise CaptureError('Try again in a moment')
    except OSError as exc:
        logger.warning('A capture could not be written: %s', exc)
        raise CaptureError('The captures folder cannot be written to') from None
    stat = target.stat()
    session = _session(user.id, now, {game.uuid})
    path = f'{folder.name}/{target.name}'
    row = GameCapture(path=path, kind='clip' if ending in CLIPS else 'image',
                      size=stat.st_size, modified=stat.st_mtime_ns, taken_at=now, owner_id=user.id, shared=False,
                      game_uuid=game.uuid, session_id=session.id if session else None, matched_by='hand')
    db.session.add(row)
    try:
        db.session.commit()
    except IntegrityError:
        # The ten-minute look through the folder listed it first.
        db.session.rollback()
        row = db.session.execute(select(GameCapture).where(GameCapture.path == path)).scalar_one()
        row.game_uuid, row.matched_by = game.uuid, 'hand'
        db.session.commit()
    return _payload(user, [row])[0]


def summary() -> dict:
    total, unmatched, nobody = db.session.execute(select(
        func.count(GameCapture.id), func.count(GameCapture.id).filter(GameCapture.game_uuid.is_(None)),
        func.count(GameCapture.id).filter(GameCapture.owner_id.is_(None), GameCapture.shared.is_(False)))).one()
    return {'set_up': is_set_up(), 'folder': str(captures_folder()), 'captures': total, 'unmatched': unmatched,
            'admins_only': nobody}


# -- the files -------------------------------------------------------------------

def file_of(row: GameCapture) -> tuple[Path, str]:
    """The file and its media type, if it is still a plain file inside the folder."""
    root = Path(os.path.realpath(captures_folder()))
    path = Path(os.path.realpath(root / row.path))
    media = {**IMAGES, **CLIPS}.get(path.suffix.lower())
    if root not in path.parents or not path.is_file() or not media:
        raise LookupError('The file is no longer in the captures folder')
    return path, media


def _thumbs() -> Path:
    from oneirodex.utils.library_paths import PACKAGE_ROOT, library_dir

    return Path(library_dir(PACKAGE_ROOT)) / 'capture_thumbs'


def thumb_of(row: GameCapture) -> Path:
    """A small JPEG of an image, made the first time it is asked for."""
    if row.kind != 'image':
        raise LookupError('Only pictures have a small copy')
    target = _thumbs() / f'{row.id}-{row.modified}.jpg'
    if target.is_file():
        return target
    from PIL import Image, ImageOps

    source, _media = file_of(row)
    try:
        with Image.open(source, formats=('PNG', 'JPEG', 'WEBP', 'GIF')) as picture:
            picture.draft('RGB', (THUMB_WIDTH * 2, THUMB_WIDTH * 2))
            small = ImageOps.exif_transpose(picture).convert('RGB')
            small.thumbnail((THUMB_WIDTH, THUMB_WIDTH * 2))
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        raise LookupError('This picture cannot be read') from None
    target.parent.mkdir(parents=True, exist_ok=True)
    _drop_thumbs([row.id])
    part = target.with_name(f'{target.name}.{os.getpid()}.part')
    small.save(part, 'JPEG', quality=82)
    os.replace(part, target)
    return target


def _drop_thumbs(ids) -> None:
    wanted = {str(number) for number in ids}
    if not wanted:
        return
    try:
        for entry in os.scandir(_thumbs()):
            if entry.name.split('-', 1)[0] in wanted:
                os.unlink(entry.path)
    except OSError:
        pass


_worker = PeriodicWorker('oneirodex-captures')


def start_captures_reader(app):
    def run_once():
        try:
            with app.app_context():
                if is_set_up():
                    refresh()
        except Exception as exc:  # noqa: BLE001 -- the next round tries again
            logger.warning('Could not read the captures folder: %s', type(exc).__name__)

    return _worker.start(run_once, interval=POLL_SECONDS, delay=45)
