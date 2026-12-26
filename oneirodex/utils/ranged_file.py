"""An open file as a response that can be resumed and keeps to the download limit."""
from __future__ import annotations

import asyncio
import os
import re
from urllib.parse import quote

from starlette.responses import Response, StreamingResponse

_CHUNK = 1024 * 1024
_RANGE = re.compile(r'bytes=(\d{0,20})-(\d{0,20})')


def _span(size: int, requested: str) -> tuple[int, int] | None:
    """(first byte, how many) of a ``Range`` header, or None when it cannot be met."""
    match = _RANGE.fullmatch(requested.replace(' ', ''))
    if not match or not (match[1] or match[2]):
        return 0, size  # several ranges, or not one at all: the whole file is a valid answer
    if not match[1]:
        length = min(int(match[2]), size)
        return (size - length, length) if length else None
    first = int(match[1])
    last = min(int(match[2]), size - 1) if match[2] else size - 1
    return (first, last - first + 1) if first <= last else None


async def _chunks(handle, first: int, length: int):
    try:
        await asyncio.to_thread(handle.seek, first)
        while length > 0:
            chunk = await asyncio.to_thread(handle.read, min(_CHUNK, length))
            if not chunk:
                raise OSError('The file ended before the announced size')
            length -= len(chunk)
            yield chunk
    finally:
        handle.close()


def ranged_response(request, handle, name: str, *, scope) -> Response:
    """Send ``handle`` (closed here) as a download called ``name``.

    ``scope`` opens a database scope, for reading the download limit.
    """
    from oneirodex.utils.download_pace import paced

    stat = os.fstat(handle.fileno())
    etag = f'"{stat.st_size:x}-{stat.st_mtime_ns:x}"'
    headers = {
        'Accept-Ranges': 'bytes', 'ETag': etag, 'Cache-Control': 'private, no-cache',
        'Content-Disposition': f"attachment; filename*=UTF-8''{quote(name, safe='')}",
    }
    wanted, unchanged = request.headers.get('range') or '', request.headers.get('if-range') or ''
    ranged = bool(wanted) and unchanged in ('', etag)
    span = _span(stat.st_size, wanted) if ranged else (0, stat.st_size)
    if span is None:
        handle.close()
        return Response(status_code=416, headers={**headers, 'Content-Range': f'bytes */{stat.st_size}'})
    first, length = span
    headers['Content-Length'] = str(length)
    partial = length != stat.st_size or first
    if partial:
        headers['Content-Range'] = f'bytes {first}-{first + length - 1}/{stat.st_size}'
    status = 206 if partial else 200
    media = 'application/octet-stream'
    if request.method == 'HEAD':
        handle.close()
        return Response(status_code=status, headers=headers, media_type=media)
    return StreamingResponse(paced(_chunks(handle, first, length), scope), status_code=status,
                             headers=headers, media_type=media)
