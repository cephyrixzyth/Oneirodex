"""Onei's city, shared by the whole household (docs/dev/onei-story.md, phase 2).

The clock drives the nightly routine: one night of chapter one per day since
the household first saw the city. Household milestones make the lasting
changes: each one the library reaches moves the story one night further, so
a busy household relights the missing lamp sooner. Lit lamps never go dark
again, because the night only ever counts up.

The only stored value is the day the city was first seen, kept in the
GlobalSettings JSON so no schema change is needed.
"""
from __future__ import annotations

from datetime import date, datetime, timezone

from sqlalchemy import func, select

CHAPTER_ONE_NIGHTS = 25
SETTINGS_KEY = 'onei_world'

# (id, label, kind, threshold). Labels are shown to members, so they describe
# the household, never a person.
MILESTONES: tuple[tuple[str, str, str, int], ...] = (
    ('first_game', 'The first game joined the library', 'games', 1),
    ('ten_games', 'Ten games in the library', 'games', 10),
    ('fifty_games', 'Fifty games in the library', 'games', 50),
    ('two_hundred_games', 'Two hundred games in the library', 'games', 200),
    ('first_play', 'Someone played a game here', 'plays', 1),
    ('twenty_plays', 'Twenty play sessions', 'plays', 20),
    ('second_member', 'A second member joined', 'members', 2),
)


def _today() -> date:
    return datetime.now(timezone.utc).date()


def _started_on(today: date) -> date:
    """The household's first night, recorded on first read."""
    from oneirodex.utils.global_settings import global_settings_row

    row = global_settings_row()
    if row is None:
        return today
    settings = dict(row.settings or {})
    world = settings.get(SETTINGS_KEY)
    raw = world.get('started_on') if isinstance(world, dict) else None
    try:
        started = date.fromisoformat(raw) if isinstance(raw, str) else None
    except ValueError:
        started = None
    if started is not None and started <= today:
        return started
    settings[SETTINGS_KEY] = {'started_on': today.isoformat()}
    row.settings = settings
    _commit()
    return today


def _commit() -> None:
    from oneirodex.runtime_native.db_session import native_db as db

    try:
        db.session.commit()
    except Exception:
        db.session.rollback()


def household_counts() -> dict[str, int]:
    from oneirodex.models import Game, User
    from oneirodex.models.library import PlaySession
    from oneirodex.runtime_native.db_session import native_db as db

    def count(model) -> int:
        return int(db.session.execute(select(func.count()).select_from(model)).scalar() or 0)

    return {'games': count(Game), 'plays': count(PlaySession), 'members': count(User)}


def world_state(*, today: date | None = None, counts: dict[str, int] | None = None) -> dict:
    today = today or _today()
    started = _started_on(today)
    counts = counts if counts is not None else household_counts()
    milestones = [
        {'id': key, 'label': label, 'reached': counts.get(kind, 0) >= threshold}
        for key, label, kind, threshold in MILESTONES
    ]
    reached = sum(1 for item in milestones if item['reached'])
    nights_seen = max(0, (today - started).days)
    night = min(CHAPTER_ONE_NIGHTS - 1, nights_seen + reached)
    return {
        'chapter': 1,
        'night': night,
        'nights_in_chapter': CHAPTER_ONE_NIGHTS,
        'started_on': started.isoformat(),
        'milestones': milestones,
    }
