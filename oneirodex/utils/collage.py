"""One picture of a member's games, each cover as big as its share of the time played."""
from __future__ import annotations

import io
import math
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select

from oneirodex.models import Game, PlaySession, UserGameProgress
from oneirodex.runtime_native.db_session import native_db as db

SIDE = 1200
MOST = 40
PERIODS = {'week': 7, 'month': 30, 'year': 365, 'all': None}
#: The smallest share a game gets, so that its cover can still be made out.
LEAST = 0.008


def played(user, period: str) -> list[tuple[Game, float]]:
    from oneirodex.utils.library_acl import apply_game_access_filters
    from oneirodex.utils.private_games import not_private

    if PERIODS[period] is None:
        query = select(Game, UserGameProgress.total_seconds).join(
            UserGameProgress, UserGameProgress.game_uuid == Game.uuid).where(
            UserGameProgress.user_id == user.id, UserGameProgress.total_seconds > 0,
            not_private(UserGameProgress.user_id, UserGameProgress.game_uuid)
        ).order_by(UserGameProgress.total_seconds.desc())
    else:
        since = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=PERIODS[period])
        sums = select(PlaySession.game_uuid, func.sum(PlaySession.duration_seconds).label('seconds')).where(
            PlaySession.user_id == user.id, PlaySession.started_at >= since,
            not_private(PlaySession.user_id, PlaySession.game_uuid)).group_by(PlaySession.game_uuid).subquery()
        query = select(Game, sums.c.seconds).join(sums, sums.c.game_uuid == Game.uuid).where(
            sums.c.seconds > 0).order_by(sums.c.seconds.desc())
    return [(game, float(seconds)) for game, seconds in
            db.session.execute(apply_game_access_filters(query, user).limit(MOST))]


def tiles(shares: list[float], width: float, height: float) -> list[tuple[float, float, float, float]]:
    """A box (left, top, wide, high) for each share, big ones first, each as near to a cover's shape as it gets."""
    boxes, left, top = [], 0.0, 0.0
    rest = [share * width * height / sum(shares) for share in shares]
    while rest:
        across = width >= height  # a column on the left of a wide space, a row on top of a tall one
        side = height if across else width

        def worst(count):
            deep = sum(rest[:count]) / side
            shapes = [(deep / (area / deep), area) for area in rest[:count]]
            wanted = 0.75
            return max(max((shape if across else 1 / shape) / wanted, wanted / (shape if across else 1 / shape))
                       for shape, _area in shapes)

        count = 1
        while count < len(rest) and worst(count + 1) <= worst(count):
            count += 1
        deep, at = sum(rest[:count]) / side, 0.0
        for area in rest[:count]:
            long = area / deep
            boxes.append((left, top + at, deep, long) if across else (left + at, top, long, deep))
            at += long
        rest = rest[count:]
        if across:
            left, width = left + deep, width - deep
        else:
            top, height = top + deep, height - deep
    return boxes


def picture(user, app, period: str) -> bytes | None:
    from PIL import Image, ImageDraw, ImageOps

    from oneirodex.utils.cover_art_paint import _load_font
    from oneirodex.utils.cover_url import game_cover_urls
    from oneirodex.utils.screens import _cover, _lines

    rows = played(user, period)
    if not rows:
        return None
    whole = sum(seconds for _game, seconds in rows)
    covers = game_cover_urls([game for game, _seconds in rows])
    sheet = Image.new('RGB', (SIDE, SIDE), (8, 11, 16))
    draw = ImageDraw.Draw(sheet)
    for (game, seconds), box in zip(rows, tiles([max(seconds / whole, LEAST) for _game, seconds in rows], SIDE, SIDE),
                                    strict=True):
        left, top = math.floor(box[0]), math.floor(box[1])
        wide, high = max(1, math.floor(box[0] + box[2]) - left), max(1, math.floor(box[1] + box[3]) - top)
        cover = _cover(covers.get(game.uuid), app)
        if cover is not None:
            sheet.paste(ImageOps.fit(cover, (wide, high)), (left, top))
        else:
            size = max(10, min(wide // 6, high // 5))
            draw.rectangle((left, top, left + wide - 1, top + high - 1), fill=(24, 32, 46), outline=(8, 11, 16))
            for place, line in enumerate(_lines(draw, game.name, _load_font(size), wide - 12, 3)):
                draw.text((left + 6, top + 6 + int(place * size * 1.2)), line, font=_load_font(size), fill=(220, 228, 240))
        if wide >= 90 and high >= 60:
            label = f'{seconds / 3600:.0f} h' if seconds >= 3600 else f'{max(1, round(seconds / 60))} min'
            font = _load_font(max(14, min(wide, high) // 11))
            long, tall = draw.textlength(label, font=font), font.size
            draw.rectangle((left, top + high - tall - 10, left + long + 12, top + high - 1), fill=(8, 11, 16))
            draw.text((left + 6, top + high - tall - 7), label, font=font, fill=(240, 244, 250))
    out = io.BytesIO()
    sheet.save(out, 'JPEG', quality=88)
    return out.getvalue()
