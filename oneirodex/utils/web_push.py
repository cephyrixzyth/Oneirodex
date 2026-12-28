"""Alerts on a phone or computer while Oneirodex is closed (Web Push).

A browser that asks for alerts gives an address at its maker's push service
(Google, Mozilla, Apple or Microsoft) and two keys. Messages are encrypted for
that browser (RFC 8291), so the service that passes them on cannot read them,
and signed with this server's own key (RFC 8292). Nothing is sent anywhere
until a member turns alerts on.
"""
from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import struct
import time
from datetime import datetime, timezone
from urllib.parse import urlsplit

from sqlalchemy import delete, func, select

from oneirodex.models import PushSubscription, User
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.global_settings import global_settings_row, global_settings_row_or_create

logger = logging.getLogger(__name__)

KEY = 'web_push'
PURPOSE = 'web-push'
MAX_DEVICES = 20
#: How long a push service keeps a message for a phone that is off.
TTL_SECONDS = 24 * 3600
#: Push services ask for a way to reach whoever runs the sender. This is the project, not the household.
CONTACT = 'https://github.com/cephyrixzyth/oneirodex'
RECORD_SIZE = 4096
TIMEOUT = 10


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b'=').decode('ascii')


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + '=' * (-len(text) % 4))


# -- this server's key -------------------------------------------------------

def _config() -> dict:
    # Alerts go out on worker threads, where there is no app to ask.
    from config import Config

    return {name: getattr(Config, name, None) for name in ('SECRET_KEY', 'SECRET_KEY_FALLBACKS')}


def _server_key(create: bool = False):
    """The signing key, or None. Made when the first device turns alerts on."""
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    from oneirodex.utils.secret_box import seal, unseal

    config = _config()
    row = global_settings_row_or_create() if create else global_settings_row()
    sealed = ((row.settings if row is not None else None) or {}).get(KEY)
    pem = unseal(config, PURPOSE, sealed) if isinstance(sealed, str) else None
    if pem is not None:
        return serialization.load_pem_private_key(pem.encode('ascii'), None)
    if not create:
        return None
    key = ec.generate_private_key(ec.SECP256R1())
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                            serialization.NoEncryption()).decode('ascii')
    row.settings = {**(row.settings or {}), KEY: seal(config, PURPOSE, pem)}
    # Browsers signed up with a lost key refuse the new one, so they have to ask again.
    db.session.execute(delete(PushSubscription))
    db.session.commit()
    return key


def _point(public_key) -> bytes:
    from cryptography.hazmat.primitives import serialization

    return public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def public_key() -> str:
    return _b64(_point(_server_key(create=True).public_key()))


# -- devices -----------------------------------------------------------------

def _hash(endpoint: str) -> str:
    return hashlib.sha256(endpoint.encode('utf-8')).hexdigest()


def _device(row: PushSubscription) -> dict:
    return {'id': row.id, 'device': row.device, 'created_at': row.created_at.isoformat(),
            'last_ok_at': row.last_ok_at.isoformat() if row.last_ok_at else None, 'endpoint_hash': row.endpoint_hash}


def devices(user_id: int) -> list[dict]:
    return [_device(row) for row in db.session.execute(
        select(PushSubscription).filter_by(user_id=user_id).order_by(PushSubscription.id)).scalars()]


def subscribe(user, fields: dict) -> dict:
    from cryptography.hazmat.primitives.asymmetric import ec

    from oneirodex.utils.security import validate_user_outbound_http_url

    endpoint = fields.get('endpoint')
    keys = fields.get('keys')
    if not isinstance(endpoint, str) or len(endpoint) > 1000 or urlsplit(endpoint).scheme != 'https' \
            or not validate_user_outbound_http_url(endpoint)[0]:
        raise ValueError('That is not a push address')
    try:
        p256dh, auth = str(keys['p256dh']), str(keys['auth'])
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), _unb64(p256dh))
        if len(_unb64(auth)) != 16 or len(p256dh) > 120 or len(auth) > 40:
            raise ValueError
    except (KeyError, TypeError, ValueError):
        raise ValueError('The browser sent keys that cannot be used') from None
    row = db.session.execute(select(PushSubscription).filter_by(endpoint_hash=_hash(endpoint))).scalars().first()
    if row is None:
        count = db.session.execute(select(func.count(PushSubscription.id)).filter_by(user_id=user.id)).scalar_one()
        if count >= MAX_DEVICES:
            raise ValueError('Turn alerts off on another device first')
        row = PushSubscription(endpoint_hash=_hash(endpoint), endpoint=endpoint)
        db.session.add(row)
    # The same browser with someone else signed in now belongs to them.
    row.user_id, row.p256dh, row.auth = user.id, p256dh, auth
    row.device = str(fields.get('device') or '').strip()[:80] or 'This device'
    db.session.commit()
    return _device(row)


def unsubscribe(user, device_id: int) -> None:
    row = db.session.get(PushSubscription, device_id)
    if row is None or row.user_id != user.id:
        raise LookupError('Device not found')
    db.session.delete(row)
    db.session.commit()


# -- sending -----------------------------------------------------------------

def encrypt(payload: bytes, p256dh: str, auth: str, *, salt: bytes | None = None, sender=None) -> bytes:
    """One aes128gcm record that only the browser holding the private key can open."""
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF

    def derive(key: bytes, salted: bytes, info: bytes, length: int) -> bytes:
        return HKDF(algorithm=hashes.SHA256(), length=length, salt=salted, info=info).derive(key)

    receiver = _unb64(p256dh)
    salt = salt or os.urandom(16)
    sender = sender or ec.generate_private_key(ec.SECP256R1())
    sender_point = _point(sender.public_key())
    shared = sender.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), receiver))
    key = derive(shared, _unb64(auth), b'WebPush: info\0' + receiver + sender_point, 32)
    content_key = derive(key, salt, b'Content-Encoding: aes128gcm\0', 16)
    nonce = derive(key, salt, b'Content-Encoding: nonce\0', 12)
    # 0x02 marks the last record.
    sealed = AESGCM(content_key).encrypt(nonce, payload + b'\x02', None)
    return salt + struct.pack('>IB', RECORD_SIZE, len(sender_point)) + sender_point + sealed


def _signature(key, endpoint: str) -> str:
    """The Authorization header: a token this server signs for that push service."""
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

    parts = urlsplit(endpoint)
    claims = {'aud': f'{parts.scheme}://{parts.netloc}', 'exp': int(time.time()) + 12 * 3600, 'sub': CONTACT}
    text = '.'.join(_b64(json.dumps(part, separators=(',', ':')).encode()) for part in (
        {'typ': 'JWT', 'alg': 'ES256'}, claims))
    r, s = decode_dss_signature(key.sign(text.encode('ascii'), ec.ECDSA(hashes.SHA256())))
    token = f"{text}.{_b64(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}"
    return f'vapid t={token}, k={_b64(_point(key.public_key()))}'


def _post(endpoint: str, body: bytes, headers: dict) -> int:
    import requests

    from oneirodex.utils.http_safe import safe_request_limited
    from oneirodex.utils.security import validate_user_outbound_http_url

    with requests.Session() as session:
        return safe_request_limited(
            'POST', endpoint, validator=validate_user_outbound_http_url, max_response_bytes=64 * 1024,
            session=session, max_redirects=0, data=body, headers=headers, timeout=TIMEOUT).status_code


def send_to_member(user_id: int, *, title: str, body: str | None = None, link: str | None = None) -> int:
    """Send to every device of one member; returns how many took it. Runs off the request thread."""
    rows = db.session.execute(select(PushSubscription).filter_by(user_id=user_id)).scalars().all()
    if not rows:
        return 0
    user, key = db.session.get(User, user_id), _server_key()
    if user is None or user.state is False or key is None:
        return 0
    message = json.dumps({'title': title[:200], 'body': (body or '')[:500], 'link': link or '/notifications'},
                         ensure_ascii=False).encode('utf-8')
    sent = 0
    for row in rows:
        try:
            status = _post(row.endpoint, encrypt(message, row.p256dh, row.auth), {
                'Authorization': _signature(key, row.endpoint), 'Content-Encoding': 'aes128gcm',
                'Content-Type': 'application/octet-stream', 'TTL': str(TTL_SECONDS), 'Urgency': 'normal',
            })
        except Exception as exc:  # noqa: BLE001 -- one device must not stop the others
            logger.info('Push alert not delivered: %s', type(exc).__name__)
            continue
        if 200 <= status < 300:
            row.last_ok_at = datetime.now(timezone.utc)
            sent += 1
        elif status in (404, 410):
            # The browser took its permission back or was removed.
            db.session.delete(row)
        else:
            logger.info('Push alert refused with HTTP %s', status)
    db.session.commit()
    return sent
