"""Short-code / QR device pairing for the companion and thin clients (INSP-12).

Pasting an API token into a TV box or a handheld is the worst part of setting
one up. Pairing replaces it with a device-code flow:

1. The device calls ``start`` (no sign-in) with its name. It gets a short code,
   a pairing id and a poll secret, and shows the code plus a QR of the
   approve link.
2. A signed-in member opens that link (or types the code on the Pair a device
   page) and approves. Approval only records who approved.
3. The device calls ``claim`` with the pairing id and poll secret. The first
   claim after approval mints the API token for the approving member and
   marks the pairing used, so the secret is shown exactly once.

Codes live ten minutes. The number of open pairings is capped so the
anonymous start cannot grow the table without bound.
"""

from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, func, select, text

from oneirodex.models import DevicePairing, User
from oneirodex.runtime_native.db_session import native_db as db

CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
CODE_LENGTH = 8
TTL = timedelta(minutes=10)
MAX_OPEN = 50
PRESETS = ('companion', 'thin', 'handheld')
#: Serializes ``start_pairing`` so the open-pairings cap is counted and
#: inserted as one step.
_PAIRING_START_LOCK_KEY = 0x6F64_7061_6972  # "odpair"


class PairingError(Exception):
    def __init__(self, message: str, code: str = 'bad_request'):
        super().__init__(message)
        self.code = code


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _hash(secret: str) -> str:
    return hashlib.sha256(secret.encode('utf-8')).hexdigest()


def normalize_code(value: str | None) -> str:
    return ''.join(ch for ch in str(value or '').upper() if ch in CODE_ALPHABET)


def format_code(code: str) -> str:
    return f'{code[:4]}-{code[4:]}' if len(code) == CODE_LENGTH else code


def _purge_expired() -> None:
    db.session.execute(delete(DevicePairing).where(DevicePairing.expires_at < _now() - TTL))


def start_pairing(device_name: str | None, preset: str | None = None) -> dict:
    name = ' '.join(str(device_name or '').split())[:100] or 'New device'
    preset = (preset or 'companion').strip().lower()
    if preset not in PRESETS:
        raise PairingError('Unknown device kind')
    db.session.execute(
        text('SELECT pg_advisory_xact_lock(:lock_key)'),
        {'lock_key': _PAIRING_START_LOCK_KEY},
    )
    _purge_expired()
    open_count = db.session.execute(
        select(func.count()).select_from(DevicePairing).where(
            DevicePairing.status.in_(('pending', 'approved')),
            DevicePairing.expires_at > _now(),
        )
    ).scalar_one()
    if open_count >= MAX_OPEN:
        raise PairingError('Too many devices are pairing right now. Try again in a few minutes.',
                           'rate_limited')
    code = ''.join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
    poll_secret = secrets.token_urlsafe(32)
    row = DevicePairing(
        pairing_id=str(uuid.uuid4()),
        code=code,
        poll_secret_hash=_hash(poll_secret),
        device_name=name,
        preset=preset,
        status='pending',
        expires_at=_now() + TTL,
    )
    db.session.add(row)
    db.session.commit()
    return {
        'pairing_id': row.pairing_id,
        'code': format_code(code),
        'poll_secret': poll_secret,
        'expires_in': int(TTL.total_seconds()),
        'approve_path': f'/pair?code={code}',
    }


def _open_by_code(code: str) -> DevicePairing:
    normalized = normalize_code(code)
    if len(normalized) != CODE_LENGTH:
        raise PairingError('Enter the 8-character code shown on the device')
    row = db.session.execute(
        select(DevicePairing).where(
            DevicePairing.code == normalized,
            DevicePairing.status == 'pending',
        )
    ).scalars().first()
    if row is None or _aware(row.expires_at) <= _now():
        raise PairingError('That code has expired or was already used', 'not_found')
    return row


def describe_code(code: str) -> dict:
    row = _open_by_code(code)
    return {'device_name': row.device_name, 'preset': row.preset, 'code': format_code(row.code)}


def approve_pairing(user, code: str) -> dict:
    row = _open_by_code(code)
    row.status = 'approved'
    row.user_id = user.id
    db.session.commit()
    return {'device_name': row.device_name, 'approved': True}


def claim_pairing(pairing_id: str, poll_secret: str) -> dict:
    """``{status}`` while waiting; ``{status: 'paired', token, ...}`` once, after approval."""
    # Lock the row: two claims arriving together must not both mint a token.
    row = db.session.execute(
        select(DevicePairing).where(DevicePairing.pairing_id == str(pairing_id or ''))
        .with_for_update()
    ).scalars().first()
    if row is None or not secrets.compare_digest(row.poll_secret_hash, _hash(str(poll_secret or ''))):
        raise PairingError('Unknown pairing', 'not_found')
    if row.status == 'claimed':
        raise PairingError('This pairing was already used', 'conflict')
    if _aware(row.expires_at) <= _now():
        return {'status': 'expired'}
    if row.status != 'approved' or row.user_id is None:
        return {'status': 'pending'}
    user = db.session.get(User, row.user_id)
    if user is None or not getattr(user, 'state', True):
        return {'status': 'expired'}
    from oneirodex.utils.api_tokens import (
        TOKEN_SCOPE_PRESETS,
        forbidden_scopes_for_role,
        generate_api_token,
    )

    # A child account's device gets the preset minus what the role may not hold.
    denied = forbidden_scopes_for_role(getattr(user, 'role', None))
    scopes = [s for s in TOKEN_SCOPE_PRESETS[row.preset]['scopes'] if s not in denied]
    token, raw = generate_api_token(user, f'Paired: {row.device_name}'[:100], scopes)
    row.status = 'claimed'
    db.session.commit()
    return {
        'status': 'paired',
        'token': raw,
        'token_prefix': token.token_prefix,
        'user_name': getattr(user, 'name', None),
    }
