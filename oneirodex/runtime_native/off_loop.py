"""Run blocking calls from ``async def`` handlers on the threadpool.

An ``async def`` handler runs on the event loop, so a database query made
directly in it stalls every other request until it returns. Handlers that have
to be ``async`` (they await the request body) send their blocking calls through
:func:`run_blocking` instead::

    auth = await run_blocking(request_auth_context, request, config, ...)
    rows = await run_blocking(data.list_rows, auth.user.id)

The request's database session lives in context variables, which the
threadpool copies, so the call sees the same session. Signing a request in
also records who is acting and which theme they use in context variables; a
value set on the worker thread would be lost, so it is carried back here.
"""
from __future__ import annotations

from starlette.concurrency import run_in_threadpool


async def run_blocking(func, /, *args, **kwargs):
    """Call ``func`` on the threadpool and return its result."""
    from oneirodex.utils.event_logging import _ACTING_USER
    from oneirodex.utils.request_theme import _REQUEST_THEME

    def call():
        result = func(*args, **kwargs)
        return result, _ACTING_USER.get(), _REQUEST_THEME.get()

    result, acting_user, theme = await run_in_threadpool(call)
    _ACTING_USER.set(acting_user)
    _REQUEST_THEME.set(theme)
    return result
