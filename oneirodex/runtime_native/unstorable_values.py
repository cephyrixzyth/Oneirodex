"""Request values the database cannot hold are the caller's mistake.

PostgreSQL text has no NUL character, and a column refuses a number out of its
range or text of the wrong kind. Those reached the handlers and came back as
"Something went wrong on our end"; they are answered as a bad request instead.
"""
from __future__ import annotations

from typing import Any

MESSAGE = 'The request holds a value that cannot be stored.'


def url_has_nul(scope) -> bool:
    """Whether the path or query string of an HTTP scope carries a NUL."""
    return '\x00' in scope.get('path', '') or b'%00' in scope.get('query_string', b'')


def json_has_nul(value: Any) -> bool:
    """Whether any text in decoded JSON carries a NUL."""
    if isinstance(value, str):
        return '\x00' in value
    if isinstance(value, dict):
        return any(json_has_nul(key) or json_has_nul(item) for key, item in value.items())
    if isinstance(value, list):
        return any(json_has_nul(item) for item in value)
    return False


def is_unstorable(exc: BaseException) -> bool:
    """Whether the database driver refused a value rather than failed."""
    from sqlalchemy.exc import DataError

    return isinstance(exc, DataError) or (
        isinstance(exc, ValueError) and 'cannot contain NUL' in str(exc)
    )


async def send_bad_request(scope, receive, send, headers: dict | None = None) -> None:
    from starlette.responses import JSONResponse

    from oneirodex.utils.api_contract import api_error_payload

    payload, status = api_error_payload(MESSAGE, code='bad_request')
    await JSONResponse(payload, status_code=status, headers=headers)(scope, receive, send)
