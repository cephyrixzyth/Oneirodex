"""Recompiled native ports as a way to play a ROM game (RECOMP-01).

A curated seed list (``oneirodex/data/native_ports.json``) names well-known
ports, the system and titles they recompile, and the ROM dumps they accept.
A port is attached to a game read-only: same system, same title. The game's
stored ROM hashes (``file_md5`` / ``file_sha1`` / ``file_crc``, filled by the
scan's rehash) then say whether the household's own dump is the one the port
accepts. Nothing here downloads, installs or links to game data; the details
page names the project and links its page. See docs/dev/recomp-support.md.

Librarians can add their own ports (Admin > Play > Native ports). Those live
in the GlobalSettings JSON under ``native_ports_custom``, pass the same
validation as the seed list, and may also be attached to specific games by
UUID when titles differ.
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
_SLUG = re.compile(r'^[a-z0-9][a-z0-9-]{1,47}$')
_HEX = {'md5': re.compile(r'^[0-9a-f]{32}$'), 'sha1': re.compile(r'^[0-9a-f]{40}$'),
        'crc32': re.compile(r'^[0-9a-f]{8}$')}
_UUID = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
CUSTOM_KEY = 'native_ports_custom'
MAX_CUSTOM_PORTS = 200
OS_NAMES = ('windows', 'linux', 'macos')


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


def _clean_text(value: Any, limit: int) -> str:
    return ' '.join(str(value or '').split())[:limit]


def validate_custom_port(raw: Any, *, platforms: set[str] | None = None) -> dict[str, Any]:
    """One librarian port, cleaned; raises ``ValueError`` with a sentence."""
    if not isinstance(raw, dict):
        raise ValueError('Each port must be an object.')
    name = _clean_text(raw.get('name'), 120)
    if not name:
        raise ValueError('Give the port a name.')
    slug = str(raw.get('slug') or '').strip().lower() or _NON_ALNUM.sub('-', normalize_title(name)).strip('-')
    slug = slug[:48].strip('-')
    if not _SLUG.match(slug):
        raise ValueError(f'"{name}" needs a short id of letters, digits and dashes.')
    platform = str(raw.get('platform') or '').strip()
    if not platform or (platforms is not None and platform not in platforms):
        raise ValueError(f'Pick the system "{name}" recompiles.')
    url = str(raw.get('project_url') or '').strip()
    if not _SAFE_URL.match(url) or len(url) > 500:
        raise ValueError(f'The project link for "{name}" must be an https:// address.')
    titles = []
    for title in raw.get('titles') or []:
        cleaned = _clean_text(title, 200)
        if cleaned and cleaned not in titles:
            titles.append(cleaned)
    game_uuids = []
    for value in raw.get('game_uuids') or []:
        text = str(value or '').strip().lower()
        if not _UUID.match(text):
            raise ValueError(f'"{value}" is not a game ID.')
        if text not in game_uuids:
            game_uuids.append(text)
    if not titles and not game_uuids:
        raise ValueError(f'List at least one game title or game ID for "{name}".')
    hashes = []
    for item in raw.get('accepted_hashes') or []:
        if not isinstance(item, dict):
            raise ValueError('Each accepted hash needs a kind and a value.')
        algo = str(item.get('algo') or '').strip().lower()
        value = str(item.get('value') or '').strip().lower()
        if algo not in _HEX or not _HEX[algo].match(value):
            raise ValueError(f'"{value}" is not a valid {algo or "hash"} value.')
        entry = {'algo': algo, 'value': value}
        region = _clean_text(item.get('region'), 40)
        if region:
            entry['region'] = region
        hashes.append(entry)
    os_list = [name_ for name_ in OS_NAMES if name_ in (raw.get('os') or [])]
    return {
        'slug': slug,
        'name': name,
        'platform': platform,
        'titles': titles[:20],
        'game_uuids': game_uuids[:200],
        'project_url': url,
        'license': _clean_text(raw.get('license'), 60) or None,
        'requires': _clean_text(raw.get('requires'), 80) or None,
        'accepted_hashes': hashes[:20],
        'rom_handoff': 'picker',
        'os': os_list,
        'source': 'librarian',
    }


def validate_custom_ports(items: Any, *, platforms: set[str] | None = None) -> list[dict[str, Any]]:
    if not isinstance(items, list):
        raise ValueError('Send a list of ports.')
    if len(items) > MAX_CUSTOM_PORTS:
        raise ValueError(f'Keep it to {MAX_CUSTOM_PORTS} ports.')
    cleaned = [validate_custom_port(item, platforms=platforms) for item in items]
    seen = {port['slug'] for port in seed_ports()}
    for port in cleaned:
        if port['slug'] in seen:
            raise ValueError(f'The id "{port["slug"]}" is already used; pick another.')
        seen.add(port['slug'])
    return cleaned


def custom_ports() -> list[dict[str, Any]]:
    """Librarian ports as stored; an unreadable entry is skipped, never an error."""
    try:
        from oneirodex.utils.global_settings import global_settings_row

        row = global_settings_row()
        stored = (row.settings or {}).get(CUSTOM_KEY) if row is not None else None
    except Exception as exc:  # noqa: BLE001 -- ports are an extra, never a failure
        logger.warning('[NATIVE PORTS] custom ports unreadable: %s', exc)
        return []
    out = []
    for raw in stored if isinstance(stored, list) else []:
        try:
            out.append(validate_custom_port(raw))
        except ValueError:
            continue
    return out


def save_custom_ports(items: Any, *, platforms: set[str] | None = None) -> list[dict[str, Any]]:
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.global_settings import global_settings_row_or_create

    cleaned = validate_custom_ports(items, platforms=platforms)
    row = global_settings_row_or_create()
    settings = dict(row.settings or {})
    settings[CUSTOM_KEY] = cleaned
    row.settings = settings
    db.session.commit()
    return cleaned


def all_ports() -> tuple[dict[str, Any], ...]:
    extra = []
    for port in custom_ports():
        extra.append({
            **port,
            '_titles': frozenset(normalize_title(t) for t in port['titles']),
            '_game_uuids': frozenset(port['game_uuids']),
        })
    return seed_ports() + tuple(extra)


def native_ports_for(game, *, with_packages: bool = True) -> list[dict[str, Any]]:
    """Ports for the details payload: ``[]`` when none apply.

    With ``with_packages`` each port also lists the builds the operator
    placed in a ``Ports/<slug>/`` folder (see ``native_port_packages``), as
    ``packages: [{os, filename, size}]``; the server path stays private.
    """
    if game is None:
        return []
    platform = _platform_key(game)
    name = normalize_title(getattr(game, 'name', None))
    game_uuid = str(getattr(game, 'uuid', '') or '').lower()
    out = []
    for port in all_ports():
        attached = bool(game_uuid) and game_uuid in port.get('_game_uuids', ())
        by_title = bool(platform and name) and port['platform'] == platform and name in port['_titles']
        if not (attached or by_title):
            continue
        out.append({
            'slug': port['slug'],
            'name': port.get('name') or port['slug'],
            'project_url': port['project_url'],
            'license': port.get('license'),
            'requires': port.get('requires'),
            'os': list(port.get('os') or []),
            'rom_status': _rom_status(game, port),
            'source': port.get('source') or 'seed',
        })
    if with_packages and out:
        from oneirodex.utils.native_port_packages import port_packages
        rom_path = getattr(game, 'full_disk_path', None)
        for item in out:
            item['packages'] = [
                {'os': pkg['os'], 'filename': pkg['filename'], 'size': pkg['size']}
                for pkg in port_packages(rom_path, item['slug'])
            ]
    return out


def port_title_filters() -> dict[str, set[str]]:
    """``{platform: {normalized titles}}`` for the ``play_mode=port`` filter.

    Titles are folded with :func:`normalize_title`, the same rule the details
    page uses, so a game shows in the filter exactly when its page lists a port.
    """
    filters: dict[str, set[str]] = {}
    for port in all_ports():
        names = {normalize_title(t) for t in port.get('titles') or [] if t}
        filters.setdefault(port['platform'], set()).update(name for name in names if name)
    return filters


def port_game_uuids() -> set[str]:
    """Games a librarian attached a port to by ID, for ``play_mode=port``."""
    return {uuid for port in all_ports() for uuid in port.get('_game_uuids', ())}
