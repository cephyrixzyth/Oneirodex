"""A member's own arcade: which rooms there are, which cabinets stand in them, and filling free spots."""
from __future__ import annotations

import re

from sqlalchemy import func, select

from oneirodex.models import ArcadeFile, ArcadeLayout, ArcadeRoom, Game, GameGuide, Library
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.arcade_files import ArcadeError
from oneirodex.utils.arcade_sets import ARCADE_CORES, ARCADE_PLATFORMS, DISC_CORES
from oneirodex.utils.library_acl import apply_game_access_filters

SPOTS = 24
MAX_ROOMS = 60
MAX_FLOOR = 9
MAX_GAMES = 12
MAX_LEFT_OUT = 5000
MAX_LAYOUTS = 60
ROOM_KINDS = ('hall', 'den')
PAPERS = ('wall', 'floor', 'ceiling')

#: What can be chosen for a cabinet. '' everywhere means: follows from the game.
CHOICES = {
    'shape': ('upright', 'vertical', 'cocktail', 'dome', 'wide'),
    'style': ('plain', 'stripes', 'burst', 'grid', 'waves', 'stars', 'checks', 'bolts'),
    'finish': ('painted', 'wood', 'metal', 'worn'),
    'glass': ('clear', 'scratched', 'none'),
    'marquee': ('tube', 'bulbs', 'neon', 'tired', 'off'),
    'picture': ('clean', 'tube', 'mask', 'lcd', 'worn', 'projector'),
    'panel': ('six', 'four', 'two', 'one', 'twin'),
}
COLORS = ('color', 'color2')
#: Which file goes where, and what kind it has to be.
ART = {'side': 'picture', 'marquee_art': 'picture', 'bezel': 'picture', 'clip': 'clip', 'sound': 'sound'}
LOOKS = ('neon', 'midnight', 'ocean', 'sunset', 'classic', 'space', 'home')
FILLS = ('', 'all', 'arcade', 'console')
#: The engine's buttons a cabinet button can send: B, Y, A, X, L, R, L2, R2. -1 is a dead button.
ENGINE_BUTTONS = (-1, 0, 1, 8, 9, 10, 11, 12, 13)

_COLOR = re.compile(r'#[0-9a-f]{6}')


class Changed(Exception):
    """Somebody (another device) changed the room first."""


def cabinet_platforms(kind: str) -> list:
    from oneirodex.platform import LibraryPlatform
    from oneirodex.utils.emulatorjs import EJS_CORE_BY_PLATFORM

    consoles = [key for key in (*EJS_CORE_BY_PLATFORM, *DISC_CORES) if key not in ARCADE_PLATFORMS]
    keys = {'arcade': list(ARCADE_PLATFORMS), 'console': consoles}.get(kind)
    return [LibraryPlatform[key] for key in (keys or [*ARCADE_PLATFORMS, *consoles])]


def cabinet_games(user, kind: str = 'all'):
    """Every game that can run on a cabinet and that this member may see."""
    query = (
        select(Game).join(Library, Library.uuid == Game.library_uuid)
        .where(Library.platform.in_(cabinet_platforms(kind)), Game.full_disk_path.isnot(None))
    )
    return apply_game_access_filters(query, user)


# -- checking what was sent -------------------------------------------------

def _whole(value, low: int, high: int, what: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
        raise ArcadeError(f'{what} is a number from {low} to {high}')
    return value


def _name(value) -> str:
    name = ' '.join(str(value or '').split())[:40]
    if not name:
        raise ArcadeError('Give the room a name')
    return name


def _games_of(raw) -> list[dict]:
    if not isinstance(raw, list) or not 1 <= len(raw) <= MAX_GAMES:
        raise ArcadeError(f'A cabinet holds 1 to {MAX_GAMES} games')
    games = {}
    for item in raw:
        if not isinstance(item, dict) or not isinstance(item.get('uuid'), str):
            raise ArcadeError('Unknown game')
        core = item.get('core') or ''
        if core and core not in ARCADE_CORES:
            raise ArcadeError('Unknown engine')
        games.setdefault(item['uuid'], {'uuid': item['uuid'], **({'core': core} if core else {})})
    return list(games.values())


def _cabinet(raw) -> dict:
    if not isinstance(raw, dict):
        raise ArcadeError('Unknown cabinet')
    kept = {'spot': _whole(raw.get('spot'), 0, SPOTS - 1, 'A spot'), 'games': _games_of(raw.get('games'))}
    if raw.get('number') is not None:
        kept['number'] = _whole(raw['number'], 1, 9999, 'A cabinet number')
    for key, allowed in CHOICES.items():
        value = raw.get(key) or ''
        if value and value not in allowed:
            raise ArcadeError(f'Unknown {key}')
        if value:
            kept[key] = value
    for key in COLORS:
        value = str(raw.get(key) or '').lower()
        if value and not _COLOR.fullmatch(value):
            raise ArcadeError('A color looks like #ff8800')
        if value:
            kept[key] = value
    for key in ART:
        if raw.get(key):
            kept[key] = _whole(raw[key], 1, 2**31 - 1, 'A file')
    if raw.get('four_way') is True:
        kept['four_way'] = True
    buttons = raw.get('buttons')
    if buttons:
        if not isinstance(buttons, list) or len(buttons) != 6 or any(b not in ENGINE_BUTTONS for b in buttons):
            raise ArcadeError('Unknown button layout')
        kept['buttons'] = [int(button) for button in buttons]
    return kept


def _cabinets(user, raw, before: list[dict]) -> list[dict]:
    if not isinstance(raw, list) or len(raw) > SPOTS:
        raise ArcadeError(f'A room holds at most {SPOTS} cabinets')
    cabinets = sorted((_cabinet(item) for item in raw), key=lambda item: item['spot'])
    if len({item['spot'] for item in cabinets}) != len(cabinets):
        raise ArcadeError('Two cabinets cannot stand on one spot')
    _may_have(user, {game['uuid'] for cabinet in cabinets for game in cabinet['games']},
              {game['uuid'] for cabinet in before for game in cabinet['games']})
    ids = {cabinet[key]: kind for cabinet in cabinets for key, kind in ART.items() if key in cabinet}
    kinds = _file_kinds(user, ids)
    if any(cabinet[key] in kinds and kinds[cabinet[key]] != kind
           for cabinet in cabinets for key, kind in ART.items() if key in cabinet):
        raise ArcadeError('That file is of another kind')
    # A file that is gone just leaves the cabinet.
    return [{key: value for key, value in cabinet.items() if key not in ART or value in kinds}
            for cabinet in cabinets]


def _may_have(user, wanted: set[str], known: set[str]) -> None:
    """A game that is already there may stay, also one the member no longer sees."""
    wanted = wanted - known
    if wanted - set(db.session.execute(cabinet_games(user).with_only_columns(Game.uuid)
                                       .where(Game.uuid.in_(wanted))).scalars() if wanted else ()):
        raise ArcadeError('That game does not run on a cabinet')


def _things(user, raw, before: list[dict]) -> list[dict]:
    from oneirodex.utils import arcade_things

    things = arcade_things.clean(raw)
    # A book is about any game the member sees; it is checked by its guide.
    _may_have(user, {thing['game']['uuid'] for thing in things if 'game' in thing and thing['kind'] != 'book'},
              {thing['game']['uuid'] for thing in before if 'game' in thing})
    books = {thing['guide']: thing['game']['uuid'] for thing in things
             if thing['kind'] == 'book' and thing.get('guide')}
    guides = dict(db.session.execute(select(GameGuide.id, GameGuide.game_uuid).where(
        GameGuide.id.in_(books))).all()) if books else {}
    kinds = _file_kinds(user, [thing['file'] for thing in things if 'file' in thing])
    kept = []
    for thing in things:
        if thing['kind'] == 'book' and guides.get(thing.get('guide')) != thing['game']['uuid']:
            continue
        if kinds.get(thing.get('file')) != 'picture':
            thing.pop('file', None)
        kept.append(thing)
    return kept


def _paper(user, raw) -> dict:
    if not isinstance(raw, dict):
        raise ArcadeError('Unknown wallpaper')
    chosen = {key: _whole(raw[key], 1, 2**31 - 1, 'A file') for key in PAPERS if raw.get(key)}
    kinds = _file_kinds(user, chosen.values())
    return {key: value for key, value in chosen.items() if kinds.get(value) == 'picture'}


def _file_kinds(user, ids) -> dict[int, str]:
    if not ids:
        return {}
    return {file_id: kind for file_id, kind in db.session.execute(
        select(ArcadeFile.id, ArcadeFile.kind).where(ArcadeFile.user_id == user.id, ArcadeFile.id.in_(ids))
    ).all()}


# -- reading ------------------------------------------------------------------

def _rows(user, *, lock: bool = False) -> list[ArcadeRoom]:
    query = select(ArcadeRoom).filter_by(user_id=user.id).order_by(
        ArcadeRoom.floor, ArcadeRoom.position, ArcadeRoom.id)
    return list(db.session.execute(query.with_for_update() if lock else query).scalars())


def _card(row: ArcadeRoom) -> dict:
    return {'id': row.id, 'name': row.name, 'kind': row.kind, 'paper': row.paper or {}, 'floor': row.floor, 'position': row.position, 'look': row.look,
            'flicker': row.flicker, 'fill': row.fill, 'music_id': row.music_id, 'revision': row.revision,
            'cabinets': len(row.cabinets or []), 'things': len(row.things or [])}


def game_cards(user, uuids) -> dict[str, dict]:
    from sqlalchemy.orm import joinedload

    from oneirodex.utils.cover_url import game_cover_urls
    from oneirodex.utils.play_url import library_platform_key

    if not uuids:
        return {}
    games = db.session.execute(
        cabinet_games(user).where(Game.uuid.in_(uuids)).options(joinedload(Game.library))
    ).scalars().unique().all()
    covers = game_cover_urls(games)
    return {game.uuid: {'uuid': game.uuid, 'name': game.name, 'platform': library_platform_key(game),
                        'cover_url': covers.get(game.uuid)} for game in games}


def find(user, room_id: int, *, lock: bool = False) -> ArcadeRoom:
    query = select(ArcadeRoom).filter_by(id=room_id, user_id=user.id)
    row = db.session.execute(query.with_for_update() if lock else query).scalars().first()
    if row is None:
        raise LookupError('Room not found')
    return row


def one(user, row: ArcadeRoom) -> dict:
    """A room with its cabinets. A game the member may not see leaves a cabinet that is switched off."""
    cabinets = list(row.cabinets or [])
    things = list(row.things or [])
    games = game_cards(user, {game['uuid'] for cabinet in cabinets for game in cabinet['games']}
                       | {thing['game']['uuid'] for thing in things if 'game' in thing})
    return {**_card(row), 'things': [
        {**thing, **({'game': games.get(thing['game']['uuid']) or {**thing['game'], 'name': 'A game you cannot see',
                                                                    'platform': '', 'cover_url': None}}
                     if 'game' in thing else {})}
        for thing in things
    ], 'cabinets': [
        {**cabinet, 'games': [{**games[game['uuid']], 'core': game.get('core', '')}
                              for game in cabinet['games'] if game['uuid'] in games]}
        for cabinet in cabinets]}


def listing(user) -> list[dict]:
    if db.session.execute(select(ArcadeRoom.id).where(
            ArcadeRoom.user_id == user.id, ArcadeRoom.fill != '').limit(1)).first():
        fill(user)
    return [_card(row) for row in _rows(user)]


# -- changing -------------------------------------------------------------------

def _settings(row: ArcadeRoom, body: dict, user) -> None:
    if 'name' in body:
        row.name = _name(body['name'])
    if 'floor' in body:
        row.floor = _whole(body['floor'], 0, MAX_FLOOR, 'A floor')
    if 'look' in body:
        if body['look'] not in LOOKS:
            raise ArcadeError('Unknown look')
        row.look = body['look']
    if 'fill' in body:
        if body['fill'] not in FILLS:
            raise ArcadeError('Unknown kind of games')
        row.fill = body['fill']
    if 'flicker' in body:
        row.flicker = body['flicker'] is True
    if 'paper' in body:
        row.paper = _paper(user, body['paper'])
    if 'music_id' in body:
        music = body['music_id']
        if music is not None and _file_kinds(user, [_whole(music, 1, 2**31 - 1, 'A file')]).get(music) != 'sound':
            raise ArcadeError('Choose one of your sounds')
        row.music_id = music


def create(user, body: dict) -> dict:
    held = _rows(user, lock=True)
    if len(held) >= MAX_ROOMS:
        raise ArcadeError(f'An arcade holds at most {MAX_ROOMS} rooms')
    kind = body.get('kind') or 'hall'
    if kind not in ROOM_KINDS:
        raise ArcadeError('Unknown kind of room')
    row = ArcadeRoom(user_id=user.id, look=LOOKS[len(held) % len(LOOKS)], flicker=False, fill='', floor=0,
                     kind=kind, cabinets=[], things=[], paper={}, left_out=[], revision=1)
    if kind == 'den':
        from oneirodex.utils import arcade_things

        row.look = 'home'
        row.things = arcade_things.starter(user)
        body = {**body, 'fill': ''}
    _settings(row, {'name': f'Room {len(held) + 1}', **body}, user)
    row.position = 1 + max((other.position for other in held if other.floor == row.floor), default=-1)
    db.session.add(row)
    db.session.commit()
    if row.fill:
        fill(user)
    return one(user, row)


def update(user, room_id: int, body: dict) -> dict:
    row = find(user, room_id, lock=True)
    if body.get('revision') != row.revision:
        raise Changed()
    floor = row.floor
    _settings(row, body, user)
    if row.floor != floor:
        row.position = 1 + max((other.position for other in _rows(user) if other.floor == row.floor
                                and other.id != row.id), default=-1)
    if row.kind == 'den':
        row.fill = ''
        if 'things' in body:
            row.things = _things(user, body['things'], list(row.things or []))
    elif 'cabinets' in body:
        before = list(row.cabinets or [])
        row.cabinets = _cabinets(user, body['cabinets'], before)
        if row.fill:
            gone = {game['uuid'] for cabinet in before for game in cabinet['games']}
            gone -= {game['uuid'] for cabinet in row.cabinets for game in cabinet['games']}
            row.left_out = [*(row.left_out or []), *sorted(gone - set(row.left_out or []))][-MAX_LEFT_OUT:]
    row.revision += 1
    db.session.commit()
    if body.get('fill'):
        fill(user)
    return one(user, row)


def move(user, room_id: int, step: int) -> list[dict]:
    """Swaps a room with the one before (-1) or after it (1) on its floor."""
    if step not in (-1, 1):
        raise ArcadeError('Move a room one place up or down')
    rows = _rows(user, lock=True)
    row = next((item for item in rows if item.id == room_id), None)
    if row is None:
        raise LookupError('Room not found')
    floor = [item for item in rows if item.floor == row.floor]
    at = floor.index(row)
    if 0 <= at + step < len(floor):
        floor[at], floor[at + step] = floor[at + step], floor[at]
    for place, item in enumerate(floor):
        item.position = place
    db.session.commit()
    return [_card(item) for item in _rows(user)]


def remove(user, room_id: int) -> None:
    db.session.delete(find(user, room_id))
    db.session.commit()


def fill(user) -> None:
    """Gives games without a cabinet a free spot in the rooms that fill themselves.

    When such a room is full, the next one is built behind it.
    """
    rows = _rows(user, lock=True)
    placed = {game['uuid'] for row in rows for cabinet in row.cabinets or [] for game in cabinet['games']}
    placed |= {uuid for row in rows for uuid in row.left_out or []}
    for kind in ('arcade', 'console', 'all'):
        series = [row for row in rows if row.fill == kind]
        if not series:
            continue
        room_for = (MAX_ROOMS - len(rows)) * SPOTS + sum(SPOTS - len(row.cabinets or []) for row in series)
        waiting = [uuid for uuid in db.session.execute(
            cabinet_games(user, kind).with_only_columns(Game.uuid)
            .order_by(func.lower(Game.name), Game.id)).scalars() if uuid not in placed][:room_for]
        placed |= set(waiting)
        while waiting:
            row = next((item for item in series if len(item.cabinets or []) < SPOTS), None)
            if row is None:
                if len(rows) >= MAX_ROOMS:
                    break
                row = _next_room(series[-1], rows)
                rows.append(row)
                series.append(row)
                db.session.add(row)
            taken = {cabinet['spot'] for cabinet in row.cabinets or []}
            free = [spot for spot in range(SPOTS) if spot not in taken]
            new = [{'spot': spot, 'games': [{'uuid': uuid}]} for spot, uuid in zip(free, waiting)]
            waiting = waiting[len(new):]
            row.cabinets = sorted([*(row.cabinets or []), *new], key=lambda item: item['spot'])
            row.revision += 1
    db.session.commit()


def _next_room(last: ArcadeRoom, rows: list[ArcadeRoom]) -> ArcadeRoom:
    base = re.sub(r' \d+$', '', last.name)
    count = 2
    while any(row.name == f'{base[:36]} {count}' for row in rows):
        count += 1
    for row in rows:
        if row.floor == last.floor and row.position > last.position:
            row.position += 1
    return ArcadeRoom(user_id=last.user_id, name=f'{base[:36]} {count}', floor=last.floor,
                      position=last.position + 1, look=last.look, flicker=last.flicker, fill=last.fill,
                      music_id=last.music_id, kind='hall', cabinets=[], things=[], paper=last.paper or {},
                      left_out=[], revision=1)


# -- copies of whole rooms ------------------------------------------------------

_COPIED = ('kind', 'look', 'flicker', 'fill', 'music_id', 'paper', 'cabinets', 'things')
_PICTURE = re.compile(r'data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]{0,120000}')


def _layout_card(row: ArcadeLayout) -> dict:
    return {'id': row.id, 'name': row.name, 'kind': row.body.get('kind', 'hall'), 'picture': row.picture,
            'created_at': row.created_at.isoformat()}


def layouts(user) -> list[dict]:
    return [_layout_card(row) for row in db.session.execute(
        select(ArcadeLayout).filter_by(user_id=user.id).order_by(ArcadeLayout.id.desc())).scalars()]


def keep_layout(user, room_id: int, body: dict) -> dict:
    row = find(user, room_id)
    held = db.session.execute(select(func.count(ArcadeLayout.id)).filter_by(user_id=user.id)).scalar_one()
    if held >= MAX_LAYOUTS:
        raise ArcadeError(f'At most {MAX_LAYOUTS} rooms can be kept. Remove one first')
    picture = body.get('picture') or ''
    if not isinstance(picture, str) or (picture and not _PICTURE.fullmatch(picture)):
        raise ArcadeError('Unknown picture')
    layout = ArcadeLayout(user_id=user.id, name=_name(body.get('name') or row.name), picture=picture,
                          body={key: getattr(row, key) for key in _COPIED})
    db.session.add(layout)
    db.session.commit()
    return _layout_card(layout)


def _layout(user, layout_id: int) -> ArcadeLayout:
    row = db.session.get(ArcadeLayout, layout_id)
    if row is None or row.user_id != user.id:
        raise LookupError('Kept room not found')
    return row


def drop_layout(user, layout_id: int) -> None:
    db.session.delete(_layout(user, layout_id))
    db.session.commit()


def use_layout(user, layout_id: int, body: dict) -> dict:
    """Builds the kept room again: as a new room, or in place of what a room holds now."""
    kept = _layout(user, layout_id)
    if body.get('room_id') is None:
        room = create(user, {'name': kept.name, 'kind': kept.body.get('kind', 'hall'), 'floor': body.get('floor', 0)})
        row = find(user, room['id'], lock=True)
    else:
        row = find(user, _whole(body['room_id'], 1, 2**31 - 1, 'A room'), lock=True)
        if body.get('revision') != row.revision:
            raise Changed()
    for key in _COPIED:
        if key in kept.body:
            setattr(row, key, kept.body[key])
    # Files may have been removed since; the rest is as it was accepted before.
    row.paper = _paper(user, row.paper or {})
    row.things = _things(user, row.things or [], row.things or [])
    row.cabinets = _cabinets(user, row.cabinets or [], row.cabinets or [])
    if _file_kinds(user, [row.music_id]).get(row.music_id) != 'sound':
        row.music_id = None
    row.revision += 1
    db.session.commit()
    return one(user, row)
