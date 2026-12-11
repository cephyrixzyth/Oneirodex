"""HEROIC-UPDATE-01: operator-published SHA-256 for single-file packages.

An operator publishes a package's digest by placing a ``<package>.sha256``
file next to it, in the usual ``sha256sum`` format (the hex digest, optionally
followed by the file name). The server checks the package against it before
serving and passes the digest on, so the companion can check what it received
before it promotes the install. Folders streamed as a ZIP have no digest: their
bytes are built per request.
"""
from __future__ import annotations

import os
import re

SIDECAR_SUFFIX = '.sha256'
_MAX_SIDECAR_BYTES = 4096
_DIGEST = re.compile(r'[0-9a-fA-F]{64}')


class MalformedDigest(ValueError):
    """The sidecar exists but does not hold a SHA-256 digest."""


def parse_sidecar(text: str, package_name: str) -> str:
    """Return the lower-case digest from ``sha256sum``-style text.

    Accepts a bare digest or ``<digest>  <name>`` / ``<digest> *<name>`` lines.
    With several lines, the one naming this package wins.
    """
    candidates: list[tuple[str, str | None]] = []
    for line in text.splitlines():
        parts = line.strip().split(None, 1)
        if not parts or parts[0].startswith('#'):
            continue
        if not _DIGEST.fullmatch(parts[0]):
            raise MalformedDigest('Not a SHA-256 digest line')
        name = parts[1].lstrip('*').strip() if len(parts) > 1 else None
        candidates.append((parts[0].lower(), name))
    if not candidates:
        raise MalformedDigest('No digest found')
    named = [digest for digest, name in candidates if name and os.path.basename(name) == package_name]
    if named:
        return named[0]
    if len(candidates) == 1 and candidates[0][1] in (None, package_name):
        return candidates[0][0]
    raise MalformedDigest('No digest line names this package')


def published_sha256(real_path: str) -> str | None:
    """The operator's digest for the package at *real_path*, or None when none is published.

    Raises :class:`MalformedDigest` when a sidecar exists but cannot be read as
    a digest, so a typo is reported rather than silently skipped.
    """
    sidecar = real_path + SIDECAR_SUFFIX
    try:
        if os.path.islink(sidecar) or not os.path.isfile(sidecar):
            return None
        with open(sidecar, 'rb') as fh:
            raw = fh.read(_MAX_SIDECAR_BYTES + 1)
    except OSError:
        return None
    if len(raw) > _MAX_SIDECAR_BYTES:
        raise MalformedDigest('Digest file is too large')
    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError as exc:
        raise MalformedDigest('Digest file is not text') from exc
    return parse_sidecar(text, os.path.basename(real_path))
