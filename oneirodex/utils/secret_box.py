"""Encryption for small secrets, with keys derived from SECRET_KEY.

A database backup alone does not give the secrets away. When SECRET_KEY changes,
keep the old one in SECRET_KEY_FALLBACKS or they can no longer be read. API keys
of outside services use the separate key ring in ``secret_store`` instead.
"""
from __future__ import annotations

import base64


def secret_box(config, purpose: str):
    """A ``MultiFernet`` for ``purpose``. Text sealed for one purpose does not open for another."""
    from cryptography.fernet import Fernet, MultiFernet
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF

    def box(key):
        raw = key.encode('utf-8') if isinstance(key, str) else bytes(key)
        derived = HKDF(algorithm=hashes.SHA256(), length=32, salt=None,
                       info=f'oneirodex:{purpose}'.encode()).derive(raw)
        return Fernet(base64.urlsafe_b64encode(derived))

    keys = [config.get('SECRET_KEY'), *(config.get('SECRET_KEY_FALLBACKS') or ())]
    return MultiFernet([box(key) for key in keys if key])


def seal(config, purpose: str, text: str) -> str:
    return secret_box(config, purpose).encrypt(text.encode('utf-8')).decode('ascii')


def unseal(config, purpose: str, sealed: str) -> str | None:
    """The text, or None when SECRET_KEY has changed since it was sealed."""
    from cryptography.fernet import InvalidToken

    try:
        return secret_box(config, purpose).decrypt(sealed.encode('ascii')).decode('utf-8')
    except InvalidToken:
        return None
