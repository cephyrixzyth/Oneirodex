"""Soundtracks that sit in a game's folder, and what members make of them.

Only folders that say they hold music are read, so a PC game's thousands of
sound effects never turn up as tracks. Files are played from where they are.
"""
from __future__ import annotations

import os
import random
import re
from pathlib import Path

from sqlalchemy import delete, func, select

from oneirodex.models import Game, GameTrack, MusicPlaylist, UserGameProgress, user_favorites
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils import chip_music

MEDIA_TYPES = {
    '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg',
    '.opus': 'audio/ogg', '.m4a': 'audio/mp4', '.wav': 'audio/wav',
}
_MUSIC = re.compile(r'\b(soundtracks?|ost|original sound ?track|original score|score|music)\b', re.I)
# "music" and "score" are also names a game gives its own data, so at the top
# of a game's folder only the unmistakable ones count.
_PLAIN = re.compile(r'\b(soundtracks?|ost|original score)\b', re.I)
_EXTRAS = re.compile(r'^(extras?|extra ?content|bonus( ?content)?|goodies)$', re.I)
_NUMBER = re.compile(r'^(?:(?:disc|cd) ?\d+ ?[-.] ?)?(?:\d{1,2}-)?\d{1,3}[\s._)-]+(?=\S)', re.I)
MAX_TRACKS = 500
MAX_DEPTH = 3
MAX_PLAYLISTS = 100
MAX_PLAYLIST_TRACKS = 2000
MIX_TRACKS = 100
MIXES = ('all', 'favorites', 'recent')


class MusicError(ValueError):
    pass


def _words(name: str) -> str:
    return re.sub(r'[\s._-]+', ' ', name).strip()


def _folders(path: str) -> list[os.DirEntry]:
    try:
        with os.scandir(path) as entries:
            return sorted((entry for entry in entries if entry.is_dir(follow_symlinks=False)),
                          key=lambda entry: entry.name.lower())
    except OSError:
        return []


def _music_folders(root: str) -> list[str]:
    found = []
    for entry in _folders(root):
        name = _words(entry.name)
        if _PLAIN.search(name):
            found.append(entry.path)
        elif _EXTRAS.match(name):
            found += [inner.path for inner in _folders(entry.path) if _MUSIC.search(_words(inner.name))]
    return found


def _natural(name: str) -> list:
    return [(0, int(part), '') if part.isdigit() else (1, 0, part) for part in re.split(r'(\d+)', name.lower())]


def _audio(folder: str) -> list[str]:
    files = []
    base_depth = folder.rstrip(os.sep).count(os.sep)
    for here, folders, names in os.walk(folder, followlinks=False):
        folders.sort(key=_natural)
        if here.count(os.sep) - base_depth >= MAX_DEPTH:
            folders.clear()
        for name in sorted(names, key=_natural):
            path = os.path.join(here, name)
            ending = os.path.splitext(name)[1].lower()
            if (ending in MEDIA_TYPES or chip_music.playable(ending)) and not os.path.islink(path):
                files.append(path)
                if len(files) >= MAX_TRACKS:
                    return files
    return files


def track_title(name: str) -> str:
    stem = os.path.splitext(name)[0].replace('_', ' ')
    return (_NUMBER.sub('', stem).strip() or stem.strip() or name)[:255]


def _titles(path: str) -> list[tuple[str, str]]:
    """(what to add to the path, title) for each track in a file. A chip file can hold many."""
    plain = track_title(os.path.basename(path))
    if os.path.splitext(path)[1].lower() in MEDIA_TYPES:
        return [('', plain)]
    inside = chip_music.tracks(path)
    if len(inside) == 1:
        return [('', inside[0] or plain)]
    return [(f'#{number}', title or f'{plain} {number}') for number, title in enumerate(inside, 1)]


def find_tracks(root: str) -> list[tuple[str, str]]:
    """(path below the game's folder, title) for each track, in playing order.

    A soundtrack kept as both FLAC and MP3 is one soundtrack: of files with the
    same title in the same music folder, the first stays.
    """
    tracks, seen = [], set()
    for folder in _music_folders(root):
        for path in _audio(folder):
            relative = os.path.relpath(path, root).replace(os.sep, '/')
            for number, title in _titles(path):
                key = (folder, number, title.lower())
                if key in seen or len(relative + number) > 1024:
                    continue
                seen.add(key)
                tracks.append((relative + number, title))
    return tracks[:MAX_TRACKS]


def index_game(game: Game) -> int:
    """Bring a game's tracks in line with its folder. A missing folder changes nothing."""
    root = game.full_disk_path
    if not root or not os.path.isdir(root):
        return 0
    found = dict(find_tracks(root))
    held = {row.path: row for row in db.session.execute(
        select(GameTrack).where(GameTrack.game_uuid == game.uuid)).scalars()}
    if list(found) == [path for path, _ in sorted(held.items(), key=lambda item: item[1].position)]:
        return len(found)
    gone = [row.id for path, row in held.items() if path not in found]
    if gone:
        db.session.execute(delete(GameTrack).where(GameTrack.id.in_(gone)))
    for position, (path, title) in enumerate(found.items()):
        row = held.get(path)
        if row is None:
            db.session.add(GameTrack(game_uuid=game.uuid, path=path, title=title, position=position))
        else:
            row.title, row.position = title, position
    return len(found)


def index_some(after: int, limit: int = 200) -> dict:
    """One step through the whole library, by game id. ``next`` is None at the end."""
    games = list(db.session.execute(
        select(Game).where(Game.id > after).order_by(Game.id).limit(limit)).scalars())
    found = 0
    for game in games:
        if index_game(game):
            found += 1
    db.session.commit()
    return {'next': games[-1].id if len(games) == limit else None, 'found': found, 'looked': len(games)}


def track_file(track: GameTrack, game: Game) -> tuple[Path, str]:
    """The file and its media type, if it is still a plain file inside the game's folder."""
    root = Path(os.path.realpath(game.full_disk_path or ''))
    path = Path(os.path.realpath(root / _inside(track.path)[0]))
    ending = path.suffix.lower()
    media = MEDIA_TYPES.get(ending) or ('audio/wav' if chip_music.playable(ending) else None)
    if not game.full_disk_path or root not in path.parents or not path.is_file() or not media:
        raise LookupError('Track not found')
    return path, media


def _inside(name: str) -> tuple[str, int]:
    """A chip file and the number of the track in it."""
    chip = re.fullmatch(r'(.+\.\w+)#(\d+)', name)
    if chip and chip_music.playable(os.path.splitext(chip[1])[1].lower()):
        return chip[1], int(chip[2])
    return name, 1


def heard(track: GameTrack, path: Path) -> Path:
    """What a browser can play: the file itself, or a recording made from a chip file."""
    if path.suffix.lower() in MEDIA_TYPES:
        return path
    return Path(chip_music.recording(str(path), _inside(track.path)[1]))


def _visible(user, query):
    from oneirodex.utils.library_acl import apply_game_access_filters

    return apply_game_access_filters(query.join(Game, Game.uuid == GameTrack.game_uuid), user)


def _rows(pairs) -> list[dict]:
    from oneirodex.utils.cover_url import game_cover_urls

    pairs = list(pairs)
    games = {game.uuid: game for _track, game in pairs}
    covers = game_cover_urls(games.values())
    return [{'id': track.id, 'title': track.title,
             'game': {'uuid': game.uuid, 'name': game.name, 'cover_url': covers[game.uuid]}}
            for track, game in pairs]


def game_tracks(game: Game) -> list[dict]:
    tracks = db.session.execute(
        select(GameTrack).where(GameTrack.game_uuid == game.uuid).order_by(GameTrack.position)).scalars()
    return _rows((track, game) for track in tracks)


def albums(user) -> list[dict]:
    from oneirodex.utils.cover_url import game_cover_urls

    counts = dict(db.session.execute(
        _visible(user, select(GameTrack.game_uuid, func.count(GameTrack.id)).select_from(GameTrack))
        .group_by(GameTrack.game_uuid)).all())
    if not counts:
        return []
    games = db.session.execute(select(Game).where(Game.uuid.in_(counts)).order_by(func.lower(Game.name))
                               ).scalars().all()
    covers = game_cover_urls(games)
    return [{'uuid': game.uuid, 'name': game.name, 'cover_url': covers[game.uuid],
             'tracks': counts[game.uuid]} for game in games]


def mix(user, kind: str, *, rng: random.Random | None = None) -> list[dict]:
    if kind not in MIXES:
        raise MusicError('Unknown mix')
    query = _visible(user, select(GameTrack.id).select_from(GameTrack))
    if kind == 'favorites':
        query = query.where(Game.uuid.in_(
            select(user_favorites.c.game_uuid).where(user_favorites.c.user_id == user.id)))
    elif kind == 'recent':
        query = query.where(Game.uuid.in_(
            select(UserGameProgress.game_uuid)
            .where(UserGameProgress.user_id == user.id, UserGameProgress.last_played_at.is_not(None))
            .order_by(UserGameProgress.last_played_at.desc()).limit(25)))
    ids = list(db.session.execute(query).scalars())
    chosen = (rng or random).sample(ids, min(MIX_TRACKS, len(ids)))
    return tracks_by_id(user, chosen)


def tracks_by_id(user, ids: list[int]) -> list[dict]:
    """Those of ``ids`` the member may hear, in that order. Tracks that went are left out."""
    if not ids:
        return []
    found = {track.id: (track, game) for track, game in db.session.execute(
        _visible(user, select(GameTrack, Game).select_from(GameTrack)).where(GameTrack.id.in_(ids)))}
    return _rows(found[number] for number in ids if number in found)


# -- playlists ----------------------------------------------------------------

def _name(value) -> str:
    name = ' '.join(str(value or '').split())[:80]
    if not name:
        raise MusicError('Give the playlist a name')
    return name


def _ids(value) -> list[int]:
    if not isinstance(value, list) or not all(type(item) is int for item in value):
        raise MusicError('Send track ids as a list of numbers')
    if len(value) > MAX_PLAYLIST_TRACKS:
        raise MusicError(f'A playlist can hold at most {MAX_PLAYLIST_TRACKS} tracks')
    return value


def playlists(user) -> list[dict]:
    rows = db.session.execute(
        select(MusicPlaylist).where(MusicPlaylist.user_id == user.id)
        .order_by(func.lower(MusicPlaylist.name), MusicPlaylist.id)).scalars()
    return [{'id': row.id, 'name': row.name, 'tracks': len(row.track_ids or [])} for row in rows]


def playlist(user, playlist_id) -> MusicPlaylist:
    try:
        row = db.session.get(MusicPlaylist, int(playlist_id))
    except (TypeError, ValueError):
        row = None
    if row is None or row.user_id != user.id:
        raise LookupError('Playlist not found')
    return row


def playlist_payload(user, row: MusicPlaylist) -> dict:
    return {'id': row.id, 'name': row.name, 'tracks': tracks_by_id(user, row.track_ids or [])}


def make_playlist(user, name, track_ids) -> MusicPlaylist:
    if len(playlists(user)) >= MAX_PLAYLISTS:
        raise MusicError(f'You can keep at most {MAX_PLAYLISTS} playlists')
    row = MusicPlaylist(user_id=user.id, name=_name(name), track_ids=_ids(track_ids or []))
    db.session.add(row)
    db.session.commit()
    return row


def change_playlist(row: MusicPlaylist, body: dict) -> None:
    """``name`` renames, ``tracks`` replaces the list, ``add`` puts tracks at the end."""
    if 'name' in body:
        row.name = _name(body['name'])
    tracks = _ids(body['tracks']) if 'tracks' in body else list(row.track_ids or [])
    if 'add' in body:
        tracks = _ids(tracks + [number for number in _ids(body['add']) if number not in set(tracks)])
    row.track_ids = tracks
    db.session.commit()
