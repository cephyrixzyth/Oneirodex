"""Every save of one game in one line of time: browser, RetroArch, handheld, PC."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import select

from oneirodex.models import (
    EmulatorSave, EmulatorSaveGeneration, PcSaveSnapshot, PlaySession, RetroarchFile,
    RetroarchFileVersion,
)
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import emulator_saves as saves

MAX_ENTRIES = 200


def _utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _played_by(user_id: int, game_uuid: str):
    """A function giving the seconds played up to a moment, or None with no sessions."""
    sessions = [
        (_utc(started), int(seconds or 0)) for started, seconds in db.session.execute(
            select(PlaySession.started_at, PlaySession.duration_seconds)
            .where(PlaySession.user_id == user_id, PlaySession.game_uuid == game_uuid)
        ).all() if started
    ]

    def played(moment: datetime | None) -> int | None:
        if not sessions or moment is None:
            return None
        total = 0
        for started, seconds in sessions:
            total += max(0, min(seconds, int((moment - started).total_seconds())))
        return total

    return played


def timeline(user, game) -> dict:
    played = _played_by(user.id, game.uuid)
    entries: list[dict] = []

    def add(kind, at, size, device, current, **extra):
        moment = _utc(at)
        entries.append({
            'kind': kind, 'at': moment.isoformat() if moment else None, 'size_bytes': int(size or 0),
            'device': device, 'current': current, 'played_seconds': played(moment), **extra,
        })

    rows = saves.list_saves(user.id, game.uuid)
    for row in rows:
        kind = 'state' if saves.is_state_slot(row) else 'battery'
        add(kind, row.updated_at, row.size_bytes, row.device_name, True,
            slot_name=row.slot_name, revision=row.revision, version_id=None)
    by_id = {row.id: row for row in rows}
    if by_id:
        for item in db.session.execute(
            select(EmulatorSaveGeneration).where(EmulatorSaveGeneration.save_id.in_(by_id))
            .order_by(EmulatorSaveGeneration.id.desc()).limit(MAX_ENTRIES)
        ).scalars():
            owner = by_id[item.save_id]
            kind = 'state' if saves.is_state_slot(owner) else 'battery'
            add(kind, item.saved_at or item.created_at, item.size_bytes, item.device_name, False,
                slot_name=owner.slot_name, revision=owner.revision, version_id=item.id)

    battery = next((row for row in rows if row.slot_name == saves.CLOUD_SRAM_SLOT), None)
    choices = []
    files = list(db.session.execute(
        select(RetroarchFile).filter_by(user_id=user.id, game_uuid=game.uuid)
    ).scalars())
    for row in files:
        if row.link == 'linked':
            continue  # its versions are the battery save's, listed above
        for item in db.session.execute(
            select(RetroarchFileVersion).filter_by(file_id=row.id)
        ).scalars():
            add('retroarch', item.saved_at, item.size_bytes, item.device_name,
                bool(row.md5) and item.version == row.version,
                path=row.path, file_id=row.id, version=item.version)
        if row.link == 'choose' and battery is not None:
            device_at, library_at = _utc(row.updated_at), _utc(battery.updated_at)
            choices.append({
                'file_id': row.id, 'path': row.path,
                'device': {'device': row.device_name, 'at': device_at.isoformat(),
                           'size_bytes': row.size_bytes, 'played_seconds': played(device_at)},
                'library': {'device': battery.device_name,
                            'at': library_at.isoformat() if library_at else None,
                            'size_bytes': battery.size_bytes, 'played_seconds': played(library_at)},
            })

    newest = None
    for row in db.session.execute(
        select(PcSaveSnapshot).filter_by(user_id=user.id, game_uuid=game.uuid)
        .order_by(PcSaveSnapshot.revision.desc())
    ).scalars():
        newest = newest or row.revision
        add('pc', row.created_at, row.size_bytes, row.device_name, row.revision == newest,
            revision=row.revision)

    entries.sort(key=lambda entry: entry['at'] or '', reverse=True)
    return {'entries': entries[:MAX_ENTRIES], 'truncated': len(entries) > MAX_ENTRIES, 'choices': choices}
