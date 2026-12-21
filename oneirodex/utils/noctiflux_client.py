"""Signed client for a Noctiflux server's API.

Noctiflux (a self-hosted file-processing server) signs every API request with
HMAC-SHA256 over ``METHOD:PATH:TIMESTAMP:NONCE:BODY_HASH`` using its API token,
sent as ``X-Timestamp``, ``X-Nonce`` and ``X-Signature``. ``PATH`` excludes the
query string, and ``BODY_HASH`` is the hex SHA-256 of the body, or empty when
there is no body. Each nonce is accepted once and the clock skew allowed is a
few minutes, so a request is signed right before it is sent.

Every call goes through :func:`safe_request` with the connector URL policy, so
a Noctiflux server on the LAN works when ``ALLOW_PRIVATE_LAN_URLS`` is on and a
redirect cannot walk the request somewhere else.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import time
from typing import Any
from urllib.parse import quote, urlencode, urlsplit

import requests

from oneirodex.utils.http_safe import safe_request
from oneirodex.utils.security import validate_connector_http_url

DEFAULT_TIMEOUT = 20
#: Receipts and listings are small; a body past this is not something we asked for.
MAX_RESPONSE_BYTES = 4 * 1024 * 1024


class NoctifluxError(Exception):
    """Noctiflux answered with an error, or could not be reached."""

    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


def sign(token: str, method: str, path: str, body: bytes, *, timestamp: int | None = None,
         nonce: str | None = None) -> dict[str, str]:
    """Return the three signature headers for one request."""
    stamp = str(int(time.time()) if timestamp is None else int(timestamp))
    nonce = nonce or secrets.token_hex(16)
    body_hash = hashlib.sha256(body).hexdigest() if body else ''
    message = ':'.join([method.upper(), path, stamp, nonce, body_hash]).encode('utf-8')
    signature = hmac.new(token.encode('utf-8'), message, hashlib.sha256).hexdigest()
    return {'X-Timestamp': stamp, 'X-Nonce': nonce, 'X-Signature': signature}


class NoctifluxClient:
    """A few signed calls against one Noctiflux server."""

    def __init__(self, base_url: str, token: str, *, validator=validate_connector_http_url,
                 session: requests.Session | None = None, timeout: int = DEFAULT_TIMEOUT):
        if not base_url or not token:
            raise NoctifluxError('Noctiflux is not configured')
        self.base_url = base_url.rstrip('/')
        self.token = token
        self.validator = validator
        self.session = session or requests.Session()
        self.timeout = timeout

    # -- transport ---------------------------------------------------------

    def _path(self, path: str) -> str:
        prefix = urlsplit(self.base_url).path.rstrip('/')
        return prefix + path

    def request(self, method: str, path: str, *, body: Any = None, query: dict | None = None,
                raw: bool = False):
        """Send one signed request. Returns parsed JSON, ``None`` for an empty
        reply, or the raw bytes when ``raw`` is set."""
        method = method.upper()
        data = b'' if body is None else json.dumps(body, separators=(',', ':')).encode('utf-8')
        signed_path = self._path(path)
        url = self.base_url + quote(path, safe='/:@-._~!$&\'()*+,;=')
        if query:
            url += '?' + urlencode(query)
        headers = sign(self.token, method, signed_path, data)
        headers['Accept'] = 'application/json'
        if data:
            headers['Content-Type'] = 'application/json'
        try:
            response = safe_request(
                method, url, validator=self.validator, session=self.session,
                data=data or None, headers=headers, timeout=self.timeout, stream=True,
            )
        except requests.RequestException as exc:
            raise NoctifluxError(f'Noctiflux could not be reached: {type(exc).__name__}') from None
        except Exception as exc:  # BlockedOutboundUrl and friends
            raise NoctifluxError(str(exc) or 'Noctiflux URL was refused') from None
        with response:
            content = _bounded_content(response)
            if response.status_code >= 400:
                raise NoctifluxError(_error_text(response.status_code, content), response.status_code)
        if raw:
            return content
        if not content.strip():
            return None
        try:
            return json.loads(content)
        except ValueError:
            raise NoctifluxError('Noctiflux sent a reply that is not JSON') from None

    # -- calls -------------------------------------------------------------

    def status(self) -> dict:
        data = self.request('GET', '/api/status')
        return data if isinstance(data, dict) else {}

    def blueprints(self) -> list[dict]:
        data = self.request('GET', '/api/blueprints')
        if isinstance(data, dict):
            data = data.get('blueprints')
        return [row for row in data or [] if isinstance(row, dict)]

    def workers(self) -> list[dict]:
        data = self.request('GET', '/api/workers')
        if isinstance(data, dict):
            data = data.get('workers')
        return [row for row in data or [] if isinstance(row, dict)]

    def import_blueprint(self, blueprint: dict) -> dict:
        data = self.request('POST', '/api/blueprints/import', body=blueprint)
        return data if isinstance(data, dict) else {}

    def submit(self, paths: list[str], blueprint: str, variables: dict[str, str] | None = None) -> None:
        body: dict[str, Any] = {'paths': list(paths), 'blueprint': blueprint}
        if variables:
            body['variables'] = {str(k): str(v) for k, v in variables.items()}
        self.request('POST', '/api/files', body=body)

    def search(self, path: str, *, limit: int = 20) -> list[dict]:
        data = self.request('POST', '/api/files/search',
                            body={'path': path, 'order': 'newest', 'limit': limit})
        return [row for row in data or [] if isinstance(row, dict)]

    def file(self, file_id: str) -> dict:
        data = self.request('GET', f'/api/files/{file_id}')
        return data if isinstance(data, dict) else {}

    def download(self, file_id: str) -> bytes:
        return self.request('GET', f'/api/files/{file_id}/download', raw=True)

    def forget(self, file_ids: list[str]) -> None:
        self.request('POST', '/api/files/delete', body={'ids': list(file_ids), 'from_disk': False})

    def cancel(self, file_ids: list[str]) -> None:
        self.request('POST', '/api/files/cancel', body={'ids': list(file_ids)})


def _bounded_content(response) -> bytes:
    chunks = []
    total = 0
    for chunk in response.iter_content(64 * 1024):
        total += len(chunk)
        if total > MAX_RESPONSE_BYTES:
            raise NoctifluxError('Noctiflux sent more than expected')
        chunks.append(chunk)
    return b''.join(chunks)


def _error_text(status: int, content: bytes) -> str:
    try:
        parsed = json.loads(content)
        if isinstance(parsed, dict) and isinstance(parsed.get('error'), str):
            return f'Noctiflux: {parsed["error"]} (HTTP {status})'
    except ValueError:
        pass
    if status == 401:
        return 'Noctiflux refused the API token (HTTP 401). Check the token and that the clocks agree.'
    if status == 403:
        return ('Noctiflux refused the address (HTTP 403). It only answers requests addressed to '
                'localhost or 127.0.0.1 on its own port; see "Reaching Noctiflux" in docs/admin/noctiflux.md.')
    if status == 404:
        return 'Noctiflux answered 404. Is its API turned on under API settings?'
    return f'Noctiflux answered HTTP {status}'
