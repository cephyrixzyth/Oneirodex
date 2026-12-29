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
ART = {'side': 'picture', 'marquee_art': 'picture', 'bezel': 'picture', 'clip': 'clip', 'sound': 'sound',
       'model': 'model'}
#: Parts of an own 3D model that got their own picture or colour.
MAX_PARTS = 32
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
    if raw.get('model') and raw.get('parts'):
        kept['parts'] = _model_parts(raw['parts'])
    buttons = raw.get('buttons')
    if buttons:
        if not isinstance(buttons, list) or len(buttons) != 6 or any(b not in ENGINE_BUTTONS for b in buttons):
            raise ArcadeError('Unknown button layout')
        kept['buttons'] = [int(button) for button in buttons]
    return kept


def _model_parts(raw) -> list[dict]:
    if not isinstance(raw, list) or len(raw) > MAX_PARTS:
        raise ArcadeError('Unknown parts')
    parts = []
    for item in raw:
        if not isinstance(item, dict) or not isinstance(item.get('name'), str) or not 0 < len(item['name']) <= 64:
            raise ArcadeError('Unknown part')
        part = {'name': item['name']}
        if item.get('file'):
            part['file'] = _whole(item['file'], 1, 2**31 - 1, 'A file')
        if _COLOR.fullmatch(str(item.get('color') or '')):
            part['color'] = item['color']
        parts.append(part)
    return parts


def _cabinets(user, raw, before: list[dict]) -> list[dict]:
    if not isinstance(raw, list) or len(raw) > SPOTS:
        raise ArcadeError(f'A room holds at most {SPOTS} cabinets')
    cabinets = sorted((_cabinet(item) for item in raw), key=lambda item: item['spot'])
    if len({item['spot'] for item in cabinets}) != len(cabinets):
        raise ArcadeError('Two cabinets cannot stand on one spot')
    _may_have(user, {game['uuid'] for cabinet in cabinets for game in cabinet['games']},
              {game['uuid'] for cabinet in before for game in cabinet['games']})
    ids = {cabinet[key] for cabinet in cabinets for key in ART if key in cabinet}
    ids |= {part['file'] for cabinet in cabinets for part in cabinet.get('parts', ()) if 'file' in part}
    kinds = _file_kinds(user, ids)
    for cabinet in cabinets:
        for part in cabinet.get('parts', ()):
            if kinds.get(part.get('file')) != 'picture':
                part.pop('file', None)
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
    kinds = _file_kinds(user, [thing[key] for thing in things for key in ('file', 'words') if key in thing])
    albums = _albums(user, {thing['album'] for thing in things if 'album' in thing})
    # What was there before stays, also when this member no longer sees that game.
    albums |= {thing['album']: '' for thing in before if 'album' in thing and thing['album'] not in albums}
    kept = []
    for thing in things:
        if thing['kind'] == 'book' and guides.get(thing.get('guide')) != thing['game']['uuid']:
            continue
        if kinds.get(thing.get('file')) != arcade_things.FILE_KINDS.get(thing['kind'], 'picture'):
            thing.pop('file', None)
        if kinds.get(thing.get('words')) != 'words':
            thing.pop('words', None)
        if thing.get('album') not in albums:
            thing.pop('album', None)
        if thing['kind'] in ('tape', 'cassette', 'model') and not (thing.get('file') or thing.get('album')):
            continue
        kept.append(thing)
    return kept


def _albums(user, uuids) -> dict[str, str]:
    """Names of the games whose soundtrack this member may hear."""
    if not uuids:
        return {}
    return dict(db.session.execute(
        apply_game_access_filters(select(Game.uuid, Game.name), user).where(Game.uuid.in_(uuids))).all())


def _rules(user, raw) -> list[dict]:
    from oneirodex.utils import arcade_rules

    rules = arcade_rules.clean(raw, SPOTS)
    kinds = _file_kinds(user, [rule['file'] for rule in rules if 'file' in rule])
    return [rule for rule in rules if 'file' not in rule or kinds.get(rule['file']) == 'sound']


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
    from oneirodex.utils import arcade_things

    cabinets = list(row.cabinets or [])
    things = list(row.things or [])
    games = game_cards(user, {game['uuid'] for cabinet in cabinets for game in cabinet['games']}
                       | {thing['game']['uuid'] for thing in things if 'game' in thing})
    titles = dict(db.session.execute(select(ArcadeFile.id, ArcadeFile.title).where(ArcadeFile.id.in_(
        {thing['file'] for thing in things if thing['kind'] in arcade_things.TITLED and 'file' in thing}))).all())
    albums = _albums(user, {thing['album'] for thing in things if 'album' in thing})
    return {**_card(row), 'rules': list(row.rules or []), 'things': [
        {**thing, **({'title': titles.get(thing['file'], '')} if thing.get('file') in titles else {}),
         **({'title': albums.get(thing['album'], 'A game you cannot see')} if 'album' in thing else {}), **({'game': games.get(thing['game']['uuid']) or {**thing['game'], 'name': 'A game you cannot see',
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
    if 'rules' in body:
        row.rules = _rules(user, body['rules'])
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
                     kind=kind, cabinets=[], things=[], paper={}, left_out=[], rules=[], revision=1)
    if kind == 'den':
        from oneirodex.utils import arcade_things

        style = body.get('style') or 'living'
        if style not in arcade_things.STYLES:
            raise ArcadeError('Unknown kind of room')
        row.look = 'home' if style == 'living' else 'midnight'
        row.things = arcade_things.starter(user, style)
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
                      rules=[], left_out=[], revision=1)


# -- copies of whole rooms ------------------------------------------------------

_COPIED = ('kind', 'look', 'flicker', 'fill', 'music_id', 'paper', 'cabinets', 'things', 'rules')
_PICTURE = re.compile(r'data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]{0,120000}')


def _layout_card(row: ArcadeLayout) -> dict:
    return {'id': row.id, 'name': row.name, 'kind': row.body.get('kind', 'hall'), 'picture': row.picture,
            'shared': row.shared, 'created_at': row.created_at.isoformat()}


def layouts(user) -> list[dict]:
    rows = list(db.session.execute(
        select(ArcadeLayout).filter_by(user_id=user.id).order_by(ArcadeLayout.id.desc())).scalars())
    single = {row.id: row.body['cabinet'] for row in rows if row.body.get('kind') == 'cabinet'}
    games = game_cards(user, {game['uuid'] for cabinet in single.values() for game in cabinet['games']})
    return [{**_layout_card(row), **({'cabinet': {
        **single[row.id], 'games': [{**games[game['uuid']], 'core': game.get('core', '')}
                                    for game in single[row.id]['games'] if game['uuid'] in games]}}
        if row.id in single else {})} for row in rows]


def _keep(user, name: str, body: dict, picture: str = '') -> ArcadeLayout:
    held = db.session.execute(select(func.count(ArcadeLayout.id)).filter_by(user_id=user.id)).scalar_one()
    if held >= MAX_LAYOUTS:
        raise ArcadeError(f'At most {MAX_LAYOUTS} rooms and cabinets can be kept. Remove one first')
    layout = ArcadeLayout(user_id=user.id, name=name, picture=picture, body=body, shared=False)
    db.session.add(layout)
    return layout


def keep_layout(user, room_id: int, body: dict) -> dict:
    row = find(user, room_id)
    picture = body.get('picture') or ''
    if not isinstance(picture, str) or (picture and not _PICTURE.fullmatch(picture)):
        raise ArcadeError('Unknown picture')
    if body.get('spot') is None:
        layout = _keep(user, _name(body.get('name') or row.name),
                       {key: getattr(row, key) for key in _COPIED}, picture)
    else:
        cabinet = next((item for item in row.cabinets or [] if item['spot'] == body['spot']), None)
        if cabinet is None:
            raise LookupError('There is no cabinet on that spot')
        layout = _keep(user, _name(body.get('name')), {'kind': 'cabinet', 'cabinet': cabinet}, picture)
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
    if kept.body.get('kind') == 'cabinet':
        raise ArcadeError('That is one cabinet. Put it on a spot of a room')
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
    row.rules = _rules(user, row.rules or [])
    if _file_kinds(user, [row.music_id]).get(row.music_id) != 'sound':
        row.music_id = None
    row.revision += 1
    db.session.commit()
    return one(user, row)


# -- rooms and cabinets for other members ---------------------------------------------

def share_layout(user, layout_id: int, shared: bool) -> dict:
    row = _layout(user, layout_id)
    row.shared = shared
    db.session.commit()
    return _layout_card(row)


def shared_layouts(user) -> list[dict]:
    """What other members of this server offer."""
    from oneirodex.models import User

    rows = db.session.execute(
        select(ArcadeLayout, User.name).join(User, User.id == ArcadeLayout.user_id)
        .where(ArcadeLayout.shared.is_(True), ArcadeLayout.user_id != user.id, User.state.is_(True))
        .order_by(ArcadeLayout.id.desc()).limit(200)).all()
    return [{**_layout_card(row), 'owner': name} for row, name in rows]


def _file_ids(body: dict) -> set[int]:
    cabinets = [*(body.get('cabinets') or []), *([body['cabinet']] if 'cabinet' in body else [])]
    found = {body.get('music_id'), *(body.get('paper') or {}).values()}
    found |= {cabinet.get(key) for cabinet in cabinets for key in ART}
    found |= {part.get('file') for cabinet in cabinets for part in cabinet.get('parts') or []}
    found |= {thing.get(key) for thing in body.get('things') or [] for key in ('file', 'words')}
    found |= {rule.get('file') for rule in body.get('rules') or []}
    return found - {None}


def _swap(row: dict, keys, new: dict[int, int]) -> dict:
    """The same with other files; a file that did not come along is left out."""
    return {key: new[value] if key in keys else value for key, value in row.items()
            if key not in keys or value in new}


def copy_shared(user, layout_id: int) -> dict:
    """Somebody's room or cabinet as this member's own kept one, with copies of its files.

    Games this member may not see stay behind, and a member with an age limit gets no clips.
    """
    from oneirodex.utils import arcade_files
    from oneirodex.utils.library_acl import age_limit

    row = db.session.get(ArcadeLayout, layout_id)
    if row is None or not row.shared or row.user_id == user.id:
        raise LookupError('That is no longer shared')
    body = dict(row.body)
    files = list(db.session.execute(select(ArcadeFile).where(
        ArcadeFile.user_id == row.user_id, ArcadeFile.id.in_(_file_ids(body)))).scalars())
    if age_limit(user)[0] is not None:
        files = [file for file in files if file.kind not in ('clip', 'words')]
    layout = _keep(user, row.name, {}, row.picture)
    # Copying files commits, so the empty copy would stay behind when one of them fails.
    db.session.expunge(layout)
    new = arcade_files.copies(user, files)

    wanted = {game['uuid'] for cabinet in [*(body.get('cabinets') or []), body.get('cabinet') or {'games': []}]
              for game in cabinet['games']}
    wanted |= {thing['game']['uuid'] for thing in body.get('things') or [] if 'game' in thing}
    seen = set(game_cards(user, wanted))
    albums = _albums(user, {thing['album'] for thing in body.get('things') or [] if 'album' in thing})

    def cabinet_of(raw: dict) -> dict | None:
        games = [game for game in raw['games'] if game['uuid'] in seen]
        if not games:
            return None
        made = {**_swap(raw, ART, new), 'games': games}
        if 'parts' in made:
            made['parts'] = [_swap(part, ('file',), new) for part in made['parts']]
        return made

    if 'cabinet' in body:
        body['cabinet'] = cabinet_of(body['cabinet'])
        if body['cabinet'] is None:
            raise ArcadeError('You cannot see the games of that cabinet')
    else:
        body['cabinets'] = [made for made in map(cabinet_of, body.get('cabinets') or []) if made]
        things = []
        for thing in body.get('things') or []:
            thing = _swap(thing, ('file', 'words'), new)
            if 'game' in thing and thing['game']['uuid'] not in seen:
                thing.pop('game')
                thing.pop('guide', None)
            if thing.get('album') not in albums:
                thing.pop('album', None)
            empty = {'media': 'game', 'book': 'game', 'model': 'file'}.get(thing['kind'])
            if (empty and empty not in thing) or (
                    thing['kind'] in ('tape', 'cassette') and not (thing.get('file') or thing.get('album'))):
                continue
            things.append(thing)
        body['things'] = things
        body['rules'] = [rule for rule in (_swap(rule, ('file',), new) for rule in body.get('rules') or [])
                         if rule['do'] not in ('sound', 'music') or 'file' in rule]
        body['paper'] = {side: new[file] for side, file in (body.get('paper') or {}).items() if file in new}
        body['music_id'] = new.get(body.get('music_id'))
        body['fill'] = ''
    layout.body = body
    db.session.add(layout)
    db.session.commit()
    return _layout_card(layout)


# -- old TV channels --------------------------------------------------------------------

def channels(user) -> list[dict]:
    """What the TVs of a living room receive: own clips, and recordings of games by system."""
    from oneirodex.utils import captures

    own = db.session.execute(select(ArcadeFile).filter_by(user_id=user.id, kind='clip')
                                    .order_by(ArcadeFile.id)).scalars().all()
    found = [{'name': 'My tapes', 'clips': [
        {'url': f'/api/arcade/files/{row.id}/content', 'title': row.title} for row in own[:100]]}] if own else []
    groups: dict[str, list[dict]] = {}
    for clip in captures.clips_with_system(user, 400):
        groups.setdefault(clip.pop('system') or 'Household clips', []).append(clip)
    found += [{'name': name, 'clips': clips[:100]} for name, clips in sorted(groups.items())]
    return found[:40]
