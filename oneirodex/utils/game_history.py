"""A game's history as one timeline (harvest item: game history timeline).

Library events anyone who can see the game may see (when it was released,
added, and when update or extra files arrived) merged with the asking
member's own events (their downloads, play sessions with notes, save slots
and copies). Other members' activity is never included.
"""

from __future__ import annotations

import os
from datetime import date, datetime, time, timezone

from sqlalchemy import select

from oneirodex.runtime_native.db_session import native_db as db

MAX_EVENTS = 300


def _iso(value) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).isoformat()
    if isinstance(value, date):
        return datetime.combine(value, time(12, 0), tzinfo=timezone.utc).isoformat()
    return None


def _duration(seconds: int | None) -> str:
    total = max(int(seconds or 0), 0)
    hours, rest = divmod(total, 3600)
    minutes = rest // 60
    if hours:
        return f'{hours} h {minutes} min' if minutes else f'{hours} h'
    return f'{minutes} min' if minutes else 'under a minute'


def _event(kind: str, when, title: str, detail: str | None = None, *, mine: bool = False) -> dict | None:
    stamp = _iso(when)
    if stamp is None:
        return None
    return {'kind': kind, 'at': stamp, 'title': title, 'detail': detail or None, 'mine': mine}


def game_history(user_id: int, game) -> dict:
    """Timeline events for ``game`` as ``user_id`` may see them, newest first."""
    from oneirodex.models import (
        DownloadRequest,
        EmulatorSave,
        GameExtra,
        GameUpdate,
        PlaySession,
        UserGameCopy,
    )

    events: list[dict | None] = [
        _event('released', getattr(game, 'first_release_date', None), 'Released'),
        _event('added', getattr(game, 'date_created', None), 'Added to the library'),
    ]

    for row in db.session.execute(
        select(GameUpdate).where(GameUpdate.game_uuid == game.uuid)
    ).scalars():
        events.append(_event('update', row.created_at, 'Update file added',
                             os.path.basename(row.file_path or '') or None))
    for row in db.session.execute(
        select(GameExtra).where(GameExtra.game_uuid == game.uuid)
    ).scalars():
        label = {
            'translation_patch': 'Translation patch added',
            'manual': 'Manual added',
            'disc': 'Extra disc added',
        }.get(row.extra_kind or '', 'Extra file added')
        events.append(_event('extra', row.created_at, label,
                             os.path.basename(row.file_path or '') or None))

    for row in db.session.execute(
        select(DownloadRequest).where(
            DownloadRequest.game_uuid == game.uuid, DownloadRequest.user_id == user_id
        )
    ).scalars():
        status = (row.status or '').lower()
        title = 'You downloaded it' if status in ('available', 'complete', 'completed', 'done') \
            else 'You asked for a download'
        events.append(_event('download', row.request_time, title, None, mine=True))

    for row in db.session.execute(
        select(PlaySession)
        .where(PlaySession.game_uuid == game.uuid, PlaySession.user_id == user_id)
        .order_by(PlaySession.started_at.desc())
        .limit(MAX_EVENTS)
    ).scalars():
        if row.status == 'active':
            title = 'You started playing'
        else:
            title = f'You played for {_duration(row.duration_seconds)}'
        detail = (row.note or '').strip() or (
            'logged by hand' if row.client == 'manual' else f'on {row.client}' if row.client else None)
        events.append(_event('play', row.started_at, title, detail, mine=True))

    for row in db.session.execute(
        select(EmulatorSave).where(
            EmulatorSave.game_uuid == game.uuid, EmulatorSave.user_id == user_id,
            ~EmulatorSave.slot_name.startswith('pt-', autoescape=True),
        )
    ).scalars():
        events.append(_event('save', row.updated_at or row.created_at,
                             f'Save slot {row.slot_name} updated',
                             f'revision {row.revision}' if row.revision else None, mine=True))

    for row in db.session.execute(
        select(UserGameCopy).where(
            UserGameCopy.game_uuid == game.uuid, UserGameCopy.user_id == user_id
        )
    ).scalars():
        what = 'a digital copy' if row.kind == 'digital' else 'a copy'
        bits = [b for b in (row.edition, row.region, row.condition) if b]
        events.append(_event('copy', row.acquired_on or row.created_at, f'You got {what}',
                             ', '.join(bits) or None, mine=True))
        if row.lent_to and row.lent_on:
            events.append(_event('lent', row.lent_on, f'You lent it to {row.lent_to}', None, mine=True))

    kept = [event for event in events if event]
    kept.sort(key=lambda event: event['at'], reverse=True)
    return {'events': kept[:MAX_EVENTS], 'truncated': len(kept) > MAX_EVENTS}
