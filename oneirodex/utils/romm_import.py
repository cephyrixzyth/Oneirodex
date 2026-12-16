"""Move over from RomM: one library per RomM platform, plus RomM's matches.

The admin gives RomM's address, an API token (or a username and password; a
read-only account is enough) and where RomM's library folder is mounted in
Oneirodex. Oneirodex then:

1. lists RomM's platforms and finds each one's ROM folder under that mount
   (RomM uses either ``<library>/roms/<platform>`` or ``<library>/<platform>/roms``),
2. creates a library for each platform picked and queues its first scan, and
3. keeps RomM's IGDB matches (file name -> IGDB ID) so folders the scan could
   not identify can be matched in one click with "Use RomM's matches".

Nothing is written to RomM. The password is used for this request only and
never stored.
"""
from __future__ import annotations

import base64
import os
from pathlib import Path

from sqlalchemy import select

from oneirodex.models import GlobalSettings, Library, UnmatchedFolder
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.db_session import native_db as db

PAGE = 250
MAX_ROMS = 20000
HINTS_KEY = 'romm_match_hints'

# RomM platform slugs (its fs_slug / slug values) to Oneirodex systems.
SLUG_TO_PLATFORM = {
    'nes': 'NES', 'famicom': 'NES', 'fds': 'NES', 'snes': 'SNES', 'sfam': 'SNES',
    'n64': 'N64', 'ngc': 'NGC', 'gc': 'NGC', 'gamecube': 'NGC', 'wii': 'WII', 'wiiu': 'WII_U',
    'switch': 'SWITCH', 'gb': 'GB', 'gbc': 'GBC', 'gba': 'GBA', 'nds': 'NDS', '3ds': 'N3DS',
    'n3ds': 'N3DS', 'virtualboy': 'VB', 'virtual-boy': 'VB', 'pokemon-mini': 'POKE_MINI',
    'g-and-w': 'GAME_WATCH',
    'genesis': 'SEGA_MD', 'megadrive': 'SEGA_MD', 'genesis-slash-megadrive': 'SEGA_MD',
    'sms': 'SEGA_MS', 'mastersystem': 'SEGA_MS', 'segacd': 'SEGA_CD', 'sega32': 'SEGA_32X',
    'sega32x': 'SEGA_32X', '32x': 'SEGA_32X', 'gamegear': 'SEGA_GG', 'gg': 'SEGA_GG',
    'saturn': 'SEGA_SATURN', 'dc': 'SEGA_DC', 'dreamcast': 'SEGA_DC', 'sg1000': 'SEGA_SG1000',
    'pico': 'SEGA_PICO',
    'psx': 'PSX', 'ps': 'PSX', 'ps2': 'PS2', 'ps3': 'PS3', 'psp': 'PSP', 'psvita': 'PSVITA',
    'xbox': 'XBOX', 'xbox360': 'X360',
    'atari2600': 'ATARI_2600', 'atari5200': 'ATARI_5200', 'atari7800': 'ATARI_7800',
    'lynx': 'LYNX', 'jaguar': 'JAGUAR', 'atari-jaguar-cd': 'JAGUAR_CD', 'atari-st': 'ATARI_ST',
    'atari8bit': 'ATARI_8BIT',
    'tg16': 'PCE', 'pce': 'PCE', 'pcengine': 'PCE', 'turbografx16--1': 'PCE', 'turbografx-cd': 'PCE_CD',
    'pce-cd': 'PCE_CD', 'supergrafx': 'SUPERGRAFX', 'pc-fx': 'PCFX',
    'ngp': 'NGP', 'ngpc': 'NGPC', 'neogeoaes': 'NEOGEO', 'neogeomvs': 'NEOGEO', 'neo-geo-cd': 'NEOGEO_CD',
    'neogeocd': 'NEOGEO_CD', 'wonderswan': 'WS', 'ws': 'WS', 'wonderswan-color': 'WS',
    'colecovision': 'COLECO', 'coleco': 'COLECO', '3do': 'THREEDO', 'vectrex': 'VECTREX',
    'intellivision': 'INTV', 'odyssey-2': 'O2EM', 'odyssey2': 'O2EM', 'fairchild-channel-f': 'CHAF',
    'c64': 'VICE_X64SC', 'c128': 'VICE_X128', 'vic-20': 'VICE_XVIC', 'amiga': 'AMIGA',
    'amiga-cd32': 'AMIGA_CD32', 'msx': 'MSX', 'msx2': 'MSX', 'zxs': 'ZX_SPECTRUM',
    'zx-spectrum': 'ZX_SPECTRUM', 'acpc': 'CPC', 'appleii': 'APPLE_II', 'x68000': 'X68000',
    'pc-9800-series': 'PC_98', 'bbcmicro': 'BBC_MICRO', 'philips-cd-i': 'CD_I', 'cdi': 'CD_I',
    'arcade': 'ARCADE', 'mame': 'ARCADE', 'fbneo': 'ARCADE', 'cps1': 'ARCADE', 'cps2': 'ARCADE',
    'cps3': 'ARCADE', 'dos': 'PCDOS', 'win': 'PCWIN', 'windows': 'PCWIN', 'mac': 'MAC',
}


class RommError(RuntimeError):
    pass


def platform_for(slug: str | None) -> str | None:
    return SLUG_TO_PLATFORM.get(str(slug or '').strip().lower())


def _auth_header(token: str | None, username: str | None, password: str | None) -> dict:
    if token:
        return {'Authorization': f'Bearer {token.strip()}'}
    if username and password:
        raw = base64.b64encode(f'{username}:{password}'.encode('utf-8')).decode('ascii')
        return {'Authorization': f'Basic {raw}'}
    raise RommError('Give a RomM API token, or a username and password.')


def _get(base: str, path: str, headers: dict, params: dict | None = None):
    from oneirodex.utils.http_safe import safe_request
    from oneirodex.utils.security import validate_connector_http_url

    ok, reason = validate_connector_http_url(base)
    if not ok:
        raise RommError(
            f'Oneirodex will not call that address ({reason}). For a RomM on your own network, '
            'set ALLOW_PRIVATE_LAN_URLS=true.'
        )
    try:
        resp = safe_request('GET', base.rstrip('/') + path, validator=validate_connector_http_url,
                            headers={**headers, 'Accept': 'application/json'}, params=params,
                            timeout=20)
    except Exception as exc:  # noqa: BLE001 - network errors come in many shapes
        raise RommError(f'Could not reach RomM ({type(exc).__name__}).') from None
    if resp.status_code in (401, 403):
        raise RommError('RomM refused that login.')
    if resp.status_code != 200:
        raise RommError(f'RomM answered HTTP {resp.status_code}.')
    try:
        return resp.json()
    except ValueError:
        raise RommError('RomM did not answer with JSON. Check the address.') from None


def fetch_platforms(base: str, headers: dict) -> list[dict]:
    data = _get(base, '/api/platforms', headers)
    rows = data if isinstance(data, list) else (data or {}).get('items') or []
    out = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        slug = str(row.get('fs_slug') or row.get('slug') or '').strip()
        if not slug:
            continue
        out.append({
            'id': row.get('id'),
            'fs_slug': slug,
            'name': str(row.get('display_name') or row.get('name') or slug),
            'rom_count': int(row.get('rom_count') or 0),
            'platform': platform_for(slug) or platform_for(row.get('slug')),
        })
    return out


def fetch_roms(base: str, headers: dict, platform_id) -> list[dict]:
    """``[{fs_name, name, igdb_id}]`` for one RomM platform."""
    out: list[dict] = []
    offset = 0
    while len(out) < MAX_ROMS:
        data = _get(base, '/api/roms', headers,
                    {'platform_id': platform_id, 'limit': PAGE, 'offset': offset})
        items = data if isinstance(data, list) else (data or {}).get('items') or []
        for row in items:
            if isinstance(row, dict) and row.get('fs_name'):
                out.append({
                    'fs_name': str(row['fs_name']),
                    'name': str(row.get('name') or ''),
                    'igdb_id': row.get('igdb_id') if isinstance(row.get('igdb_id'), int) else None,
                })
        if isinstance(data, list) or len(items) < PAGE:
            break
        offset += PAGE
    return out


def find_folder(root: str, fs_slug: str) -> str | None:
    base = Path(root)
    for candidate in (base / 'roms' / fs_slug, base / fs_slug / 'roms', base / fs_slug):
        if candidate.is_dir():
            return str(candidate)
    return None


def _allowed(path: str, app) -> bool:
    if app is None:
        return True
    from oneirodex.utils.security import get_allowed_base_directories, is_safe_path

    safe, _reason = is_safe_path(path, get_allowed_base_directories(app), logger=app.logger)
    return bool(safe)


def preview(*, url: str, root: str, token=None, username=None, password=None, app=None) -> dict:
    headers = _auth_header(token, username, password)
    platforms = fetch_platforms(url, headers)
    existing = {lib.last_scan_folder for lib in db.session.execute(select(Library)).scalars()
                if getattr(lib, 'last_scan_folder', None)}
    for row in platforms:
        folder = find_folder(root, row['fs_slug']) if root else None
        row['folder'] = folder
        row['already_a_library'] = bool(folder and folder in existing)
        row['ready'] = bool(folder and row['platform'] and not row['already_a_library']
                            and _allowed(folder, app))
    return {'platforms': platforms, 'root': root}


def _settings_row():
    return db.session.execute(select(GlobalSettings).order_by(GlobalSettings.id).limit(1)).scalars().first()


def save_hints(hints: dict[str, int]) -> int:
    row = _settings_row()
    if row is None:
        return 0
    settings = dict(row.settings or {})
    merged = dict(settings.get(HINTS_KEY) or {})
    merged.update(hints)
    if len(merged) > MAX_ROMS:
        merged = dict(list(merged.items())[-MAX_ROMS:])
    settings[HINTS_KEY] = merged
    row.settings = settings
    db.session.commit()
    return len(merged)


def hint_key(name: str) -> str:
    return os.path.basename(str(name or '').rstrip('/\\')).strip().lower()


def run_import(*, url: str, root: str, slugs: list[str], app=None, token=None, username=None,
               password=None, start_scan=None) -> dict:
    """Create a library per picked platform, queue scans, keep RomM's IGDB matches."""
    headers = _auth_header(token, username, password)
    picked = {str(slug) for slug in slugs or []}
    created, skipped, hints = [], [], {}
    for row in preview(url=url, root=root, token=token, username=username, password=password,
                       app=app)['platforms']:
        if row['fs_slug'] not in picked:
            continue
        if not row['ready']:
            skipped.append({'fs_slug': row['fs_slug'], 'reason': (
                'already a library' if row['already_a_library']
                else 'no matching Oneirodex system' if not row['platform']
                else 'folder not found under the RomM library path' if not row['folder']
                else 'folder is outside the allowed library locations')})
            continue
        for rom in fetch_roms(url, headers, row['id']):
            if rom['igdb_id']:
                hints[hint_key(rom['fs_name'])] = rom['igdb_id']
        library = Library(name=f"{row['name']} (from RomM)"[:120],
                          platform=LibraryPlatform[row['platform']],
                          last_scan_folder=row['folder'])
        db.session.add(library)
        db.session.commit()
        status = None
        try:
            if start_scan is None:
                from oneirodex.utils.scan_queue import start_or_queue_scan as start_scan_fn
            else:
                start_scan_fn = start_scan
            result = start_scan_fn(folder_path=row['folder'], library_uuid=library.uuid,
                                   queue_policy='queue', allow_force=False, app=app)
            status = (result or {}).get('status')
        except Exception:  # noqa: BLE001 - the library stays; the scan can be run by hand
            status = 'not_queued'
        created.append({'fs_slug': row['fs_slug'], 'library_uuid': library.uuid,
                        'name': library.name, 'folder': row['folder'], 'scan': status})
    kept = save_hints(hints) if hints else 0
    return {'created': created, 'skipped': skipped, 'match_hints': kept}


def unmatched_with_hints(limit: int = 500) -> list[dict]:
    row = _settings_row()
    hints = dict(((row.settings or {}) if row else {}).get(HINTS_KEY) or {})
    if not hints:
        return []
    out = []
    folders = db.session.execute(
        select(UnmatchedFolder).where(UnmatchedFolder.status == 'Unmatched')
    ).scalars().all()
    for folder in folders:
        igdb_id = hints.get(hint_key(folder.folder_path))
        if igdb_id and folder.library_uuid:
            out.append({'folder_path': folder.folder_path, 'library_uuid': folder.library_uuid,
                        'igdb_id': int(igdb_id)})
            if len(out) >= limit:
                break
    return out


def apply_hints(app, actor, *, limit: int = 200, identify=None) -> dict:
    """Identify unmatched folders RomM had already matched, by IGDB ID."""
    from types import SimpleNamespace

    if identify is None:
        from oneirodex.runtime_native.manual_identify_mutations import ManualIdentifyMutationData

        data = ManualIdentifyMutationData()

        def identify(pick):
            return data.quick(app, None, SimpleNamespace(
                full_disk_path=pick['folder_path'], library_uuid=pick['library_uuid'],
                igdb_id=pick['igdb_id']), actor)

    matched, failed = 0, []
    for pick in unmatched_with_hints(limit):
        result = identify(pick)
        if isinstance(result, dict) and 'error' not in result:
            matched += 1
        else:
            failed.append({'folder_path': pick['folder_path'],
                           'error': (result or {}).get('error') if isinstance(result, dict) else 'failed'})
    return {'matched': matched, 'failed': failed[:50]}
