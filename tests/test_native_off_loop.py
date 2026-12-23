"""``run_blocking`` keeps what a blocking call recorded about the request."""
import asyncio
import threading

from oneirodex.runtime_native.off_loop import run_blocking
from oneirodex.utils.event_logging import _ACTING_USER, set_acting_user
from oneirodex.utils.request_theme import _REQUEST_THEME


def test_call_runs_off_the_event_loop_thread_and_returns_its_result():
    async def scenario():
        return await run_blocking(lambda value, *, extra: (threading.get_ident(), value + extra), 2, extra=3)

    thread, result = asyncio.run(scenario())
    assert result == 5
    assert thread != threading.get_ident()


def test_acting_user_and_theme_set_by_the_call_reach_the_handler():
    def sign_in():
        set_acting_user(42)
        _REQUEST_THEME.set('moonfall')

    async def scenario():
        await run_blocking(sign_in)
        return _ACTING_USER.get(), _REQUEST_THEME.get()

    assert asyncio.run(scenario()) == (42, 'moonfall')


def test_errors_from_the_call_reach_the_handler():
    def fail():
        raise LookupError('gone')

    async def scenario():
        try:
            await run_blocking(fail)
        except LookupError as exc:
            return str(exc)

    assert asyncio.run(scenario()) == 'gone'
