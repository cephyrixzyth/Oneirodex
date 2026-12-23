"""Serve a validated byte range from an already authorized, open ZIP file."""
from __future__ import annotations

import hashlib
import os
import re
import threading
from collections import OrderedDict


def snapshot(handle):
    stat = os.fstat(handle.fileno())
    return stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns


#: Digests already computed, keyed by the file's identity on disk. A resumed
#: download asks again for every Range retry, and hashing a large package each
#: time reads the whole file before the first byte goes out.
_IDENTITY_CACHE: OrderedDict = OrderedDict()
_IDENTITY_CACHE_LOCK = threading.Lock()
_IDENTITY_CACHE_ENTRIES = 256


def _identity_key(handle):
    stat = os.fstat(handle.fileno())
    return stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns


def archive_identity(handle):
    key = _identity_key(handle)
    with _IDENTITY_CACHE_LOCK:
        cached = _IDENTITY_CACHE.get(key)
        if cached is not None:
            _IDENTITY_CACHE.move_to_end(key)
            return cached, key[2]
    initial = snapshot(handle)
    digest = hashlib.sha256()
    handle.seek(0)
    for chunk in iter(lambda: handle.read(1024 * 1024), b''):
        digest.update(chunk)
    handle.seek(0)
    if snapshot(handle) != initial or _identity_key(handle) != key:
        raise OSError('Archive changed during verification')
    etag = '"sha256-' + digest.hexdigest() + '"'
    with _IDENTITY_CACHE_LOCK:
        _IDENTITY_CACHE[key] = etag
        while len(_IDENTITY_CACHE) > _IDENTITY_CACHE_ENTRIES:
            _IDENTITY_CACHE.popitem(last=False)
    return etag, initial[0]


def resolve_range(size, requested, validator, etag):
    if not requested or validator != etag:
        return 200, 0, size
    match = re.fullmatch(r'bytes=(\d{1,20})-', requested)
    if not match or int(match[1]) >= size:
        return 416, 0, 0
    start = int(match[1])
    return 206, start, size - start
