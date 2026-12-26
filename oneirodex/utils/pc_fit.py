"""Will it run? A member's PC against the requirements on a game's store page.

Memory and storage are compared exactly. Processors and graphics cards are
compared by rough scores: near enough to tell a comfortable fit from a hopeless
one, so anything close is called close. A part that is not recognised is said to
be unknown and never guessed.
"""
from __future__ import annotations

import math
import re

from oneirodex.models import UserPcSpecs
from oneirodex.runtime_native.db_session import native_db as db

FIELDS = ('processor', 'graphics', 'memory', 'storage')

# Rough graphics scores: about a hundredth of what common benchmarks report.
_NVIDIA = {
    '210': 2, '240': 5, '430': 6, '440': 8, '450': 15, '460': 26, '465': 28, '470': 33, '480': 40, '550 ti': 20,
    '560': 30, '560 ti': 35, '570': 43, '580': 48, '610': 3, '630': 7, '640': 12, '650': 18, '650 ti': 26, '660': 40,
    '660 ti': 46, '670': 53, '680': 57, '690': 58, '710': 6, '730': 8, '740': 15, '750': 34, '750 ti': 39,
    '760': 48, '770': 60, '780': 80, '780 ti': 92, '950': 53, '960': 60, '970': 96, '980': 111,
    '980 ti': 137, '1030': 26, '1050': 50, '1050 ti': 63, '1060': 100, '1070': 134, '1070 ti': 146,
    '1080': 154, '1080 ti': 184, '1630': 45, '1650': 78, '1650 super': 101, '1660': 116, '1660 super': 127,
    '1660 ti': 128, '2050': 82, '2060': 141, '2060 super': 164, '2070': 161, '2070 super': 181, '2080': 187,
    '2080 super': 195, '2080 ti': 217, '3050': 128, '3060': 170, '3060 ti': 204, '3070': 224, '3070 ti': 237,
    '3080': 252, '3080 ti': 270, '3090': 267, '3090 ti': 295, '4050': 145, '4060': 196, '4060 ti': 226,
    '4070': 269, '4070 super': 300, '4070 ti': 316, '4070 ti super': 318, '4080': 345, '4080 super': 345,
    '4090': 381, '5050': 170, '5060': 207, '5060 ti': 226, '5070': 288, '5070 ti': 326, '5080': 361, '5090': 395,
    # Older 8000 and 9000 series, and the 200s sold as GTX or GTS.
    '8600': 3, '8800': 7, '9500': 3, '9600': 6, '9800': 8, '250': 7, '260': 11, '275': 12, '280': 13, '285': 14,
}
_AMD = {
    '3870': 5, '4650': 3, '4670': 4, '4770': 8, '4850': 9, '4870': 11, '4890': 12, '5450': 2, '5570': 6, '5670': 8,
    '5750': 14, '5770': 16, '5850': 24, '5870': 27, '6450': 3, '6570': 6, '6670': 8, '6750': 14, '6770': 16,
    '6850': 24, '6870': 27, '6950': 36, '6970': 38, '7750': 16, '7770': 21, '7790': 30, '7850': 40, '7870': 45,
    '7950': 47, '7970': 53, '240': 9, '250': 11, '260': 30, '260x': 32, '265': 38, '270': 45, '270x': 47, '280': 51,
    '280x': 59, '285': 58, '290': 80, '290x': 83, '360': 32, '370': 42, '380': 60, '380x': 62, '390': 87, '390x': 90,
    '460': 40, '470': 78, '480': 86, '550': 27, '560': 37, '570': 70, '580': 89, '590': 94, '5500': 90,
    '5500 xt': 90, '5600': 135, '5600 xt': 138, '5700': 147, '5700 xt': 169, '6400': 75, '6500': 98, '6500 xt': 98,
    '6600': 150, '6600 xt': 162, '6650 xt': 172, '6700': 180, '6700 xt': 196, '6750 xt': 212, '6800': 222,
    '6800 xt': 250, '6900 xt': 268, '6950 xt': 283, '7600': 165, '7600 xt': 170, '7700 xt': 215, '7800 xt': 245,
    '7900 gre': 265, '7900 xt': 288, '7900 xtx': 310, '9060 xt': 195, '9070': 250, '9070 xt': 270,
}
_AMD_NAMED = {'vega 56': 134, 'vega 64': 146, 'vega 8': 15, 'vega 11': 20, 'fury': 96, 'radeon vii': 168}
_INTEL = {
    'hd 2000': 2, 'hd 2500': 3, 'hd 3000': 3, 'hd 4000': 4, 'hd 4400': 5, 'hd 4600': 7, 'hd 5000': 6, 'hd 5500': 7,
    'hd 520': 8, 'hd 530': 10, 'hd 610': 8, 'hd 620': 10, 'hd 630': 12, 'hd 730': 13, 'hd 750': 16, 'hd 770': 17,
    'iris xe': 27, 'a310': 45, 'a380': 62, 'a580': 120, 'a750': 127, 'a770': 134, 'b570': 140, 'b580': 155,
}
_SUFFIX = r'(?:[ -]*(ti super|super|ti|xtx|xt|gre))?(?![a-z0-9])'
_NVIDIA_RE = re.compile(r'\b(?:gtx|rtx|gts|gt|geforce)[ -]*(\d{3,4})(?: ?(m)(?![a-z]))?' + _SUFFIX)
_AMD_RE = re.compile(r'\b(?:rx|r[579]|hd|radeon)[ -]*(\d{3,4}x?)(?: ?(m)(?![a-z]))?' + _SUFFIX)
_INTEL_RE = re.compile(r'\bu?(hd)(?: graphics)?[ -]*(\d{3,4})\b|\b(iris) (xe)\b|\barc[ -]*([ab]\d{3})\b')
_LAPTOP = re.compile(r'laptop|mobile|max-?q|notebook')

# How fast one core is, by generation, and how many cores a tier brings.
_INTEL_CORE = {1: 12, 2: 17, 3: 19, 4: 21, 5: 21, 6: 23, 7: 25, 8: 26, 9: 28, 10: 29, 11: 32, 12: 38, 13: 41, 14: 43}
_RYZEN_CORE = {1: 20, 2: 23, 3: 27, 4: 27, 5: 34, 6: 33, 7: 41, 8: 38, 9: 46}
_RYZEN_CORES = {3: 4, 5: 6, 7: 8, 9: 8}
_INTEL_CPU_RE = re.compile(r'\bi([3579])[ -]*(\d{3,5})([a-z]{0,2})\b')
_ULTRA_RE = re.compile(r'\bultra ([579]) (\d)\d\d')
_RYZEN_RE = re.compile(r'\bryzen ([3579])(?: pro)?[ -]*(\d)\d{3}([a-z]{0,2}3?d?)\b')
_FX_RE = re.compile(r'\bfx[ -]*([4689])\d{3}\b')
_CORE2_RE = re.compile(r'\bcore ?(?:2|two) ?(duo|quad)\b')
_CLOCK_RE = re.compile(r'(\d(?:[.,]\d+)?) ?ghz')
_CORES_RE = re.compile(r'\b(dual|quad|six|hexa|eight|octa|2|4|6|8)[ -]?cores?\b')
_CORES = {'dual': 2, 'quad': 4, 'six': 6, 'hexa': 6, 'eight': 8, 'octa': 8, '2': 2, '4': 4, '6': 6, '8': 8}

_LABEL_RE = re.compile(
    r'\b(os|operating system|processor|cpu|memory|ram|graphics(?: card)?|video(?: card)?|gpu|directx(?: version)?|directx®|'
    r'network|storage|hard (?:disk|drive)(?: space)?|disk space|sound(?: card)?|additional notes?|vr support|'
    r'partner requirements|controller|other requirements)\s*\*?\s*:', re.I)
_FIELD_OF = {
    'processor': 'processor', 'cpu': 'processor', 'memory': 'memory', 'ram': 'memory',
    'graphics': 'graphics', 'graphics card': 'graphics', 'video': 'graphics', 'video card': 'graphics', 'gpu': 'graphics',
    'storage': 'storage', 'hard disk space': 'storage', 'hard drive': 'storage', 'hard disk': 'storage',
    'hard drive space': 'storage', 'disk space': 'storage',
}
_SIZE_RE = re.compile(r'(\d+(?:[.,]\d+)?) ?(tb|gb|mb|gig(?:abyte)?s?|megabytes?)\b', re.I)


def _plain(text: str) -> str:
    text = re.sub(r'[®™©]|\((?:r|tm|c)\)', '', str(text).lower())
    return re.sub(r'\s+', ' ', text)


def _model(table: dict, number: str, suffix: str | None) -> float | None:
    return table.get(f'{number} {suffix}' if suffix else number) or table.get(number)


def graphics_scores(text: str) -> list[float]:
    """The score of every card named in ``text``."""
    text = _plain(text)
    slower = 0.8 if _LAPTOP.search(text) else 1
    scores = []
    for match in _NVIDIA_RE.finditer(text):
        scores.append((_model(_NVIDIA, match[1], match[3]) or 0) * (0.6 if match[2] else 1))
    for match in _INTEL_RE.finditer(text):
        # "HD 4600" was both Intel's and AMD's; without AMD's name it is Intel's.
        near = text[max(0, match.start() - 12):match.start()]
        if 'radeon' in near or 'ati' in near or 'amd' in near:
            continue
        name = match[5] or ('iris xe' if match[3] else f'hd {match[2]}')
        scores.append(_INTEL.get(name) or 0)
    for match in _AMD_RE.finditer(text):
        if match[0].startswith('hd') and _INTEL.get(f'hd {match[1]}') and 'radeon' not in text:
            continue
        scores.append((_model(_AMD, match[1], match[3]) or 0) * (0.6 if match[2] else 1))
    scores += [score for name, score in _AMD_NAMED.items() if re.search(rf'\b{name}\b', text)]
    return [score * slower for score in scores if score]


def _processor(core: float, cores: float) -> float:
    # Games gain from more cores, but not in step with them.
    return core * math.pow(min(cores, 8), 0.6)


def processor_scores(text: str) -> list[float]:
    """The score of every processor named in ``text``, or of a plain clock speed."""
    text = _plain(text)
    scores = []
    for match in _INTEL_CPU_RE.finditer(text):
        tier, number, letters = int(match[1]), match[2], match[3]
        generation = 1 if len(number) == 3 else int(number[:-3])
        core = _INTEL_CORE.get(generation)
        if not core:
            continue
        if tier == 3:
            cores = 2.5 if generation <= 7 else 4
        elif tier == 5:
            cores = 4 if generation <= 7 else 6 if generation <= 11 else 8
        else:
            cores = 5 if generation <= 7 else 6 if generation == 8 and tier == 7 else 8
        scores.append(_processor(core, cores) * (0.6 if letters.startswith('u') else 1))
    for match in _ULTRA_RE.finditer(text):
        scores.append(_processor(44, 8))
    for match in _RYZEN_RE.finditer(text):
        core = _RYZEN_CORE.get(int(match[2]))
        if core:
            scores.append(_processor(core, _RYZEN_CORES[int(match[1])]) * (0.7 if match[3].startswith('u') else 1))
    for match in _FX_RE.finditer(text):
        scores.append(_processor(14, {4: 3, 6: 4, 8: 5, 9: 5}[int(match[1])]))
    if match := _CORE2_RE.search(text):
        scores.append(_processor(10, 2 if match[1] == 'duo' else 4))
    if not scores and (clock := _CLOCK_RE.search(text)):
        cores = _CORES_RE.search(text)
        # Clock speeds stand on their own mostly in requirements from around 2010.
        scores.append(_processor(float(clock[1].replace(',', '.')) * 4.5, _CORES[cores[1]] if cores else 1))
    return scores


def size_gb(text: str) -> float | None:
    match = _SIZE_RE.search(str(text))
    if not match:
        return None
    number = float(match[1].replace(',', '.'))
    unit = match[2].lower()
    return number / 1024 if unit.startswith('m') else number * 1024 if unit == 'tb' else number


def parse(text: str) -> dict[str, str]:
    """The lines of a store's requirements that can be compared."""
    marks = list(_LABEL_RE.finditer(str(text or '')))
    found: dict[str, str] = {}
    for index, mark in enumerate(marks):
        name = _FIELD_OF.get(mark[1].lower())
        end = marks[index + 1].start() if index + 1 < len(marks) else len(text)
        value = ' '.join(text[mark.end():end].split()).strip(' ,;')
        if name and value and name not in found:
            found[name] = value[:300]
    return found


def _verdict(ratio: float, close: float) -> str:
    return 'ok' if ratio >= 1 else 'close' if ratio >= close else 'below'


def _judge(field: str, needs: str, specs: dict) -> dict:
    row = {'part': field, 'needs': needs, 'have': None, 'verdict': 'unknown'}
    if field in ('memory', 'storage'):
        have, need = specs['ram_gb' if field == 'memory' else 'free_gb'], size_gb(needs)
        if have:
            row['have'] = f'{have:g} GB'
            if need:
                row['verdict'] = _verdict(have / need, 1)
        return row
    row['have'] = specs['cpu' if field == 'processor' else 'gpu'] or None
    score = processor_scores if field == 'processor' else graphics_scores
    have, need = score(row['have'] or ''), score(needs)
    if have and need:
        # "GTX 1060 or RX 580": any one of them will do, so the least counts.
        row['verdict'] = _verdict(have[0] / min(need) + 0.03, 0.8)
    return row


def compare(text: str, specs: dict) -> dict | None:
    needs = parse(text)
    parts = [_judge(field, needs[field], specs) for field in FIELDS if field in needs]
    if not parts:
        return None
    verdicts = {part['verdict'] for part in parts if part['part'] != 'storage'}
    # Too little free space can be put right; it does not decide whether the game runs.
    if 'below' in verdicts:
        overall = 'below'
    elif 'unknown' in verdicts or not verdicts:
        overall = 'unknown'
    else:
        overall = 'close' if 'close' in verdicts else 'ok'
    return {'verdict': overall, 'parts': parts}


def specs_of(user) -> dict:
    row = db.session.get(UserPcSpecs, user.id)
    return {key: getattr(row, key, None) for key in ('cpu', 'gpu', 'ram_gb', 'free_gb')}


def _amount(value, label: str) -> float | None:
    if value in (None, ''):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise ValueError(f'{label} must be a number') from None
    if not 0 < number <= 1_000_000:
        raise ValueError(f'{label} must be more than 0')
    return number


def save_specs(user, body: dict) -> dict:
    def words(value):
        return ' '.join(str(value or '').split())[:120] or None

    db.session.merge(UserPcSpecs(
        user_id=user.id, cpu=words(body.get('cpu')), gpu=words(body.get('gpu')),
        ram_gb=_amount(body.get('ram_gb'), 'Memory'), free_gb=_amount(body.get('free_gb'), 'Free space')))
    db.session.commit()
    return specs_of(user)


def for_game(user, game) -> dict:
    """The member's PC, what it was understood as, and both levels compared."""
    requirements = ((game.store_specs or {}).get('system_requirements') or {}).get('windows') or {}
    specs = specs_of(user)
    return {
        'specs': specs,
        'known': {'cpu': bool(processor_scores(specs['cpu'] or '')), 'gpu': bool(graphics_scores(specs['gpu'] or ''))},
        'minimum': compare(requirements.get('minimum') or '', specs),
        'recommended': compare(requirements.get('recommended') or '', specs),
    }
