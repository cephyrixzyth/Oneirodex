"""Run blocking calls from ``async def`` handlers on the threadpool.

An ``async def`` handler runs on the event loop, so a database query made
directly in it stalls every other request until it returns. Handlers that have
to be ``async`` (they await the request body) send their blocking calls through
:func:`run_blocking` instead::

    auth = await run_blocking(request_auth_context, request, config, ...)
    rows = await run_blocking(data.list_rows, auth.user.id)

The call runs in a copy of the handler's context, so it sees the request's
database session. Context variables it sets are copied back afterwards: signing
a request in records who is acting and which theme they use, and some helpers
open the database scope themselves, and the handler needs to see both.
"""
from __future__ import annotations

import contextvars

from starlette.concurrency import run_in_threadpool


async def run_blocking(func, /, *args, **kwargs):
    """Call ``func`` on the threadpool and return its result."""
    context = contextvars.copy_context()
    try:
        return await run_in_threadpool(context.run, func, *args, **kwargs)
    finally:
        for variable, value in context.items():
            try:
                unchanged = variable.get() is value
            except LookupError:
                unchanged = False
            if not unchanged:
                variable.set(value)
