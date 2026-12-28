"""Operator event hooks: run a local plugin command when something happens.

The static registry in ``plugins.py`` describes what ships in the box. This
module is the execution surface for what the operator adds: each folder under
``PLUGIN_HOOKS_DIR`` (default ``config/hooks``) holding a ``plugin.json`` like

    {"name": "Discord scan ping", "events": ["scan", "notify"],
     "command": ["python3", "ping.py"], "timeout_s": 20}

is a hook. When a matching event is published on the in-process event bus (or
an admin notification goes out), the command runs with the event as JSON on
stdin. Hooks are off unless ``ENABLE_PLUGIN_HOOKS`` is true, because a hook is
code the server runs.

Safety rules, kept deliberately small:

* No shell. ``command`` must be a list; the first item is resolved against the
  plugin folder first so a script beside ``plugin.json`` just works.
* The working directory is the plugin folder, and the environment is a short
  allowlist (PATH, HOME, LANG, TZ) plus ``ONEIRODEX_EVENT``. Server secrets in
  the process environment never reach a hook.
* Every run has a timeout (default 30 s, cap 300 s) and its output is cut to
  4 KB. One run at a time, from one worker thread, so a slow hook cannot pile
  up processes.
* A hook may name a ``webhook`` instead of a ``command``: the event is POSTed as
  JSON to that address, signed when a ``secret`` is given. The address goes
  through the same outbound check as every other connector, redirects are not
  followed, and the secret and the address's path never leave this module.
* Recent runs live in memory only, for the admin Plugins page.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import queue
import shutil
import subprocess
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

logger = logging.getLogger(__name__)

#: Events a hook may subscribe to. ``*`` means all of them.
KNOWN_EVENTS = ('scan', 'download', 'activity', 'notify', 'test')
#: A file of this name in a plugin's folder switches it off.
OFF_MARKER = '.off'
DEFAULT_TIMEOUT_S = 30
MAX_TIMEOUT_S = 300
OUTPUT_LIMIT = 4096
#: One worker sends everything, and shutdown waits for it, so a dead address must fail fast.
WEBHOOK_TIMEOUT_S = 8
_ENV_KEEP = ('PATH', 'HOME', 'LANG', 'LC_ALL', 'TZ', 'SYSTEMROOT', 'TEMP', 'TMP')


def hooks_enabled() -> bool:
    return str(os.getenv('ENABLE_PLUGIN_HOOKS', '')).strip().lower() in ('1', 'true', 'yes', 'on')


def hooks_dir() -> Path:
    raw = os.getenv('PLUGIN_HOOKS_DIR', '').strip()
    return Path(raw) if raw else Path('config') / 'hooks'


@dataclass
class Hook:
    slug: str
    name: str
    folder: Path
    events: tuple[str, ...]
    command: tuple[str, ...]
    timeout_s: int = DEFAULT_TIMEOUT_S
    error: str | None = None
    webhook_url: str | None = field(default=None, repr=False)
    webhook_secret: str | None = field(default=None, repr=False)
    on: bool = True

    def wants(self, event_type: str) -> bool:
        return self.on and self.error is None and ('*' in self.events or event_type in self.events)

    def to_dict(self) -> dict[str, Any]:
        return {
            'slug': self.slug,
            'name': self.name,
            'events': list(self.events),
            'command': list(self.command),
            'timeout_s': self.timeout_s,
            'webhook': self._webhook_summary(),
            'error': self.error,
            'on': self.on,
        }

    def _webhook_summary(self) -> dict[str, Any] | None:
        # Many services put the credential in the path, so only the host is shown.
        if not self.webhook_url:
            return None
        return {'host': urlsplit(self.webhook_url).hostname, 'signed': bool(self.webhook_secret)}


@dataclass
class HookRun:
    slug: str
    event: str
    started_at: float
    duration_ms: int = 0
    exit_code: int | None = None
    status: str = 'running'
    output: str = ''
    extra: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            'slug': self.slug,
            'event': self.event,
            'started_at': self.started_at,
            'duration_ms': self.duration_ms,
            'exit_code': self.exit_code,
            'status': self.status,
            'output': self.output,
        }


def _read_webhook(raw: Any) -> tuple[str, str | None]:
    """The address and optional secret of a ``webhook`` block, or ValueError."""
    if not isinstance(raw, dict):
        raise ValueError('webhook must be an object with a url')
    url, secret = raw.get('url'), raw.get('secret')
    try:
        parts = urlsplit(url) if isinstance(url, str) else None
        usable = bool(parts and parts.scheme in ('http', 'https') and parts.hostname)
    except ValueError:
        usable = False
    if not usable:
        raise ValueError('webhook url must be an http or https address')
    if secret is not None and (not isinstance(secret, str) or len(secret) < 16):
        raise ValueError('webhook secret must be at least 16 characters')
    return url, secret


def _load_one(folder: Path) -> Hook:
    slug = folder.name
    try:
        raw = json.loads((folder / 'plugin.json').read_text(encoding='utf-8'))
    except (OSError, ValueError) as exc:
        return Hook(slug, slug, folder, (), (), error=f'plugin.json unreadable: {type(exc).__name__}')
    if not isinstance(raw, dict):
        return Hook(slug, slug, folder, (), (), error='plugin.json must be an object')
    name = str(raw.get('name') or slug)[:120]
    events_raw = raw.get('events')
    command_raw = raw.get('command')
    if not isinstance(events_raw, list) or not events_raw:
        return Hook(slug, name, folder, (), (), error='events must be a non-empty list')
    events = tuple(str(e).strip() for e in events_raw if str(e).strip())
    unknown = [e for e in events if e != '*' and e not in KNOWN_EVENTS]
    if unknown:
        return Hook(slug, name, folder, events, (), error=f'unknown events: {", ".join(unknown)}')
    url = secret = None
    if 'webhook' in raw:
        if command_raw is not None:
            return Hook(slug, name, folder, events, (), error='use either command or webhook, not both')
        try:
            url, secret = _read_webhook(raw['webhook'])
        except ValueError as exc:
            return Hook(slug, name, folder, events, (), error=str(exc))
    elif not isinstance(command_raw, list) or not command_raw or not all(isinstance(c, str) and c for c in command_raw):
        return Hook(slug, name, folder, events, (), error='command must be a list of strings (no shell)')
    try:
        timeout_s = int(raw.get('timeout_s') or DEFAULT_TIMEOUT_S)
    except (TypeError, ValueError):
        timeout_s = DEFAULT_TIMEOUT_S
    timeout_s = max(1, min(MAX_TIMEOUT_S, timeout_s))
    return Hook(slug, name, folder, events, tuple(command_raw or ()), timeout_s,
                webhook_url=url, webhook_secret=secret)


def load_hooks(root: Path | None = None) -> list[Hook]:
    """Read every ``<root>/<slug>/plugin.json``. Bad files come back with ``error``."""
    base = root or hooks_dir()
    if not base.is_dir():
        return []
    hooks = []
    for folder in sorted(p for p in base.iterdir() if p.is_dir() and not p.name.startswith('.')):
        if (folder / 'plugin.json').is_file():
            hook = _load_one(folder)
            hook.on = not (folder / OFF_MARKER).exists()
            hooks.append(hook)
    return hooks


def _resolve_program(hook: Hook) -> str:
    # A script beside plugin.json wins over a program of the same name on PATH.
    program = hook.command[0]
    local = (hook.folder / program).resolve()
    folder = hook.folder.resolve()
    if local.is_file() and folder in local.parents:
        return str(local)
    if os.sep not in program and '/' not in program:
        found = shutil.which(program)
        if found:
            return found
    return program


def _hook_env(event_type: str) -> dict[str, str]:
    env = {key: os.environ[key] for key in _ENV_KEEP if key in os.environ}
    env['ONEIRODEX_EVENT'] = event_type
    return env


def sign_webhook(secret: str, timestamp: str, body: bytes) -> str:
    """HMAC-SHA256 over ``<timestamp>.<body>``, so an old delivery cannot be replayed as new."""
    digest = hmac.new(secret.encode('utf-8'), timestamp.encode('ascii') + b'.' + body, hashlib.sha256)
    return f'sha256={digest.hexdigest()}'


def _send_webhook(hook: Hook, event: dict[str, Any], run: HookRun) -> None:
    import requests

    from oneirodex.utils.http_safe import BlockedOutboundUrl, safe_request
    from oneirodex.utils.security import validate_connector_http_url

    body = json.dumps(event, default=str).encode('utf-8')
    stamp = str(int(time.time()))
    headers = {
        'Content-Type': 'application/json',
        'User-Agent': 'Oneirodex-Webhook',
        'X-Oneirodex-Event': run.event,
        'X-Oneirodex-Timestamp': stamp,
    }
    if hook.webhook_secret:
        headers['X-Oneirodex-Signature'] = sign_webhook(hook.webhook_secret, stamp, body)
    try:
        response = safe_request(
            'POST', hook.webhook_url, validator=validate_connector_http_url, max_redirects=0,
            data=body, headers=headers, stream=True,
            timeout=min(hook.timeout_s, WEBHOOK_TIMEOUT_S),
        )
    except BlockedOutboundUrl:
        run.status, run.output = 'failed', 'That address is not allowed. An address on your network needs ALLOW_PRIVATE_LAN_URLS=true.'
    except requests.TooManyRedirects:
        run.status, run.output = 'failed', 'The address redirected. Use the final address.'
    except requests.Timeout:
        run.status, run.output = 'timeout', 'No answer in time'
    except requests.RequestException as exc:
        # The message can hold the address, and the address can hold a credential.
        run.status, run.output = 'failed', f'Could not deliver: {type(exc).__name__}'
    else:
        response.close()
        run.status = 'ok' if response.status_code < 300 else 'failed'
        run.output = f'HTTP {response.status_code}'


def run_hook(hook: Hook, event: dict[str, Any], stop: threading.Event | None = None) -> HookRun:
    """Run one hook synchronously with ``event`` on stdin.

    When ``stop`` is set while the hook runs, the hook is killed so server
    shutdown never waits out a hook's whole timeout.
    """
    event_type = str(event.get('type') or 'unknown')
    run = HookRun(hook.slug, event_type, time.time())
    if hook.error:
        run.status = 'invalid'
        run.output = hook.error
        return run
    if hook.webhook_url:
        begun = time.monotonic()
        _send_webhook(hook, event, run)
        run.duration_ms = int((time.monotonic() - begun) * 1000)
        return run
    argv = [_resolve_program(hook), *hook.command[1:]]
    start = time.monotonic()
    try:
        proc = subprocess.Popen(  # noqa: S603 -- argv list, no shell, operator-installed hook
            argv,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            cwd=str(hook.folder),
            env=_hook_env(event_type),
        )
        payload: bytes | None = json.dumps(event, default=str).encode('utf-8')
        deadline = start + hook.timeout_s
        stdout = stderr = b''
        while True:
            left = deadline - time.monotonic()
            stopping = stop is not None and stop.is_set()
            if left <= 0 or stopping:
                proc.kill()
                proc.communicate()
                run.status = 'stopped' if stopping else 'timeout'
                run.output = ('Stopped because the server is shutting down' if stopping
                              else f'Stopped after {hook.timeout_s}s')
                break
            try:
                stdout, stderr = proc.communicate(input=payload, timeout=min(left, 0.5))
            except subprocess.TimeoutExpired:
                payload = None  # already handed over; communicate resumes
                continue
            run.exit_code = proc.returncode
            run.status = 'ok' if proc.returncode == 0 else 'failed'
            text = (stdout or b'') + (b'\n' + stderr if stderr else b'')
            run.output = text.decode('utf-8', 'replace').strip()[:OUTPUT_LIMIT]
            break
    except OSError as exc:
        run.status = 'failed'
        run.output = f'Could not start: {exc.strerror or type(exc).__name__}'
    run.duration_ms = int((time.monotonic() - start) * 1000)
    return run


class HookRunner:
    """One worker thread: takes events off a queue and runs matching hooks."""

    def __init__(self, root: Path | None = None, history: int = 50):
        self._root = root
        self._queue: queue.Queue = queue.Queue(maxsize=200)
        self._runs: deque[HookRun] = deque(maxlen=history)
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._bus_queue = None
        self._hooks: list[Hook] = []
        self._loaded_at = 0.0

    # -- hooks ----------------------------------------------------------
    def hooks(self, refresh: bool = False) -> list[Hook]:
        if refresh or time.time() - self._loaded_at > 30:
            self._hooks = load_hooks(self._root)
            self._loaded_at = time.time()
        return self._hooks

    def recent_runs(self) -> list[dict[str, Any]]:
        with self._lock:
            return [r.to_dict() for r in reversed(self._runs)]

    def _record(self, run: HookRun) -> None:
        with self._lock:
            self._runs.append(run)
        if run.status != 'ok':
            logger.warning('[PLUGIN HOOKS] %s on %s: %s', run.slug, run.event, run.status)

    # -- dispatch ---------------------------------------------------------
    def dispatch(self, event: dict[str, Any]) -> int:
        """Queue every matching hook. Returns how many were queued."""
        event_type = str(event.get('type') or '')
        queued = 0
        for hook in self.hooks():
            if hook.wants(event_type):
                try:
                    self._queue.put_nowait((hook, event))
                    queued += 1
                except queue.Full:
                    logger.warning('[PLUGIN HOOKS] queue full, dropped %s', event_type)
        return queued

    def run_now(self, slug: str, event: dict[str, Any]) -> HookRun | None:
        hook = next((h for h in self.hooks(refresh=True) if h.slug == slug), None)
        if hook is None:
            return None
        run = run_hook(hook, event)
        self._record(run)
        return run

    # -- lifecycle --------------------------------------------------------
    def start(self) -> None:
        from oneirodex.utils.event_bus import event_bus

        if self._thread and self._thread.is_alive():
            return
        self._stop.clear()
        self._bus_queue = event_bus.subscribe()
        self._thread = threading.Thread(target=self._loop, name='plugin-hooks', daemon=True)
        self._thread.start()

    def request_stop(self) -> None:
        self._stop.set()

    def stop(self) -> None:
        from oneirodex.utils.event_bus import event_bus

        self._stop.set()
        if self._bus_queue is not None:
            event_bus.unsubscribe(self._bus_queue)
            self._bus_queue = None
        if self._thread:
            self._thread.join(timeout=10)
            if self._thread.is_alive():
                raise RuntimeError('plugin hook still running')
            self._thread = None

    def _drain_bus(self) -> None:
        bus = self._bus_queue
        if bus is None:
            return
        while True:
            try:
                app_event = bus.get_nowait()
            except queue.Empty:
                return
            # Per-user events stay private; hooks see household-wide ones only.
            if getattr(app_event, 'visibility_user_id', None) is not None:
                continue
            self.dispatch(app_event.to_dict())

    def _loop(self) -> None:
        # History replay on subscribe would re-fire old events at boot.
        started = time.time()
        while not self._stop.is_set():
            self._drain_bus()
            try:
                hook, event = self._queue.get(timeout=0.5)
            except queue.Empty:
                continue
            if float(event.get('ts') or started) < started:
                continue
            self._record(run_hook(hook, event, self._stop))


_runner: HookRunner | None = None
_runner_lock = threading.Lock()


def get_runner() -> HookRunner:
    global _runner
    with _runner_lock:
        if _runner is None:
            _runner = HookRunner()
        return _runner


def start_plugin_hooks(app=None) -> HookRunner | None:
    """Background-worker entry point. No-op unless ENABLE_PLUGIN_HOOKS is on."""
    if not hooks_enabled():
        return None
    runner = get_runner()
    runner.start()
    count = len(runner.hooks(refresh=True))
    logger.info('[PLUGIN HOOKS] watching %d hook(s) in %s', count, hooks_dir())
    return runner


def notify(kind: str, title: str, body: str | None = None, link: str | None = None) -> None:
    """Forward an admin/household notification to hooks that listen for ``notify``."""
    if not hooks_enabled() or _runner is None:
        return
    _runner.dispatch({
        'type': 'notify',
        'payload': {'kind': kind, 'title': title, 'body': body, 'link': link},
        'ts': time.time(),
    })


def status() -> dict[str, Any]:
    enabled = hooks_enabled()
    runner = get_runner()
    return {
        'enabled': enabled,
        'dir': str(hooks_dir()),
        'events': list(KNOWN_EVENTS),
        'hooks': [h.to_dict() for h in runner.hooks(refresh=True)],
        'runs': runner.recent_runs(),
    }
