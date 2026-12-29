"""Rules of a room: when something happens, the room answers. "When a coin drops, turn the lights red.\""""
from __future__ import annotations

import re

from oneirodex.utils.arcade_files import ArcadeError

MAX_RULES = 24
#: What can happen. ``spot`` narrows a rule down to one cabinet, ``at`` is a time of day.
WHEN = ('enter', 'coin', 'play', 'leave', 'visitor', 'time')
AT_CABINET = ('coin', 'play', 'leave')
#: What the room does then.
DO = ('lights', 'dark', 'flash', 'sound', 'music', 'say')

_COLOR = re.compile(r'#[0-9a-f]{6}')
_CLOCK = re.compile(r'([01]\d|2[0-3]):[0-5]\d')


def _rule(raw, spots: int) -> dict:
    if not isinstance(raw, dict) or raw.get('when') not in WHEN or raw.get('do') not in DO:
        raise ArcadeError('Unknown rule')
    kept = {'when': raw['when'], 'do': raw['do']}
    if kept['when'] == 'time':
        if not isinstance(raw.get('at'), str) or not _CLOCK.fullmatch(raw['at']):
            raise ArcadeError('A time looks like 18:30')
        kept['at'] = raw['at']
    if kept['when'] in AT_CABINET and raw.get('spot') is not None:
        if type(raw['spot']) is not int or not 0 <= raw['spot'] < spots:
            raise ArcadeError('Unknown cabinet')
        kept['spot'] = raw['spot']
    if kept['do'] in ('lights', 'dark', 'flash'):
        seconds = raw.get('seconds', 5)
        # 0 stays until somebody leaves the room.
        if type(seconds) is not int or not 0 <= seconds <= 600:
            raise ArcadeError('Lights change for 0 to 600 seconds')
        kept['seconds'] = seconds
    if kept['do'] in ('lights', 'flash'):
        color = str(raw.get('color') or '').lower()
        if not _COLOR.fullmatch(color):
            raise ArcadeError('A color looks like #ff8800')
        kept['color'] = color
    if kept['do'] in ('sound', 'music'):
        if type(raw.get('file')) is not int or not 1 <= raw['file'] < 2**31:
            raise ArcadeError('Choose one of your sounds')
        kept['file'] = raw['file']
    if kept['do'] == 'say':
        text = ' '.join(str(raw.get('text') or '').split())[:120]
        if not text:
            raise ArcadeError('Write what the board should say')
        kept['text'] = text
    return kept


def clean(raw, spots: int) -> list[dict]:
    if not isinstance(raw, list) or len(raw) > MAX_RULES:
        raise ArcadeError(f'A room has at most {MAX_RULES} rules')
    return [_rule(item, spots) for item in raw]
