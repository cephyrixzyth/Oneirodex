"""What stands and lies in a den: checked before it is kept, and what a new den starts with."""
from __future__ import annotations

import math
import re

from sqlalchemy import func, select

from oneirodex.models import Game, Library
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.arcade_files import ArcadeError

MAX_THINGS = 160
#: The room is 10.4 m wide and 8 m deep; things that fell out of it are brought back by the app.
REACH = (6.0, 6.0, 6.0)
KINDS = (
    'tube_tv', 'flat_tv', 'cinema', 'console', 'handheld', 'media', 'shelf', 'table', 'stand', 'couch', 'bed',
    'lamp', 'plant', 'poster', 'book', 'bin', 'ball', 'crate',
)
HANDHELDS = ('GB', 'GBC', 'GBA', 'NDS', 'SEGA_GG', 'LYNX', 'NGP', 'NGPC', 'WS')

_ID = re.compile(r'[a-z0-9]{1,16}')
_COLOR = re.compile(r'#[0-9a-f]{6}')


def console_platforms() -> tuple[str, ...]:
    from oneirodex.utils.arcade_sets import ARCADE_PLATFORMS, DISC_CORES
    from oneirodex.utils.emulatorjs import EJS_CORE_BY_PLATFORM

    return tuple(key for key in (*EJS_CORE_BY_PLATFORM, *DISC_CORES) if key not in ARCADE_PLATFORMS)


def _numbers(value, limits, what: str) -> list[float]:
    if (not isinstance(value, list) or len(value) != len(limits)
            or any(isinstance(n, bool) or not isinstance(n, (int, float)) or not math.isfinite(n) for n in value)):
        raise ArcadeError(f'Unknown {what}')
    if any(abs(n) > limit for n, limit in zip(value, limits)):
        raise ArcadeError('That lies outside the room')
    return [round(float(n), 4) for n in value]


def _whole(value, what: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value < 2**31:
        raise ArcadeError(f'Unknown {what}')
    return value


def _thing(raw) -> dict:
    if not isinstance(raw, dict) or raw.get('kind') not in KINDS:
        raise ArcadeError('Unknown thing')
    if not isinstance(raw.get('id'), str) or not _ID.fullmatch(raw['id']):
        raise ArcadeError('Unknown thing')
    kept = {'id': raw['id'], 'kind': raw['kind'], 'at': _numbers(raw.get('at'), REACH, 'place')}
    turn = _numbers(raw.get('turn') or [0, 0, 0, 1], (1.001,) * 4, 'turn')
    size = math.sqrt(sum(n * n for n in turn))
    if size < 0.5:
        raise ArcadeError('Unknown turn')
    kept['turn'] = [round(n / size, 4) for n in turn]
    for key in ('frozen', 'on', 'open'):
        if raw.get(key) is True:
            kept[key] = True
    platform = raw.get('platform') or ''
    if platform:
        if platform not in console_platforms():
            raise ArcadeError('Unknown system')
        kept['platform'] = platform
    if raw['kind'] in ('console', 'handheld') and not platform:
        raise ArcadeError('Choose a system for the console')
    if raw.get('tv'):
        if not isinstance(raw['tv'], str) or not _ID.fullmatch(raw['tv']):
            raise ArcadeError('Unknown TV')
        kept['tv'] = raw['tv']
    game = raw.get('game')
    if game:
        if not isinstance(game, dict) or not isinstance(game.get('uuid'), str):
            raise ArcadeError('Unknown game')
        kept['game'] = {'uuid': game['uuid']}
    if raw['kind'] in ('media', 'book') and not game:
        raise ArcadeError('Choose a game')
    for key, what in (('file', 'picture'), ('guide', 'guide')):
        if raw.get(key):
            kept[key] = _whole(raw[key], what)
    color = str(raw.get('color') or '').lower()
    if color:
        if not _COLOR.fullmatch(color):
            raise ArcadeError('A color looks like #ff8800')
        kept['color'] = color
    for key, low, high in (('volume', 0, 1), ('size', 0.4, 2.5)):
        if raw.get(key) is not None:
            value = raw[key]
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
                raise ArcadeError(f'Unknown {key}')
            kept[key] = round(float(value), 3)
    if raw.get('page') is not None:
        kept['page'] = max(0, min(100_000, raw['page'])) if type(raw['page']) is int else 0
    return kept


def clean(raw) -> list[dict]:
    if not isinstance(raw, list) or len(raw) > MAX_THINGS:
        raise ArcadeError(f'A room holds at most {MAX_THINGS} things')
    things = [_thing(item) for item in raw]
    if len({thing['id'] for thing in things}) != len(things):
        raise ArcadeError('Two things have the same number')
    tvs = {thing['id'] for thing in things if thing['kind'] in ('tube_tv', 'flat_tv', 'cinema')}
    for thing in things:
        if thing.get('tv') not in tvs:
            thing.pop('tv', None)
    return things


def _place(ident: str, kind: str, x: float, y: float, z: float, yaw: float = 0, **more) -> dict:
    return {'id': ident, 'kind': kind, 'at': [x, y, z],
            'turn': [0.0, round(math.sin(yaw / 2), 4), 0.0, round(math.cos(yaw / 2), 4)], **more}


def starter(user) -> list[dict]:
    """A room to begin with: a couch, two TVs, and consoles for the systems this member has most games of."""
    from oneirodex.utils.arcade_rooms import cabinet_games

    # With x to the right and z towards the door; a yaw of 0 looks at the door.
    counts = dict(db.session.execute(
        cabinet_games(user, 'console').with_only_columns(Library.platform, func.count(Game.id))
        .order_by(None).group_by(Library.platform)).all())
    ranked = [getattr(key, 'name', str(key)) for key, _n in sorted(counts.items(), key=lambda item: -item[1])]
    consoles = [key for key in ranked if key not in HANDHELDS][:3] or ['NES']
    handhelds = [key for key in ranked if key in HANDHELDS][:1]
    half = math.pi / 2
    things = [
        _place('stand1', 'stand', 0, 0, -3.4),
        _place('tv1', 'tube_tv', 0, 0.5, -3.45),
        _place('stand2', 'stand', -4.6, 0, -1.2, half),
        _place('tv2', 'flat_tv', -4.65, 0.5, -1.2, half),
        _place('couch1', 'couch', 0, 0, 0.2, math.pi),
        _place('table1', 'table', 0, 0, -1.35),
        _place('lamp1', 'lamp', 2.1, 0, -3.5, on=True),
        _place('plant1', 'plant', -2.3, 0, -3.5),
        _place('bin1', 'bin', 1.6, 0, 0.6),
        _place('ball1', 'ball', 2.6, 0.12, -0.4),
    ]
    spots = [(0.95, 0, -2.75, 0.0, 'tv1'), (-0.95, 0, -2.75, 0.0, 'tv1'), (-3.7, 0, -0.55, half, 'tv2')]
    for i, (platform, (x, y, z, yaw, tv)) in enumerate(zip(consoles, spots), 1):
        things.append(_place(f'console{i}', 'console', x, y, z, yaw, platform=platform, tv=tv))
    for i, platform in enumerate([*consoles, *handhelds]):
        things.append(_place(f'shelf{i + 1}', 'shelf', 4.95, 0, -2.9 + i * 1.3, -half, platform=platform))
    if handhelds:
        things.append(_place('handheld1', 'handheld', 0.35, 0.46, -1.35, 0.4, platform=handhelds[0]))
    return things
