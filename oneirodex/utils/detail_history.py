"""What a game's details said before, who changed them, and which ones only a person may change.

Many places write to a game: scans, IGDB, Steam and other sources, artwork
tools, people. Instead of asking each of them to keep a history and mind the
locks, this watches the database session: just before changed games are saved,
it notes what changed and puts back anything a machine wrote over a lock.

``by('Steam')`` around a write names its source. Without it, a write during a
member's request is theirs, and any other write is the scan's. Locks do not
stop a person.
"""
from __future__ import annotations

from contextlib import contextmanager
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone

from sqlalchemy import event, inspect, select
from sqlalchemy.orm import Session

#: Field on the page -> what the page calls it, in the page's order.
FIELDS = {
    'name': 'Title', 'summary': 'Summary', 'storyline': 'About',
    'first_release_date': 'Release date', 'developer': 'Developer', 'publisher': 'Publisher',
    'genres': 'Genres', 'themes': 'Themes', 'game_modes': 'Game modes',
    'player_perspectives': 'Perspectives', 'video_urls': 'Videos',
}
_LISTS = ('genres', 'themes', 'game_modes', 'player_perspectives')
_COMPANIES = ('developer', 'publisher')
#: Changes older than this are forgotten, except the latest per detail.
KEEP_DAYS = 365
SHOWN = 100

_source: ContextVar[tuple[str, int | None] | None] = ContextVar('oneirodex_detail_source', default=None)


@contextmanager
def _writing(source: str, user_id: int | None):
    token = _source.set((source, user_id))
    try:
        yield
    finally:
        _source.reset(token)


def _writer() -> tuple[str, int | None]:
    from oneirodex.utils.event_logging import acting_user_id

    user_id = acting_user_id()
    return _source.get() or (('Edited by hand', user_id) if user_id else ('Library scan', None))


def by(source: str):
    return _writing(source, None)


def by_person(user):
    return _writing('Edited by hand', user.id)


def _text(value):
    return value.date().isoformat() if isinstance(value, datetime) else value


def _change(session, game, field):
    """(old, new, put the old value back) when ``field`` is about to be saved differently, else None."""
    from oneirodex.models import Developer, Publisher

    attributes = inspect(game).attrs
    if field in _LISTS:
        history = getattr(attributes, field).history
        if not history.added and not history.deleted:
            return None
        before = [*(history.unchanged or ()), *(history.deleted or ())]
        now = [*(history.unchanged or ()), *(history.added or ())]
        return (sorted(row.name for row in before), sorted(row.name for row in now),
                lambda: setattr(game, field, before))
    if field in _COMPANIES:
        model = {'developer': Developer, 'publisher': Publisher}[field]
        link, key = getattr(attributes, field).history, getattr(attributes, f'{field}_id').history
        if not link.has_changes() and not key.has_changes():
            return None
        old = (link.deleted or [None])[0] if link.has_changes() else None
        old_id = old.id if old is not None else (key.deleted or key.unchanged or [None])[0]
        old = old or (session.get(model, old_id) if old_id else None)
        if link.has_changes():
            new = getattr(game, field)
        else:
            new_id = getattr(game, f'{field}_id')
            new = session.get(model, new_id) if new_id else None

        def restore():
            if link.has_changes():
                setattr(game, field, old)
            setattr(game, f'{field}_id', old_id)

        return (old.name if old else None), (new.name if new else None), restore
    history = getattr(attributes, field).history
    if not history.has_changes() or not history.deleted:
        return None
    old, new = history.deleted[0], getattr(game, field)
    return _text(old), _text(new), lambda: setattr(game, field, old)


def _note(game, field):
    """Remember who wrote this detail; the save often happens later, somewhere else."""
    inspect(game).info.setdefault('detail_sources', {})[field] = _writer()


def watch(model) -> None:
    """Called once, when the models are complete."""
    for field in FIELDS:
        if field in _LISTS:
            for name in ('append', 'remove'):
                event.listen(getattr(model, field), name,
                             lambda game, _value, _initiator, field=field: _note(game, field))
            continue
        for column in ((field, f'{field}_id') if field in _COMPANIES else (field,)):
            # active_history: read the old value first, even if nobody had looked at it.
            event.listen(getattr(model, column), 'set',
                         lambda game, _new, _old, _initiator, field=field: _note(game, field), active_history=True)


@event.listens_for(Session, 'before_flush')
def _before_flush(session, _context, _instances):
    from oneirodex.models import Game, GameFieldChange

    for game in [item for item in session.dirty if isinstance(item, Game)]:
        sources = inspect(game).info.pop('detail_sources', None)
        if not sources:
            continue
        with session.no_autoflush:
            for field, (source, user_id) in sources.items():
                found = _change(session, game, field)
                if found is None or (found[0] or None) == (found[1] or None):
                    continue
                old, new, restore = found
                if field in (game.locked_fields or ()) and user_id is None:
                    restore()
                    inspect(game).info.pop('detail_sources', None)
                    continue
                session.add(GameFieldChange(game_uuid=game.uuid, field=field, old=old, new=new,
                                            source=source, user_id=user_id))


# -- for the page -------------------------------------------------------------

def _db():
    from oneirodex.runtime_native.db_session import native_db

    return native_db.session


def view(game) -> dict:
    from oneirodex.models import GameFieldChange, User

    session = _db()
    rows = session.execute(
        select(GameFieldChange, User.name).outerjoin(User, User.id == GameFieldChange.user_id)
        .where(GameFieldChange.game_uuid == game.uuid).order_by(GameFieldChange.id.desc()).limit(SHOWN)).all()
    locked = set(game.locked_fields or ())
    latest: dict[str, str] = {}
    changes = []
    for row, name in rows:
        who = name or row.source
        latest.setdefault(row.field, who)
        changes.append({'id': row.id, 'field': row.field, 'label': FIELDS.get(row.field, row.field),
                        'old': row.old, 'new': row.new, 'by': who, 'at': row.created_at.isoformat()})
    return {
        'fields': [{'field': field, 'label': label, 'locked': field in locked, 'from': latest.get(field)}
                   for field, label in FIELDS.items()],
        'changes': changes,
    }


def set_lock(game, field: str, locked: bool) -> None:
    if field not in FIELDS:
        raise ValueError(f'Unknown detail: {field}')
    fields = set(game.locked_fields or ())
    (fields.add if locked else fields.discard)(field)
    game.locked_fields = sorted(fields) or None
    _db().commit()


def undo(game, change_id: int, user) -> None:
    """Put one detail back to what it was before ``change_id``."""
    from oneirodex.models import Developer, GameFieldChange, GameMode, Genre, PlayerPerspective, Publisher, Theme

    session = _db()
    row = session.get(GameFieldChange, change_id)
    if row is None or row.game_uuid != game.uuid:
        raise LookupError('That change is no longer kept')
    field, value = row.field, row.old
    if field in _LISTS:
        model = {'genres': Genre, 'themes': Theme, 'game_modes': GameMode,
                 'player_perspectives': PlayerPerspective}[field]
        value = session.execute(select(model).where(model.name.in_(value or []))).scalars().all()
    elif field in _COMPANIES:
        model = {'developer': Developer, 'publisher': Publisher}[field]
        value = session.execute(select(model).filter_by(name=value)).scalars().first() if value else None
    elif field == 'first_release_date' and value:
        value = datetime.fromisoformat(value)
    elif field == 'name' and not value:
        raise ValueError('A game needs a title')
    with by_person(user):
        setattr(game, field, value)
        session.commit()


def forget_old() -> int:
    from sqlalchemy import delete, func

    from oneirodex.models import GameFieldChange

    session = _db()
    latest = select(func.max(GameFieldChange.id)).group_by(GameFieldChange.game_uuid, GameFieldChange.field)
    gone = session.execute(delete(GameFieldChange).where(
        GameFieldChange.created_at < datetime.now(timezone.utc) - timedelta(days=KEEP_DAYS),
        GameFieldChange.id.notin_(latest))).rowcount
    session.commit()
    return gone
