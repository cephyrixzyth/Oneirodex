#!/usr/bin/env python3
"""Fail when ``requirements.lock`` no longer matches ``requirements.txt``.

Why this exists
---------------
The Docker image and the desktop builds install from ``requirements.lock``
with ``--require-hashes``. Dependency update PRs change ``requirements.txt``
only, so the lock silently fell several releases behind and the image kept
shipping older packages than ``requirements.txt`` names.

What it checks
--------------
Every ``name==version`` pin in ``requirements.txt`` must appear in
``requirements.lock`` at the same version. Names compare the way pip compares
them (case-insensitive, with ``-``, ``_`` and ``.`` equal) and extras are
ignored. It reads two files and needs no network, so it is not affected by
new upstream releases of packages the lock pulls in indirectly.

To fix a failure, regenerate the lock with the command in its header
(Python 3.12, the Docker image's version):

    pip-compile --allow-unsafe --generate-hashes --no-emit-index-url \
        --output-file=requirements.lock requirements.txt

Usage
-----
    python scripts/check_requirements_lock.py     # exit 1 on drift
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

_PIN = re.compile(r'^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]*\])?\s*==\s*([^\s;\\#]+)')


def normalize(name: str) -> str:
    return re.sub(r'[-_.]+', '-', name).lower()


def parse_pins(text: str) -> dict[str, str]:
    """Return ``{normalized name: version}`` for each ``name==version`` line."""
    pins: dict[str, str] = {}
    for line in text.splitlines():
        match = _PIN.match(line.strip())
        if match:
            pins[normalize(match.group(1))] = match.group(2)
    return pins


def find_drift(requirements_text: str, lock_text: str) -> list[str]:
    wanted = parse_pins(requirements_text)
    locked = parse_pins(lock_text)
    problems = []
    for name, version in sorted(wanted.items()):
        if name not in locked:
            problems.append(f'{name}=={version} is missing from requirements.lock')
        elif locked[name] != version:
            problems.append(
                f'{name}: requirements.txt pins {version}, requirements.lock pins {locked[name]}'
            )
    return problems


def main() -> int:
    problems = find_drift(
        (ROOT / 'requirements.txt').read_text(encoding='utf-8'),
        (ROOT / 'requirements.lock').read_text(encoding='utf-8'),
    )
    if not problems:
        return 0
    sys.stderr.write('requirements.lock does not match requirements.txt:\n')
    for problem in problems:
        sys.stderr.write(f'  {problem}\n')
    sys.stderr.write(
        'Regenerate it with the pip-compile command in the header of requirements.lock.\n'
    )
    return 1


if __name__ == '__main__':
    sys.exit(main())
