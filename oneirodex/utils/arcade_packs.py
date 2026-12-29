"""Cabinet packs: a ZIP with a ``description.yaml``, pictures, and often a 3D model of a cabinet.

Such packs name a ROM set and the parts of a cabinet. What the arcade has a
place for is taken over: art, colours, lamps, the picture style, a clip and the
model. Programs in a pack are never run. The pack's own files become the
member's arcade files.
"""
from __future__ import annotations

import os
import re
import zipfile
from io import BytesIO
from pathlib import Path

from oneirodex.models import Game
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import arcade_files
from oneirodex.utils.arcade_files import MAX_BYTES, ArcadeError

MAX_ENTRIES = 300
MAX_UNPACKED = 256 * 1024 * 1024
MAX_TEXT = 256 * 1024
MAX_FILES_TAKEN = 24
LAMPS = {'one-lamp': 'bulbs', 'two-lamps': 'bulbs', 'one-tube': 'tube', 'two-tubes': 'tube', 'none': 'off'}


def _lower(value):
    """The same tree with keys in small letters: packs write them either way."""
    if isinstance(value, dict):
        return {str(key).lower(): _lower(item) for key, item in value.items()}
    return [_lower(item) for item in value] if isinstance(value, list) else value


def _dict(value) -> dict:
    return value if isinstance(value, dict) else {}


def _color(raw) -> str | None:
    raw = _dict(raw)
    parts = [raw.get(key) for key in 'rgb']
    if any(isinstance(n, bool) or not isinstance(n, (int, float)) for n in parts):
        return None
    return '#' + ''.join(f'{int(min(255, max(0, n))):02x}' for n in parts)


class _Pack:
    def __init__(self, path: Path):
        try:
            self.zip = zipfile.ZipFile(path)
        except (OSError, zipfile.BadZipFile):
            raise ArcadeError('That is not a cabinet pack. Use its ZIP file') from None
        entries = [item for item in self.zip.infolist() if not item.is_dir()]
        if len(entries) > MAX_ENTRIES or sum(item.file_size for item in entries) > MAX_UNPACKED:
            raise ArcadeError('That cabinet pack is too large')
        self.entries = {item.filename.replace('\\', '/').lower(): item for item in entries}
        self.home = min((name for name in self.entries if name.rsplit('/', 1)[-1] in
                         ('description.yaml', 'description.yml')), key=len, default=None)
        if self.home is None:
            raise ArcadeError('There is no description.yaml in that ZIP, so it is not a cabinet pack')
        self.home, _, name = self.home.rpartition('/')
        self.about = self._read_about(name)

    def _read(self, item: zipfile.ZipInfo, most: int) -> bytes:
        if item.file_size > most:
            raise ArcadeError(f'{Path(item.filename).name} in the pack is too large')
        try:
            with self.zip.open(item) as handle:
                raw = handle.read(most + 1)
        except (OSError, RuntimeError, NotImplementedError, zipfile.BadZipFile, EOFError):
            raise ArcadeError('That cabinet pack is damaged or has a password') from None
        if len(raw) > most:
            raise ArcadeError('That cabinet pack is too large')
        return raw

    def _read_about(self, name: str) -> dict:
        import yaml

        raw = self._read(self.entries[f'{self.home}/{name}' if self.home else name], MAX_TEXT)
        try:
            about = yaml.safe_load(raw.decode('utf-8-sig', 'replace').replace('\t', '  '))
        except (yaml.YAMLError, RecursionError):
            raise ArcadeError('The description.yaml of that pack could not be read') from None
        if not isinstance(about, dict):
            raise ArcadeError('The description.yaml of that pack is empty')
        return _lower(about)

    def file(self, name) -> tuple[str, bytes] | None:
        if not isinstance(name, str) or not name.strip():
            return None
        wanted = name.strip().replace('\\', '/').lower().removeprefix('./')
        item = self.entries.get(f'{self.home}/{wanted}' if self.home else wanted)
        return (Path(item.filename).name, self._read(item, MAX_BYTES)) if item else None


def _flipped(raw: bytes, art: dict) -> bytes:
    if not (art.get('invertx') is True or art.get('inverty') is True):
        return raw
    from PIL import Image, ImageOps

    try:
        with Image.open(BytesIO(raw), formats=('PNG', 'JPEG', 'WEBP')) as picture:
            if picture.width * picture.height > arcade_files.MAX_PIXELS:
                raise ArcadeError('A picture in the pack is too large')
            made = ImageOps.mirror(picture) if art.get('invertx') is True else picture
            made = ImageOps.flip(made) if art.get('inverty') is True else made
            out = BytesIO()
            made.convert('RGBA').save(out, 'PNG')
            return out.getvalue()
    except (OSError, SyntaxError, Image.DecompressionBombError):
        return raw


def _game(user, rom) -> str | None:
    """The member's own copy of the set the pack is for."""
    from oneirodex.utils.arcade_rooms import cabinet_games
    from oneirodex.utils.arcade_sets import game_set_path

    stem = os.path.splitext(str(rom or '').replace('\\', '/').rsplit('/', 1)[-1])[0].lower()
    if not re.fullmatch(r'[a-z0-9_.-]{1,64}', stem):
        return None
    found = db.session.execute(cabinet_games(user, 'arcade').with_only_columns(Game.uuid, Game.full_disk_path)
                               .where(Game.full_disk_path.icontains(stem, autoescape=True)).limit(200)).all()
    for uuid, path in found:
        held = game_set_path(path)
        if held and os.path.splitext(os.path.basename(held))[0].lower() == stem:
            return uuid
    return None


def open_pack(user, path: Path) -> dict:
    """The cabinet a pack describes, ready to be put on a spot, and what could not be taken over."""
    from oneirodex.utils.arcade_rooms import game_cards

    pack = _Pack(path)
    about = pack.about
    title = ' '.join(str(about.get('name') or 'Cabinet').split())[:60]
    notes: list[str] = []
    taken: dict[tuple, int] = {}

    def take(name, what: str, kind: str, art: dict | None = None) -> int | None:
        found = pack.file(name)
        if found is None:
            if name:
                notes.append(f'{name} is not in the pack.')
            return None
        flip = (bool(_dict(art).get('invertx')), bool(_dict(art).get('inverty')))
        key = (found[0].lower(), *flip)
        if key not in taken:
            if len(taken) >= MAX_FILES_TAKEN:
                return None
            raw = _flipped(found[1], _dict(art))
            try:
                if arcade_files.kind_of(raw) != kind:
                    raise ArcadeError('it is of another kind')
                taken[key] = arcade_files.add(user, f'{title} {what}.{found[0].rsplit(".", 1)[-1]}', raw)['id']
            except ArcadeError as error:
                notes.append(f'{found[0]} was left out: {error}.')
                return None
        return taken[key]

    cabinet: dict = {}
    crt = _dict(about.get('crt'))
    model = _dict(about.get('model'))
    if number := take(model.get('file'), 'model', 'model'):
        cabinet['model'] = number
    elif model.get('style'):
        notes.append('The pack uses the model of another cabinet, so it gets a shape of the arcade.')
    if str(crt.get('orientation') or 'vertical').lower() == 'vertical':
        cabinet['shape'] = 'vertical'
    shader = str(_dict(crt.get('screen')).get('shader') or '').lower()
    cabinet['picture'] = ('worn' if 'damage' in shader else 'lcd' if 'lcd' in shader
                          else 'tube' if 'crt' in shader else 'clean')
    material = str(about.get('material') or '').lower()
    if 'wood' in material:
        cabinet['finish'] = 'wood'
    elif 'metal' in material or 'chrome' in material:
        cabinet['finish'] = 'metal'
    if color := _color(about.get('color')):
        cabinet['color'] = color

    own = []
    parts = about.get('parts')
    for part in (parts if isinstance(parts, list) else [])[:64]:
        part = _dict(part)
        name = str(part.get('name') or '')[:64]
        kind = str(part.get('type') or 'normal').lower()
        art = _dict(part.get('art'))
        color = _color(part.get('color'))
        picture = take(art.get('file'), name or kind, 'picture', art) if art.get('file') else None
        if kind == 'marquee' or name.lower() == 'marquee':
            lamp = LAMPS.get(str(_dict(part.get('marquee')).get('illuminationtype') or 'one-lamp').lower())
            if lamp:
                cabinet['marquee'] = lamp
            if picture:
                cabinet['marquee_art'] = picture
        elif (kind == 'bezel' or name.lower() == 'bezel') and picture:
            cabinet['bezel'] = picture
        elif picture and name.lower() in ('left', 'right', 'side', 'sides'):
            cabinet.setdefault('side', picture)
        if name and (picture or color):
            own.append({'name': name, **({'file': picture} if picture else {}), **({'color': color} if color else {})})
    if 'model' in cabinet and own:
        cabinet['parts'] = own[:32]
    if number := take(_dict(about.get('video')).get('file'), 'clip', 'clip'):
        cabinet['clip'] = number
    if about.get('agebasic') or about.get('controlmap') or about.get('control-map'):
        notes.append('Programs and button maps of the pack are left out. The arcade has its own rules and buttons.')

    uuid = _game(user, about.get('rom'))
    if uuid is None:
        notes.append(f'The set {str(about.get("rom") or "it is made for")[:60]} is not in your libraries. '
                     'Choose the game yourself.')
    return {'name': title, 'cabinet': {**cabinet, 'games': list(game_cards(user, [uuid] if uuid else []).values())},
            'notes': notes[:12]}
