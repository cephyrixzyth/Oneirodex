"""Play-alongs: one game, several people, and talk that waits until you are there.

A game is split into parts. What somebody writes belongs to a part, and the
server hands it out only to people who have finished that part; everybody else
learns that something was said, not what.
"""
from __future__ import annotations

from datetime import date

from sqlalchemy import select

from oneirodex.models import Game, PlayAlong, PlayAlongComment, PlayAlongMember
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import household

MAX_PARTS = 60
MAX_TEXT = 4000
MAX_COMMENTS = 2000


def _line(value, limit: int) -> str:
    return ' '.join(str(value or '').split())[:limit]


def _parts(value) -> list[str]:
    if not isinstance(value, list) or len(value) > MAX_PARTS:
        raise ValueError(f'A play-along has at most {MAX_PARTS} parts')
    parts = [line for line in (_line(name, 80) for name in value) if line]
    if not parts:
        raise ValueError('Name at least one part of the game')
    return parts


def _until(value) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(str(value))
    except ValueError:
        raise ValueError('Choose a date') from None


def _can_open(user, along: PlayAlong) -> bool:
    from oneirodex.utils.library_acl import user_can_access_game

    game = db.session.execute(select(Game).filter_by(uuid=along.game_uuid)).scalars().first()
    return game is not None and user_can_access_game(user, game)


def _find(user, along_id: int) -> PlayAlong:
    along = db.session.get(PlayAlong, along_id)
    if along is None or not _can_open(user, along):
        raise LookupError('Play-along not found')
    return along


def _is_admin(user) -> bool:
    from oneirodex.utils.role_catalog import normalize_role

    return normalize_role(user.role) == 'admin'


def _hosted(user, along_id: int) -> PlayAlong:
    along = _find(user, along_id)
    if along.host_id != user.id and not _is_admin(user):
        raise ValueError('Only the host can do that')
    return along


def create(user, game, fields: dict) -> dict:
    from oneirodex.utils.library_acl import user_can_access_game
    from oneirodex.utils.notifications import notify_user

    invited = household.pick(user, fields.get('guest_ids'))
    along = PlayAlong(host_id=user.id, game_uuid=game.uuid, parts=_parts(fields.get('parts')),
                      title=_line(fields.get('title'), 120) or f'{game.name} together'[:120],
                      ends_on=_until(fields.get('ends_on')))
    db.session.add(along)
    db.session.flush()
    db.session.add(PlayAlongMember(along_id=along.id, user_id=user.id, reached=0))
    db.session.commit()
    along_id, title = along.id, along.title
    for guest in invited:
        # Somebody who cannot open the game is not told its name.
        if user_can_access_game(guest, game):
            notify_user(guest.id, kind='play_along', title=f'{user.name} asks you to play along: {title}',
                        link=f'/play-alongs/{along_id}', actor_user_id=user.id)
    return view(user, along_id)


def change(user, along_id: int, fields: dict) -> dict:
    along = _hosted(user, along_id)
    if 'title' in fields:
        along.title = _line(fields['title'], 120) or along.title
    if 'ends_on' in fields:
        along.ends_on = _until(fields['ends_on'])
    if 'parts' in fields:
        parts = _parts(fields['parts'])
        # Comments and progress count parts, so what is there may be renamed but not taken out.
        if len(parts) < len(along.parts):
            raise ValueError('Parts can be renamed and added at the end, but not taken out')
        along.parts = parts
    db.session.commit()
    return view(user, along.id)


def remove(user, along_id: int) -> None:
    db.session.delete(_hosted(user, along_id))
    db.session.commit()


def reach(user, along_id: int, reached) -> dict:
    """Join, or say how many parts are finished."""
    along = _find(user, along_id)
    if type(reached) is not int or not 0 <= reached <= len(along.parts):
        raise ValueError('Choose one of the parts')
    row = db.session.get(PlayAlongMember, (along.id, user.id))
    if row is None:
        db.session.add(PlayAlongMember(along_id=along.id, user_id=user.id, reached=reached))
    else:
        row.reached = reached
    db.session.commit()
    return view(user, along.id)


def leave(user, along_id: int) -> dict:
    along = _find(user, along_id)
    row = db.session.get(PlayAlongMember, (along.id, user.id))
    if row is not None:
        db.session.delete(row)
        db.session.commit()
    return view(user, along.id)


def comment(user, along_id: int, fields: dict) -> dict:
    from oneirodex.utils.notifications import notify_user

    along = _find(user, along_id)
    me = db.session.get(PlayAlongMember, (along.id, user.id))
    if me is None:
        raise ValueError('Join in before you write something')
    text = str(fields.get('text') or '').strip()
    if not text or len(text) > MAX_TEXT:
        raise ValueError(f'Write something, up to {MAX_TEXT} characters')
    part = fields.get('part', me.reached)
    if type(part) is not int or not 0 <= part <= len(along.parts):
        raise ValueError('Choose one of the parts')
    if len(db.session.execute(select(PlayAlongComment.id).filter_by(along_id=along.id)).all()) >= MAX_COMMENTS:
        raise ValueError('This play-along is full')
    db.session.add(PlayAlongComment(along_id=along.id, user_id=user.id, part=part, text=text))
    db.session.commit()
    title, along_id = along.title, along.id
    there = db.session.execute(select(PlayAlongMember.user_id).where(
        PlayAlongMember.along_id == along_id, PlayAlongMember.reached >= part,
        PlayAlongMember.user_id != user.id)).scalars().all()
    for user_id in there:
        notify_user(user_id, kind='play_along', title=f'{user.name} wrote in {title}',
                    link=f'/play-alongs/{along_id}', actor_user_id=user.id)
    return view(user, along_id)


def remove_comment(user, along_id: int, comment_id: int) -> dict:
    along = _find(user, along_id)
    row = db.session.get(PlayAlongComment, comment_id)
    if row is None or row.along_id != along.id:
        raise LookupError('Comment not found')
    if user.id not in (row.user_id, along.host_id) and not _is_admin(user):
        raise ValueError('Only the writer and the host can do that')
    db.session.delete(row)
    db.session.commit()
    return view(user, along.id)


def _cards(user, alongs) -> dict[str, dict]:
    from oneirodex.utils.cover_url import game_cover_urls
    from oneirodex.utils.library_acl import apply_game_access_filters

    uuids = {along.game_uuid for along in alongs}
    if not uuids:
        return {}
    games = list(db.session.execute(
        apply_game_access_filters(select(Game).where(Game.uuid.in_(uuids)), user)).scalars())
    covers = game_cover_urls(games)
    return {game.uuid: {'uuid': game.uuid, 'name': game.name, 'cover_url': covers.get(game.uuid)} for game in games}


def _head(user, along: PlayAlong, game: dict, members, names) -> dict:
    mine = next((row for row in members if row.user_id == user.id), None)
    return {'id': along.id, 'title': along.title, 'game': game, 'parts': along.parts,
            'host': names.get(along.host_id), 'hosting': along.host_id == user.id or _is_admin(user),
            'ends_on': along.ends_on.isoformat() if along.ends_on else None,
            'joined': mine is not None, 'reached': mine.reached if mine else 0,
            'members': [{'id': row.user_id, 'name': names.get(row.user_id, ''), 'reached': row.reached}
                        for row in sorted(members, key=lambda row: (-row.reached, names.get(row.user_id, '')))]}


def listing(user, *, game_uuid: str | None = None) -> list[dict]:
    query = select(PlayAlong).order_by(PlayAlong.id.desc()).limit(100)
    if game_uuid:
        query = query.where(PlayAlong.game_uuid == game_uuid)
    alongs = list(db.session.execute(query).scalars())
    cards = _cards(user, alongs)
    alongs = [along for along in alongs if along.game_uuid in cards]
    members: dict[int, list] = {}
    for row in db.session.execute(select(PlayAlongMember).where(
            PlayAlongMember.along_id.in_([along.id for along in alongs]))).scalars():
        members.setdefault(row.along_id, []).append(row)
    names = household.names({along.host_id for along in alongs}
                            | {row.user_id for rows in members.values() for row in rows})
    return [_head(user, along, cards[along.game_uuid], members.get(along.id, []), names) for along in alongs]


def view(user, along_id: int) -> dict:
    along = _find(user, along_id)
    members = list(db.session.execute(select(PlayAlongMember).filter_by(along_id=along.id)).scalars())
    comments = list(db.session.execute(
        select(PlayAlongComment).filter_by(along_id=along.id).order_by(PlayAlongComment.id)).scalars())
    names = household.names({along.host_id} | {row.user_id for row in members} | {row.user_id for row in comments})
    head = _head(user, along, _cards(user, [along])[along.game_uuid], members, names)
    said, waiting = [], {}
    for row in comments:
        if row.part <= head['reached'] or row.user_id == user.id:
            said.append({'id': row.id, 'name': names.get(row.user_id, ''), 'part': row.part, 'text': row.text,
                         'created_at': row.created_at.isoformat(),
                         'can_remove': head['hosting'] or row.user_id == user.id})
        else:
            waiting[row.part] = waiting.get(row.part, 0) + 1
    return {**head, 'comments': said,
            'waiting': [{'part': part, 'count': count} for part, count in sorted(waiting.items())]}
