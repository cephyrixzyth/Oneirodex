"""Agent-harness files must never be tracked, whatever agent or model is in use.

The human ruled on 2026-09-17: ``CLAUDE.md`` / ``AGENTS.md`` (how an agent is run
against this repo -- seats, skills, ship procedure) and the ``.claude/`` /
``.cursor/`` kit stay off GitHub. PR #115 had tracked the two files on the
theory that a fresh clone needed project instructions; the conventions a
contributor actually needs now live in ``CONTRIBUTING.md`` instead.

This test is the guard the ruling asked for. It reads the *index*, not the
working tree, so it fails the moment any agent stages one of these paths --
including a future one that has never read the ruling.

Agent *handoff briefs* are the same class (PR #140, 2026-09-18, tried to route
one into ``docs/HANDOFF.md`` because the root ``/*.md`` ignore swallowed it).
They describe how an agent is run -- plan files, memories, queue mechanics --
and name the operator's own hosts and containers. They live in ``docs/_private/``
(ignored) like the 2026-09-01 brief before them.

The owner extended the ruling on 2026-12-02: skills, agent plans
(``docs/superpowers/``), agent-only docs and the ``.cursor/`` bootstrap are
AI-agent work too and stay local, as does the AI review-program evidence
(``docs/dev/parity-evidence/``, ``docs/dev/behavior-parity-review.md``).
Nothing is exempt.
"""

from __future__ import annotations

import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]

# Paths (or prefixes ending in '/') that must never appear in `git ls-files`.
FORBIDDEN = (
    'CLAUDE.md',
    'AGENTS.md',
    '.claude/',
    '.agents/',
    '.cursor/',
    'docs/HANDOFF.md',
    'docs/_private/',
    'docs/superpowers/',
    'docs/dev/agent-locks.md',
    'docs/dev/agent-skills.md',
    'docs/dev/issue-assess-agent.md',
    'scripts/ship_commit.py',
    'scripts/ops/README.md',
    'scripts/ops/unraid_*.py',
    'docs/strategy/',
    'docs/research/',
    'docs/dev/parity-evidence/',
    'docs/dev/behavior-parity-review.md',
)

EXEMPT: frozenset[str] = frozenset()


def _tracked_paths() -> list[str]:
    try:
        out = subprocess.run(
            ['git', '-c', 'safe.directory=*', 'ls-files', '-z', '--', *FORBIDDEN],
            cwd=ROOT, check=True, capture_output=True,
        ).stdout
    except (FileNotFoundError, subprocess.CalledProcessError) as exc:  # pragma: no cover
        pytest.skip(f'git unavailable for the hygiene check: {exc}')
    return [p for p in out.decode('utf-8').split('\0') if p]


def test_agent_harness_files_are_not_tracked():
    offenders = sorted(p for p in _tracked_paths() if p not in EXEMPT)
    assert not offenders, (
        'agent-harness paths are tracked in git; the human ruled they stay local '
        '(2026-09-17). Untrack them with `git rm --cached`:\n  ' + '\n  '.join(offenders)
    )


def test_gitignore_still_names_the_policy():
    """The ignore lines are the first line of defence; the test is the second."""
    text = (ROOT / '.gitignore').read_text(encoding='utf-8')
    for line in ('/AGENTS.md', '/CLAUDE.md', '.claude/', '.agents/', '.cursor/', 'docs/_private/', 'docs/superpowers/'):
        assert line in text, f'{line!r} missing from .gitignore'


# Per-member state the running app writes into the library folder. Two such
# files (one member's install states, another's wanted updates) were committed
# from a development instance. The image build already excludes this folder
# (.dockerignore); the repository must not carry it either.
PER_MEMBER_RUNTIME_STATE = (
    'oneirodex/static/library/client_lifecycle/',
    'oneirodex/static/library/wanted_updates/',
)


def test_per_member_runtime_state_is_not_tracked():
    try:
        out = subprocess.run(
            ['git', '-c', 'safe.directory=*', 'ls-files', '-z', '--', *PER_MEMBER_RUNTIME_STATE],
            cwd=ROOT, check=True, capture_output=True,
        ).stdout
    except (FileNotFoundError, subprocess.CalledProcessError) as exc:  # pragma: no cover
        pytest.skip(f'git unavailable for the hygiene check: {exc}')
    offenders = sorted(p for p in out.decode('utf-8').split('\0') if p)
    assert not offenders, (
        'per-member runtime state is tracked in git. '
        'Untrack it with `git rm --cached`:\n  ' + '\n  '.join(offenders)
    )
    text = (ROOT / '.gitignore').read_text(encoding='utf-8')
    for line in PER_MEMBER_RUNTIME_STATE:
        assert line in text, f'{line!r} missing from .gitignore'
