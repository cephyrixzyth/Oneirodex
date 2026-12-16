"""Create or renew the self-signed certificate used by built-in HTTPS.

The container entrypoint runs this as root when ``ONEIRODEX_HTTPS=true`` and the
operator has not supplied their own certificate. It only ever rewrites a pair
it created itself (recorded in ``self-signed.json`` beside the certificate), so
an operator certificate placed at the same paths is never replaced.

A new certificate is written when none exists, when the one on disk expires
within ``RENEW_BEFORE``, or when the requested host names changed.

Exit status: 0 ready (prints ``created``, ``renewed`` or ``kept``), 2 refused.
"""
from __future__ import annotations

import argparse
import datetime as dt
import ipaddress
import json
import os
from pathlib import Path
import socket
import sys

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

# Apple platforms refuse user-trusted TLS certificates valid for more than 825
# days, and browsers increasingly expect about a year; stay under both.
VALID_DAYS = 397
RENEW_BEFORE = dt.timedelta(days=30)
MARKER_NAME = 'self-signed.json'
DEFAULT_NAMES = ('localhost', '127.0.0.1', '::1')


def requested_names(extra: str, host: str | None = None) -> list[str]:
    """Return the de-duplicated, sorted SAN list for this container."""
    names = set(DEFAULT_NAMES)
    host = host if host is not None else socket.gethostname()
    if host:
        names.add(host.strip().lower())
    for item in (extra or '').replace(';', ',').replace(' ', ',').split(','):
        item = item.strip().lower()
        if not item:
            continue
        # Accept "host:port" and "https://host/" pastes by trimming them back.
        if '://' in item:
            item = item.split('://', 1)[1]
        item = item.split('/', 1)[0]
        if item.startswith('[') and ']' in item:
            item = item[1:item.index(']')]
        elif item.count(':') == 1:
            item = item.split(':', 1)[0]
        if item:
            names.add(item)
    return sorted(names)


def _san(names: list[str]) -> x509.SubjectAlternativeName:
    entries: list[x509.GeneralName] = []
    for name in names:
        try:
            entries.append(x509.IPAddress(ipaddress.ip_address(name)))
        except ValueError:
            entries.append(x509.DNSName(name))
    return x509.SubjectAlternativeName(entries)


def build(names: list[str], now: dt.datetime | None = None):
    """Return (key_pem, cert_pem) for a fresh certificate covering ``names``."""
    now = now or dt.datetime.now(dt.timezone.utc)
    key = ec.generate_private_key(ec.SECP256R1())
    first_dns = next((n for n in names if not _is_ip(n) and n != 'localhost'), 'localhost')
    subject = x509.Name([
        x509.NameAttribute(NameOID.ORGANIZATION_NAME, 'Oneirodex'),
        x509.NameAttribute(NameOID.COMMON_NAME, first_dns[:64]),
    ])
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - dt.timedelta(minutes=5))
        .not_valid_after(now + dt.timedelta(days=VALID_DAYS))
        .add_extension(_san(names), critical=False)
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(
            x509.KeyUsage(
                digital_signature=True, content_commitment=False, key_encipherment=False,
                data_encipherment=False, key_agreement=False, key_cert_sign=False,
                crl_sign=False, encipher_only=False, decipher_only=False,
            ),
            critical=True,
        )
        .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
        .sign(key, hashes.SHA256())
    )
    key_pem = key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )
    return key_pem, cert.public_bytes(serialization.Encoding.PEM)


def _is_ip(value: str) -> bool:
    try:
        ipaddress.ip_address(value)
    except ValueError:
        return False
    return True


def _write(path: Path, data: bytes, mode: int) -> None:
    tmp = path.with_name(f'.{path.name}.tmp')
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    try:
        os.write(fd, data)
    finally:
        os.close(fd)
    os.chmod(tmp, mode)
    os.replace(tmp, path)


def ensure(cert_path: Path, key_path: Path, names: list[str],
           now: dt.datetime | None = None) -> str:
    """Create or renew the pair; return created, renewed or kept."""
    now = now or dt.datetime.now(dt.timezone.utc)
    marker = cert_path.parent / MARKER_NAME
    have_cert, have_key = cert_path.exists(), key_path.exists()
    ours = False
    if marker.exists():
        try:
            ours = json.loads(marker.read_text(encoding='utf-8')).get('generated') is True
        except (OSError, ValueError):
            ours = False

    if have_cert or have_key:
        if not ours:
            raise RefusedError(
                f'{cert_path} or {key_path} already exists and was not created by Oneirodex; '
                'leaving it alone. Remove it, or point ONEIRODEX_TLS_CERT_FILE and '
                'ONEIRODEX_TLS_KEY_FILE at it to use it as your own certificate.'
            )
        if have_cert and have_key:
            current = x509.load_pem_x509_certificate(cert_path.read_bytes())
            stored = json.loads(marker.read_text(encoding='utf-8')).get('names')
            fresh = current.not_valid_after_utc - now > RENEW_BEFORE
            if fresh and stored == names:
                return 'kept'
        action = 'renewed'
    else:
        action = 'created'

    cert_path.parent.mkdir(parents=True, exist_ok=True)
    key_path.parent.mkdir(parents=True, exist_ok=True)
    key_pem, cert_pem = build(names, now)
    _write(key_path, key_pem, 0o600)
    _write(cert_path, cert_pem, 0o644)
    _write(marker, json.dumps({'generated': True, 'names': names}, indent=2).encode(), 0o644)
    return action


class RefusedError(Exception):
    pass


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--cert', required=True, type=Path)
    parser.add_argument('--key', required=True, type=Path)
    parser.add_argument('--names', default='', help='extra host names or IPs, comma separated')
    args = parser.parse_args(argv)
    names = requested_names(args.names)
    try:
        action = ensure(args.cert, args.key, names)
    except RefusedError as exc:
        sys.stderr.write(f'{exc}\n')
        return 2
    sys.stdout.write(f'{action} {",".join(names)}\n')
    return 0


if __name__ == '__main__':
    sys.exit(main())
