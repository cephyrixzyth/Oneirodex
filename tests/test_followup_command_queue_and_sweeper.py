"""Unreadable companion queues are kept aside; the session sweeper runs a pass."""

import json
import os
from types import SimpleNamespace

from oneirodex.utils import client_commands, play_session_sweeper


def test_unreadable_queue_is_set_aside_not_silently_replaced(tmp_path):
    path = tmp_path / 'queue.json'
    path.write_text('{"commands": [', encoding='utf-8')

    assert client_commands._read_queue(str(path)) == []

    assert not path.exists()
    assert (tmp_path / 'queue.json.unreadable').read_text(encoding='utf-8') == '{"commands": ['


def test_readable_queue_is_left_in_place(tmp_path):
    path = tmp_path / 'queue.json'
    path.write_text(json.dumps({'commands': [{'id': 'a'}, 'junk']}), encoding='utf-8')

    assert client_commands._read_queue(str(path)) == [{'id': 'a'}]
    assert os.path.isfile(path)
    assert not (tmp_path / 'queue.json.unreadable').exists()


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
