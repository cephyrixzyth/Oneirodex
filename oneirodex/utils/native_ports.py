"""Recompiled native ports as a way to play a ROM game (RECOMP-01).

A curated seed list (``oneirodex/data/native_ports.json``) names well-known
ports, the system and titles they recompile, and the ROM dumps they accept.
A port is attached to a game read-only: same system, same title. The game's
stored ROM hashes (``file_md5`` / ``file_sha1`` / ``file_crc``, filled by the
scan's rehash) then say whether the household's own dump is the one the port
accepts. Nothing here downloads, installs or links to game data; the details
page names the project and links its page. See docs/dev/recomp-support.md.
"""

from __future__ import annotations

import json
import logging
import pathlib
import re
import unicodedata
from functools import lru_cache
from typing import Any

logger = logging.getLogger(__name__)

SEED_PATH = pathlib.Path(__file__).resolve().parent.parent / 'data' / 'native_ports.json'
_HASH_ALGOS = {'md5': 'file_md5', 'sha1': 'file_sha1', 'crc32': 'file_crc'}
_NON_ALNUM = re.compile(r'[^a-z0-9]+')
_SAFE_URL = re.compile(r'^https://[^\s/]+/\S*$')


def normalize_title(value: str | None) -> str:
    """Case, accents and punctuation folded; a trailing ', The' moved to the front."""
    text = unicodedata.normalize('NFKD', value or '')
    text = ''.join(ch for ch in text if not unicodedata.combining(ch)).lower().strip()
    # No-Intro style "Legend of Zelda, The - Majora's Mask".
    text = re.sub(r'^(.*?), the(\s*[-:]|$)', r'the \1\2', text)
    return _NON_ALNUM.sub(' ', text).strip()


@lru_cache(maxsize=1)
def seed_ports() -> tuple[dict[str, Any], ...]:
    """The curated list; an unreadable file yields no ports, never an error."""
    try:
        data = json.loads(SEED_PATH.read_text(encoding='utf-8'))
    except (OSError, ValueError) as exc:
        logger.warning('[NATIVE PORTS] seed list unreadable: %s', exc)
        return ()
    ports = []
    for raw in data.get('ports') or []:
        if not isinstance(raw, dict) or not raw.get('slug') or not raw.get('platform'):
            continue
        url = raw.get('project_url') or ''
        if not _SAFE_URL.match(url):
            continue
        hashes = [
            {**h, 'algo': str(h.get('algo', '')).lower(), 'value': str(h.get('value', '')).lower()}
            for h in raw.get('accepted_hashes') or []
            if isinstance(h, dict) and str(h.get('algo', '')).lower() in _HASH_ALGOS and h.get('value')
        ]
        ports.append({
            **raw,
            'accepted_hashes': hashes,
            '_titles': frozenset(normalize_title(t) for t in raw.get('titles') or [] if t),
        })
    return tuple(ports)


def _platform_key(game) -> str | None:
    platform = getattr(getattr(getattr(game, 'library', None), 'platform', None), 'name', None)
    return str(platform) if platform else None


def _rom_status(game, port: dict[str, Any]) -> str:
    """``verified`` when the stored dump hash is accepted, ``mismatch`` when the
    port lists hashes and the game has a hash of that kind that is not among
    them, otherwise ``unverified`` (no hash on file, or none published)."""
    accepted = port['accepted_hashes']
    if not accepted:
        return 'unverified'
    compared = False
    for item in accepted:
        stored = getattr(game, _HASH_ALGOS[item['algo']], None)
        if not stored:
            continue
        compared = True
        if str(stored).lower() == item['value']:
            return 'verified'
    return 'mismatch' if compared else 'unverified'


def native_ports_for(game) -> list[dict[str, Any]]:
    """Ports for the details payload: ``[]`` when none apply."""
    if game is None:
        return []
    platform = _platform_key(game)
    if not platform:
        return []
    name = normalize_title(getattr(game, 'name', None))
    if not name:
        return []
    out = []
    for port in seed_ports():
        if port['platform'] != platform or name not in port['_titles']:
            continue
        out.append({
            'slug': port['slug'],
            'name': port.get('name') or port['slug'],
            'project_url': port['project_url'],
            'license': port.get('license'),
            'requires': port.get('requires'),
            'os': list(port.get('os') or []),
            'rom_status': _rom_status(game, port),
        })
    return out


def port_title_filters() -> dict[str, set[str]]:
    """``{platform: {lowercased seed titles}}`` for the ``play_mode=port`` filter."""
    filters: dict[str, set[str]] = {}
    for port in seed_ports():
        names = {str(t).strip().lower() for t in port.get('titles') or [] if t}
        filters.setdefault(port['platform'], set()).update(names)
    return filters
