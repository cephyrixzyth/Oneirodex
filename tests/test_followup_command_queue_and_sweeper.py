"""The session sweeper runs a pass."""

from types import SimpleNamespace

from oneirodex.utils import play_session_sweeper


def test_sweeper_registers_one_periodic_pass(monkeypatch):
    seen = {}

    def start(run_once, *, interval, delay):
        seen.update(run_once=run_once, interval=interval, delay=delay)
        return 'handle'

    monkeypatch.setattr(play_session_sweeper._scheduler, 'start', start)

    assert play_session_sweeper.start_play_session_sweeper(SimpleNamespace()) == 'handle'
    assert seen['interval'] == 300
    # A broken app must not raise out of the loop body.
    seen['run_once']()
