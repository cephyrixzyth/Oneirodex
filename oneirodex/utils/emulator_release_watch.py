"""Read-only release observations for a fixed set of upstream projects."""
from __future__ import annotations

import asyncio
import json
import time
from datetime import datetime, timezone

import httpx2 as httpx

PROJECTS = {
    'retroarch': 'libretro/RetroArch', 'emulatorjs': 'EmulatorJS/EmulatorJS', 'ruffle': 'ruffle-rs/ruffle',
    'pcsx2': 'PCSX2/pcsx2', 'ppsspp': 'hrydgard/ppsspp', 'cemu': 'cemu-project/Cemu', 'melonds': 'melonDS-emu/melonDS',
    'mgba': 'mgba-emu/mgba', 'flycast': 'flyinghead/flycast', 'xemu': 'xemu-project/xemu',
    'vita3k': 'Vita3K/Vita3K', 'scummvm': 'scummvm/scummvm',
}
SUCCESS_TTL = 6 * 60 * 60
RETRY_TTL = 15 * 60
MAX_RESPONSE_BYTES = 2 * 1024 * 1024


class EmulatorReleaseWatch:
    def __init__(self):
        self._cache = {}
        self._locks = {channel: asyncio.Lock() for channel in ('stable', 'prerelease')}

    async def read(self, channel):
        async with self._locks[channel]:
            rows = await asyncio.gather(*(self._read_project(key, repo, channel)
                                          for key, repo in PROJECTS.items()))
        return {'channel': channel, 'projects': rows}

    async def _read_project(self, key, repo, channel):
        cache_key = (key, channel)
        expires, previous = self._cache.get(cache_key, (0, {}))
        now = time.monotonic()
        if now < expires:
            return previous
        observed = datetime.now(timezone.utc).isoformat()
        status, tag = await self._fetch(repo, channel)
        success = status in ('available', 'none')
        row = {
            'project': key,
            'upstream_url': f'https://github.com/{repo}/releases',
            'tag': tag if success else previous.get('tag'),
            'observed_at': observed if success else previous.get('observed_at'),
            'checked_at': observed,
            'status': status,
        }
        self._cache[cache_key] = (now + (SUCCESS_TTL if success else RETRY_TTL), row)
        return row

    async def _fetch(self, repo, channel):
        suffix = 'latest' if channel == 'stable' else '?per_page=10'
        url = f'https://api.github.com/repos/{repo}/releases'
        url += f'/{suffix}' if channel == 'stable' else suffix
        try:
            async with asyncio.timeout(6), httpx.AsyncClient(follow_redirects=False, trust_env=False) as client:
                async with client.stream('GET', url, headers={'Accept': 'application/vnd.github+json'}) as response:
                    if response.status_code == 429 or (
                        response.status_code == 403 and response.headers.get('X-RateLimit-Remaining') == '0'
                    ):
                        return 'rate_limited', None
                    if channel == 'stable' and response.status_code == 404:
                        return 'none', None
                    if response.status_code != 200:
                        return 'unavailable', None
                    body = bytearray()
                    async for chunk in response.aiter_bytes():
                        if len(body) + len(chunk) > MAX_RESPONSE_BYTES:
                            return 'unavailable', None
                        body.extend(chunk)
            payload = json.loads(body)
        except (httpx.HTTPError, TimeoutError, ValueError):
            return 'unavailable', None

        if channel == 'stable':
            if not isinstance(payload, dict) or payload.get('draft') or payload.get('prerelease'):
                return 'unavailable', None
            release = payload
        else:
            if not isinstance(payload, list):
                return 'unavailable', None
            release = next((item for item in payload if isinstance(item, dict)
                            and item.get('prerelease') and not item.get('draft')), None)
            if release is None:
                return 'none', None
        tag = release.get('tag_name')
        return ('available', tag) if isinstance(tag, str) and 0 < len(tag) <= 160 else ('unavailable', None)
