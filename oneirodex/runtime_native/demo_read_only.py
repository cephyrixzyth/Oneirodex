"""Read-only public demo.

On an ``ONEIRODEX_PUBLIC_DEMO`` server every visitor shares one member
account, so anything one visitor saves, everyone sees: a changed password
would lock the rest out, and chat or requests would carry whatever the last
stranger typed. While the demo is read-only (the default; set
``ONEIRODEX_DEMO_READ_ONLY=false`` to allow changes) every change is refused
with a short explanation, except signing in and out and the play-session
heartbeats browser play needs.
"""
from __future__ import annotations

import json
import os

_TRUTHY = {'1', 'true', 'yes', 'on'}
_SAFE_METHODS = {'GET', 'HEAD', 'OPTIONS'}
ALLOWED_PATHS = frozenset({'/login', '/logout', '/api/auth/login', '/api/auth/logout'})
ALLOWED_PREFIXES = ('/api/playtime/sessions',)
MESSAGE = 'This is a read-only demo: changes are switched off. Install Oneirodex to try that part.'


def enabled() -> bool:
    if (os.getenv('ONEIRODEX_PUBLIC_DEMO') or '').strip().lower() not in _TRUTHY:
        return False
    return (os.getenv('ONEIRODEX_DEMO_READ_ONLY') or 'true').strip().lower() in _TRUTHY


def blocks(method: str, path: str) -> bool:
    if (method or '').upper() in _SAFE_METHODS or not enabled():
        return False
    if path in ALLOWED_PATHS:
        return False
    if path.startswith(ALLOWED_PREFIXES) and '/note' not in path:
        return False
    return True


async def send_refusal(send, headers: dict | None = None) -> None:
    body = json.dumps({'error': MESSAGE, 'code': 'demo_read_only'}).encode('utf-8')
    raw_headers = [
        (b'content-type', b'application/json'),
        (b'content-length', str(len(body)).encode('ascii')),
        (b'cache-control', b'no-store'),
    ]
    for key, value in (headers or {}).items():
        raw_headers.append((key.lower().encode('latin-1'), str(value).encode('latin-1')))
    await send({'type': 'http.response.start', 'status': 403, 'headers': raw_headers})
    await send({'type': 'http.response.body', 'body': body})
