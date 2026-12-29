"""What a member plays now, for screens that cannot sign in.

A stream overlay, the sign above a cabinet and a small display each get an
address of their own, kept like a list feed: made once, stored as a hash, taken
back at any time. It says what runs right now and nothing about the past. A game
the member keeps private is never shown.
"""
from __future__ import annotations

import io
import os
from datetime import datetime, timezone

from sqlalchemy import select

from oneirodex.models import ChallengeRun, Game, UserGameProgress
from oneirodex.runtime_native.db_session import native_db as db

SMALLEST, LARGEST = 64, 1920


def state(owner) -> dict:
    from oneirodex.utils.private_games import is_private
    from oneirodex.utils.second_screen import playing_now

    idle = {'playing': False, 'game': None}
    now = playing_now(owner)
    if not now['playing'] or is_private(owner.id, now['game']['uuid']):
        return idle
    game = db.session.execute(select(Game).filter_by(uuid=now['game']['uuid'])).scalars().one()
    progress = db.session.execute(select(UserGameProgress).filter_by(
        user_id=owner.id, game_uuid=game.uuid)).scalars().first()
    run = db.session.execute(select(ChallengeRun).where(
        ChallengeRun.user_id == owner.id, ChallengeRun.game_uuid == game.uuid, ChallengeRun.state == 'running',
        ChallengeRun.shared.is_(True)).order_by(ChallengeRun.id.desc()).limit(1)).scalars().first()
    system = game.library.platform.value if game.library is not None and game.library.platform else None
    return {'playing': True, 'game': {
        'name': game.name, 'system': system, 'cover_url': now['game']['cover_url'],
        'year': game.first_release_date.year if game.first_release_date else None,
        'since': now['since'], 'total_seconds': int(progress.total_seconds or 0) if progress else 0,
        'run': {'title': run.title, 'deaths': run.deaths} if run else None,
    }}


def _cover(url: str | None, app):
    """The cover as a picture, when it is a file here. A small display is not worth a request to somebody else."""
    from PIL import Image

    from oneirodex.utils.cover_url import _local_cover_path

    marker = '/library/images/'
    if not url or marker not in url:
        return None
    name = url.split(marker, 1)[1].split('?')[0]
    path = os.path.realpath(_local_cover_path(name, app))
    if not path.startswith(os.path.realpath(_local_cover_path('', app)).rstrip(os.sep) + os.sep):
        return None
    try:
        with Image.open(path) as picture:
            picture.thumbnail((LARGEST, LARGEST))
            return picture.convert('RGB')
    except (OSError, ValueError, Image.DecompressionBombError):
        return None


def _lines(draw, text: str, font, width: int, most: int) -> list[str]:
    lines, line = [], ''
    for word in text.split():
        longer = f'{line} {word}'.strip()
        if line and draw.textlength(longer, font=font) > width:
            lines.append(line)
            line = word
        else:
            line = longer
    lines.append(line)
    if len(lines) > most:
        lines = [*lines[:most - 1], lines[most - 1] + '…']
    # One word wider than the picture is cut.
    out = []
    for line in lines:
        while len(line) > 1 and draw.textlength(line, font=font) > width:
            line = line[:-2] + '…'
        out.append(line)
    return out


def picture(owner, app, *, width: int, height: int, ink: bool = False, form: str = 'JPEG') -> bytes:
    """What is playing as one picture. ``ink`` draws black on white, in dots, for electronic paper."""
    from PIL import Image, ImageDraw

    from oneirodex.utils.cover_art_paint import _load_font

    back, front, quiet = ((255, 255, 255), (0, 0, 0), (0, 0, 0)) if ink else ((8, 11, 16), (240, 244, 250), (150, 162, 180))
    now = state(owner)
    sheet = Image.new('RGB', (width, height), back)
    draw = ImageDraw.Draw(sheet)
    edge = max(4, min(width, height) // 24)
    left, top, room = edge, edge, width - 2 * edge
    game = now['game']
    cover = _cover(game['cover_url'], app) if game else None
    if cover is not None:
        wide = width >= height
        cover.thumbnail((int(width * 0.42), height - 2 * edge) if wide else (width - 2 * edge, int(height * 0.62)))
        sheet.paste(cover, (edge if wide else (width - cover.width) // 2, edge))
        if wide:
            left += cover.width + edge
            room -= cover.width + edge
        else:
            top += cover.height + edge
    big, small = max(11, min(room // 7, height // 7)), max(9, min(room // 11, height // 12))
    rows = [(line, big, front) for line in _lines(draw, game['name'] if game else 'Nothing is playing', _load_font(big), room, 3)]
    if game:
        since = (datetime.now(timezone.utc) - datetime.fromisoformat(game['since'])).total_seconds() if game['since'] else 0
        minutes = max(0, int(since // 60))
        hours = game['total_seconds'] // 3600
        rows += [(line, small, quiet) for line in (
            game['system'], f'{minutes // 60}:{minutes % 60:02d} now' + (f', {hours} h in all' if hours else ''),
            f'{game["run"]["title"]}: {game["run"]["deaths"]} deaths' if game['run'] else None) if line]
    if cover is None or width >= height:
        top = max(edge, (height - sum(int(size * 1.3) for _text, size, _colour in rows)) // 2)
    for text, size, colour in rows:
        if top + size > height - edge // 2:
            break
        font = _load_font(size)
        draw.text((left, top), _lines(draw, text, font, room, 1)[0], font=font, fill=colour)
        top += int(size * 1.3)
    out = io.BytesIO()
    if ink:
        sheet = sheet.convert('L').convert('1')
    if form == 'PNG':
        sheet.save(out, 'PNG', optimize=True)
    else:
        sheet.convert('RGB').save(out, 'JPEG', quality=85)
    return out.getvalue()
