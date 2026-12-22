"""One-time setup code for a fresh install.

Until the first administrator exists, whoever reaches the setup page first
could create that account. A server exposed on the network (an Unraid port
mapping, a VPS) would hand admin to a stranger. So the first page of setup
asks for a short code that only the person who can read the container log
knows.

* The code is created the first time it is needed and printed to the log
  (``docker logs oneirodex | grep -i "setup code"``). Every process prints the
  same code because it is kept in the global settings row, not in memory.
* ``ONEIRODEX_SETUP_CODE`` sets it yourself (an Unraid template field, an
  automated install). ``ONEIRODEX_SETUP_CODE_REQUIRED=false`` turns the check
  off for a trusted network.
* The code is forgotten as soon as the first administrator is created.
"""
from __future__ import annotations

import hmac
import logging
import os
import secrets

logger = logging.getLogger(__name__)

_KEY = 'setup_code'
# No 0/O, 1/I/L: the code is read from a terminal and typed by hand.
_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
_LENGTH = 10


def required() -> bool:
    raw = (os.getenv('ONEIRODEX_SETUP_CODE_REQUIRED') or '').strip().lower()
    return raw not in ('0', 'false', 'no', 'off')


def normalize(value) -> str:
    return ''.join(ch for ch in str(value or '').upper() if ch.isalnum())


def _env_code() -> str:
    return normalize(os.getenv('ONEIRODEX_SETUP_CODE'))


def _generate() -> str:
    return ''.join(secrets.choice(_ALPHABET) for _ in range(_LENGTH))


def display(code: str) -> str:
    """``ABCDE-FGHJK``: easier to read aloud and to type."""
    return f'{code[:5]}-{code[5:]}' if len(code) == _LENGTH else code


def _announce(code: str) -> None:
    line = f'Oneirodex setup code: {display(code)}'
    # print as well as log: the operator greps `docker logs`, and logging may
    # be configured above INFO.
    print(f'[SETUP] {line} (enter it on the first setup page)', flush=True)
    logger.warning(line)


def ensure_code(*, announce: bool = False) -> str | None:
    """The current code, creating and printing one if none exists yet.

    Returns None when the check is off or setup is already done.
    """
    if not required():
        return None
    from oneirodex.utils.setup import is_setup_required

    if not is_setup_required():
        return None
    env = _env_code()
    if env:
        return env
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.global_settings import global_settings_row_or_create

    row = global_settings_row_or_create()
    data = dict(row.settings or {})
    code = normalize(data.get(_KEY))
    created = False
    if not code:
        code = _generate()
        data[_KEY] = code
        row.settings = data
        db.session.commit()
        created = True
    if created or announce:
        _announce(code)
    return code


def check(submitted) -> bool:
    """True when ``submitted`` matches, or when no code is required."""
    expected = ensure_code()
    if expected is None:
        return True
    given = normalize(submitted)
    # Bytes, not str: compare_digest raises on non-ASCII text.
    return bool(given) and hmac.compare_digest(given.encode('utf-8'), expected.encode('utf-8'))


def forget() -> None:
    """Drop the stored code once the first administrator exists. No commit."""
    from oneirodex.utils.global_settings import global_settings_row

    row = global_settings_row()
    if row is None or not row.settings or _KEY not in row.settings:
        return
    data = dict(row.settings)
    data.pop(_KEY, None)
    row.settings = data
