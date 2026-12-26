"""Two-factor sign-in (RFC 6238 codes from an authenticator app) and passkeys.

An account with an authenticator app needs a code after its password. A passkey
stands on its own: the device checks the person (fingerprint, face or PIN), so
it already is two factors and skips both the password and the code.

The authenticator secret is encrypted with a key derived from SECRET_KEY, so a
database backup alone does not give it away. If SECRET_KEY changes without
SECRET_KEY_FALLBACKS the codes stop working; recovery codes still do.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import struct
import time
from datetime import datetime, timezone
from urllib.parse import quote, urlsplit

from sqlalchemy import func, select

from oneirodex.models import User, UserPasskey, UserSecondFactor
from oneirodex.models.orm import db

STEP_SECONDS = 30
RECOVERY_CODES = 10
MAX_PASSKEYS = 10
#: How long a half-finished sign-in or passkey prompt stays good.
PENDING_SECONDS = 300
_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'


class SecondFactorError(Exception):
    """``str(exc)`` is safe to show; ``code`` is an API error code."""

    def __init__(self, message: str, code: str = 'bad_request'):
        super().__init__(message)
        self.code = code


# -- the secret ---------------------------------------------------------------

def _boxes(config, user_id: int):
    from cryptography.fernet import Fernet, MultiFernet
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF

    def box(key):
        raw = key.encode('utf-8') if isinstance(key, str) else bytes(key)
        derived = HKDF(algorithm=hashes.SHA256(), length=32, salt=None,
                       info=f'oneirodex:second-factor:{int(user_id)}'.encode()).derive(raw)
        return Fernet(base64.urlsafe_b64encode(derived))

    keys = [config.get('SECRET_KEY'), *(config.get('SECRET_KEY_FALLBACKS') or ())]
    return MultiFernet([box(key) for key in keys if key])


def _seal(config, user_id: int, secret: bytes) -> str:
    return _boxes(config, user_id).encrypt(secret).decode('ascii')


def _open(config, row: UserSecondFactor) -> bytes | None:
    from cryptography.fernet import InvalidToken

    try:
        return _boxes(config, row.user_id).decrypt(row.secret.encode('ascii'))
    except InvalidToken:
        return None


# -- codes --------------------------------------------------------------------

def code_at(secret: bytes, step: int) -> str:
    digest = hmac.new(secret, struct.pack('>Q', step), hashlib.sha1).digest()
    offset = digest[-1] & 15
    number = struct.unpack('>I', digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return f'{number % 1_000_000:06d}'


def _matching_step(secret: bytes, code: str, *, after: int, now: float | None = None) -> int | None:
    """The step ``code`` belongs to, one step either side of now, never one used before."""
    current = int((time.time() if now is None else now) // STEP_SECONDS)
    for step in (current, current - 1, current + 1):
        if step > after and hmac.compare_digest(code_at(secret, step), code):
            return step
    return None


def _hash_recovery(code: str) -> str:
    # Sixteen random characters: too many to guess, so a plain hash is enough.
    return hashlib.sha256(code.encode('ascii', 'ignore')).hexdigest()


def _tidy(code) -> str:
    return ''.join(ch for ch in str(code or '').lower() if ch.isalnum())[:64]


def _new_recovery_codes(row: UserSecondFactor) -> list[str]:
    plain = [''.join(secrets.choice(_ALPHABET) for _ in range(16)) for _ in range(RECOVERY_CODES)]
    row.recovery = [_hash_recovery(code) for code in plain]
    return ['-'.join(code[i:i + 4] for i in range(0, 16, 4)) for code in plain]


# -- turning it on and off ----------------------------------------------------

def _row(user_id: int, *, lock: bool = False) -> UserSecondFactor | None:
    query = select(UserSecondFactor).where(UserSecondFactor.user_id == user_id)
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    return db.session.execute(query).scalar_one_or_none()


def is_on(user_id: int) -> bool:
    row = _row(user_id)
    return row is not None and row.confirmed_at is not None


def begin(user, config) -> dict:
    """A fresh secret to put in an authenticator app; nothing changes until confirm()."""
    import segno

    # Two setups at once would otherwise both insert.
    db.session.execute(select(User.id).where(User.id == user.id).with_for_update()).first()
    row = _row(user.id, lock=True)
    if row is not None and row.confirmed_at is not None:
        raise SecondFactorError('Two-factor sign-in is already on', 'conflict')
    secret = secrets.token_bytes(20)
    if row is None:
        row = UserSecondFactor(user_id=user.id, recovery=[])
        db.session.add(row)
    row.secret, row.last_step = _seal(config, user.id, secret), 0
    db.session.commit()
    text = base64.b32encode(secret).decode('ascii')
    uri = f'otpauth://totp/Oneirodex:{quote(user.name)}?secret={text}&issuer=Oneirodex'
    return {'secret': text, 'uri': uri,
            'qr': segno.make(uri, error='m').svg_data_uri(scale=5, border=3, light='#fff')}


def confirm(user, config, code) -> list[str]:
    row = _row(user.id, lock=True)
    if row is None or row.confirmed_at is not None:
        raise SecondFactorError('Start the setup again', 'conflict')
    secret = _open(config, row)
    step = _matching_step(secret, _tidy(code), after=0) if secret else None
    if step is None:
        db.session.rollback()
        raise SecondFactorError('That code does not match. Check that the clock on your phone is right.',
                                'unprocessable')
    row.last_step, row.confirmed_at = step, datetime.now(timezone.utc)
    codes = _new_recovery_codes(row)
    db.session.commit()
    return codes


def renew_recovery_codes(user) -> list[str]:
    row = _row(user.id, lock=True)
    if row is None or row.confirmed_at is None:
        raise SecondFactorError('Two-factor sign-in is off', 'conflict')
    codes = _new_recovery_codes(row)
    db.session.commit()
    return codes


def turn_off(user_id: int) -> bool:
    row = _row(user_id, lock=True)
    if row is None:
        return False
    db.session.delete(row)
    db.session.commit()
    return True


def check(user_id: int, config, code) -> str | None:
    """'code' or 'recovery' when ``code`` lets this member in, and uses it up."""
    row = _row(user_id, lock=True)
    if row is None or row.confirmed_at is None:
        db.session.rollback()
        return None
    given, used = _tidy(code), None
    if len(given) == 6 and given.isdigit():
        secret = _open(config, row)
        step = _matching_step(secret, given, after=row.last_step) if secret else None
        if step is not None:
            row.last_step, used = step, 'code'
    elif len(given) == 16:
        digest = _hash_recovery(given)
        if digest in row.recovery:
            row.recovery = [item for item in row.recovery if item != digest]
            used = 'recovery'
    db.session.commit()
    return used


# -- passkeys -----------------------------------------------------------------

def passkey_host(origin: str | None) -> str | None:
    """The host name passkeys can be made for at ``origin``, or None.

    Browsers allow them on https:// with a real name, and on localhost.
    """
    from fido2.rpid import verify_rp_id

    try:
        host = urlsplit(origin or '').hostname or ''
    except ValueError:
        return None
    if not host or host.replace('.', '').isdigit() or ':' in host:
        return None
    return host if verify_rp_id(host, origin) else None


def _server(rp_id: str):
    from fido2.server import Fido2Server, reject_cross_origin
    from fido2.webauthn import PublicKeyCredentialRpEntity

    return Fido2Server(PublicKeyCredentialRpEntity(id=rp_id, name='Oneirodex'),
                       verify_top_origin=reject_cross_origin)


def _need_host(origin: str | None) -> str:
    host = passkey_host(origin)
    if host is None:
        raise SecondFactorError('Passkeys need an https:// address with a name, not an IP address')
    return host


def list_passkeys(user_id: int) -> list[dict]:
    rows = db.session.execute(
        select(UserPasskey).where(UserPasskey.user_id == user_id).order_by(UserPasskey.id)
    ).scalars()
    return [{
        'id': row.id, 'name': row.name, 'host': row.rp_id, 'created_at': row.created_at.isoformat(),
        'last_used_at': row.last_used_at.isoformat() if row.last_used_at else None,
    } for row in rows]


def passkey_register_options(user, origin) -> tuple[dict, dict]:
    """(what the browser needs, what to remember until it answers)."""
    from fido2.webauthn import (
        AttestedCredentialData, PublicKeyCredentialUserEntity, ResidentKeyRequirement, UserVerificationRequirement,
    )

    host = _need_host(origin)
    known = [AttestedCredentialData(raw) for raw in db.session.execute(
        select(UserPasskey.credential).where(UserPasskey.user_id == user.id, UserPasskey.rp_id == host)
    ).scalars()]
    options, state = _server(host).register_begin(
        PublicKeyCredentialUserEntity(id=user.user_id.encode('ascii'), name=user.name, display_name=user.name),
        credentials=known, resident_key_requirement=ResidentKeyRequirement.REQUIRED,
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    return dict(options), dict(state)


def passkey_register(user, origin, state, credential, name) -> dict:
    host = _need_host(origin)
    name = ' '.join(str(name or '').split())[:60] or 'Passkey'
    try:
        data = _server(host).register_complete(state, credential)
        raw = bytes(data.credential_data)
        key_id = data.credential_data.credential_id
    except Exception:  # noqa: BLE001 -- whatever is wrong with it, it is refused
        raise SecondFactorError('The browser\'s answer could not be checked. Try again.', 'unprocessable') from None
    db.session.execute(select(User.id).where(User.id == user.id).with_for_update()).first()
    count = db.session.execute(
        select(func.count(UserPasskey.id)).where(UserPasskey.user_id == user.id)
    ).scalar_one()
    if count >= MAX_PASSKEYS:
        raise SecondFactorError(f'An account can have {MAX_PASSKEYS} passkeys. Remove one first.', 'conflict')
    if db.session.execute(select(UserPasskey.id).where(UserPasskey.credential_id == key_id)).first():
        raise SecondFactorError('That passkey is already in use', 'conflict')
    db.session.add(UserPasskey(user_id=user.id, name=name, credential_id=key_id, credential=raw,
                               sign_count=data.counter, rp_id=host))
    db.session.commit()
    return {'passkeys': list_passkeys(user.id)}


def remove_passkey(user, passkey_id: int) -> None:
    row = db.session.execute(
        select(UserPasskey).filter_by(id=passkey_id, user_id=user.id)
    ).scalar_one_or_none()
    if row is None:
        raise SecondFactorError('Passkey not found', 'not_found')
    db.session.delete(row)
    db.session.commit()


def remove_all_passkeys(user_id: int) -> int:
    rows = list(db.session.execute(select(UserPasskey).filter_by(user_id=user_id)).scalars())
    for row in rows:
        db.session.delete(row)
    db.session.commit()
    return len(rows)


def passkey_sign_in_options(origin) -> tuple[dict, dict]:
    from fido2.webauthn import UserVerificationRequirement

    options, state = _server(_need_host(origin)).authenticate_begin(
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    return dict(options), dict(state)


def passkey_sign_in(origin, state, credential) -> User:
    """The member this passkey belongs to, or SecondFactorError."""
    from fido2.webauthn import AttestedCredentialData, AuthenticationResponse

    refused = SecondFactorError('That passkey was not accepted', 'unauthorized')
    host = _need_host(origin)
    try:
        answer = AuthenticationResponse.from_dict(credential)
        key_id = bytes(answer.raw_id)
    except Exception:  # noqa: BLE001
        raise refused from None
    row = db.session.execute(
        select(UserPasskey).where(UserPasskey.credential_id == key_id, UserPasskey.rp_id == host).with_for_update()
    ).scalar_one_or_none()
    user = db.session.get(User, row.user_id) if row is not None else None
    if user is None:
        raise refused
    try:
        _server(host).authenticate_complete(state, [AttestedCredentialData(row.credential)], answer)
    except Exception:  # noqa: BLE001
        raise refused from None
    handle = answer.response.user_handle
    if handle and bytes(handle) != user.user_id.encode('ascii'):
        raise refused
    counter = answer.response.authenticator_data.counter
    if counter and counter <= row.sign_count:
        # A counter that goes backwards means the key was copied.
        raise refused
    row.sign_count, row.last_used_at = counter, datetime.now(timezone.utc)
    db.session.commit()
    return user
