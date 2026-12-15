"""Onei's city, shared by the whole household (docs/dev/onei-story.md, phase 2).

The clock drives the nightly routine: one night per day since the household
began the current chapter. Household milestones make the lasting changes:
each one the library reaches during a chapter moves it one night further, so
a busy household relights a missing lamp sooner. Lit lamps never go dark
again, because the story only ever counts up.

A chapter is 25 nights. When one ends and the next is written, the next
begins on the day the household first sees it, so a household that waited at
the end of the story for a new chapter starts it at its first night instead
of skipping ahead. Only one chapter opens per read.

The stored values are the day the city was first seen, the current chapter
with the day it began and how many milestones were already reached, and the
furthest night shown in that chapter, kept in the GlobalSettings JSON so no
schema change is needed. The furthest night is what keeps lamps lit when a
count drops (games removed, a member deleted) or the server clock moves back.
"""
from __future__ import annotations

from datetime import date, datetime, timezone

from sqlalchemy import func, select

NIGHTS_PER_CHAPTER = 25
# Kept for older callers; every chapter has the same number of nights.
CHAPTER_ONE_NIGHTS = NIGHTS_PER_CHAPTER
# Chapters written in the member app (frontend/member-app/src/onei/chapters.ts).
CHAPTERS_WRITTEN = 10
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
    ('five_hundred_games', 'Five hundred games in the library', 'games', 500),
    ('hundred_plays', 'A hundred play sessions', 'plays', 100),
    ('third_member', 'A third member joined', 'members', 3),
    ('five_hundred_plays', 'Five hundred play sessions', 'plays', 500),
    ('thousand_games', 'A thousand games in the library', 'games', 1000),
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
    settings[SETTINGS_KEY] = {
        **(world if isinstance(world, dict) else {}),
        'started_on': today.isoformat(),
    }
    row.settings = settings
    _commit()
    return today


def _remember_night(night: int) -> int:
    """The furthest night reached in this chapter, ``night`` included, recorded when it grows."""
    from oneirodex.utils.global_settings import global_settings_row

    row = global_settings_row()
    if row is None:
        return night
    settings = dict(row.settings or {})
    world = settings.get(SETTINGS_KEY)
    world = dict(world) if isinstance(world, dict) else {}
    best = world.get('best_night')
    best = best if isinstance(best, int) and 0 <= best < NIGHTS_PER_CHAPTER else -1
    if night <= best:
        return best
    world['best_night'] = night
    settings[SETTINGS_KEY] = world
    row.settings = settings
    _commit()
    return night


def _commit() -> None:
    from oneirodex.runtime_native.db_session import native_db as db

    try:
        db.session.commit()
    except Exception:
        db.session.rollback()


def _chapter_record() -> dict:
    """The stored chapter progress, or an empty dict before chapter two."""
    from oneirodex.utils.global_settings import global_settings_row

    row = global_settings_row()
    world = (row.settings or {}).get(SETTINGS_KEY) if row is not None else None
    return dict(world) if isinstance(world, dict) else {}


def _save_chapter_record(chapter: int, began: date, base: int) -> None:
    from oneirodex.utils.global_settings import global_settings_row

    row = global_settings_row()
    if row is None:
        return
    settings = dict(row.settings or {})
    world = dict(settings.get(SETTINGS_KEY) or {})
    world.update({'chapter': chapter, 'chapter_started_on': began.isoformat(),
                  'chapter_milestones': base, 'best_night': 0})
    settings[SETTINGS_KEY] = world
    row.settings = settings
    _commit()


def chapter_progress(record: dict, *, today: date, started: date, reached: int,
                     written: int = CHAPTERS_WRITTEN) -> tuple[int, int, bool]:
    """(chapter, night, opened_new_chapter) for the stored record.

    Chapter one counts from the first day plus every milestone reached.
    Later chapters count from the day they opened plus milestones reached
    since then. A finished chapter opens the next written one today.
    """
    try:
        chapter = max(1, int(record.get('chapter') or 1))
        began = date.fromisoformat(str(record.get('chapter_started_on')))
        base = max(0, int(record.get('chapter_milestones') or 0))
    except (TypeError, ValueError):
        chapter, began, base = 1, started, 0
    if chapter == 1:
        began, base = started, 0
    chapter = min(chapter, max(1, written))
    began = min(began, today)
    progress = (today - began).days + max(0, reached - base)
    if progress >= NIGHTS_PER_CHAPTER and chapter < written:
        return chapter + 1, 0, True
    return chapter, min(NIGHTS_PER_CHAPTER - 1, progress), False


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
    chapter, night, opened = chapter_progress(
        _chapter_record(), today=today, started=started, reached=reached,
    )
    if opened:
        _save_chapter_record(chapter, today, reached)
    else:
        night = _remember_night(night)
    return {
        'chapter': chapter,
        'night': night,
        'nights_in_chapter': NIGHTS_PER_CHAPTER,
        'chapters_written': CHAPTERS_WRITTEN,
        'started_on': started.isoformat(),
        'milestones': milestones,
    }
