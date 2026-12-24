"""Which app walkthroughs an account has finished or skipped.

Each walkthrough is offered once per account. Finishing and skipping are stored
the same way: either answer means "don't offer it again". Replaying one from
the account menu or Help does not need the stored answer to change.
"""
from __future__ import annotations

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.models import UserPreference


def available_walkthroughs(user) -> tuple[str, ...]:
    """The walkthroughs this account can take."""
    return ('member', 'admin') if getattr(user, 'role', None) == 'admin' else ('member',)


def walkthrough_state(user) -> dict[str, bool]:
    """``{walkthrough: finished or skipped}`` for the ones this account can take."""
    stored = getattr(getattr(user, 'preferences', None), 'walkthroughs_done', None)
    # The JSON column hands back a dict when a value fails to decode.
    done = stored if isinstance(stored, list) else []
    return {name: name in done for name in available_walkthroughs(user)}


def finish_walkthrough(user, name) -> None:
    """Record ``name`` as finished or skipped. Raises ValueError when unknown."""
    state = walkthrough_state(user)
    if not isinstance(name, str) or name not in state:
        raise ValueError('Unknown walkthrough')
    if state[name]:
        return
    prefs = user.preferences
    if prefs is None:
        prefs = UserPreference(user_id=user.id)
        db.session.add(prefs)
        user.preferences = prefs
    prefs.walkthroughs_done = [key for key, done in state.items() if done or key == name]
    db.session.commit()
