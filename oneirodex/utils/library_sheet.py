"""The library as one member sees it, as a table for a spreadsheet."""
from __future__ import annotations

import csv
import io

from sqlalchemy import select

from oneirodex.models import UserGameProgress, UserGameRating, user_game_status
from oneirodex.runtime_native.db_session import native_db as db

_STATUS = {'unplayed': 'Unplayed', 'unfinished': 'Playing', 'beaten': 'Beaten', 'completed': 'Completed', 'null': "Won't play"}
COLUMNS = ('Name', 'System', 'Developer', 'Publisher', 'Genres', 'Released', 'Rating', 'Size (MB)', 'Added', 'Status',
           'Hours played', 'Last played', 'My rating', 'Favorite')


def _day(value) -> str:
    return value.date().isoformat() if value else ''


def build(user, games) -> str:
    from oneirodex.utils.csv_safety import neutralize_spreadsheet_formulas

    played = {row.game_uuid: row for row in db.session.execute(
        select(UserGameProgress).where(UserGameProgress.user_id == user.id)).scalars()}
    status = dict(db.session.execute(select(user_game_status.c.game_uuid, user_game_status.c.status)
                                     .where(user_game_status.c.user_id == user.id)).all())
    rated = dict(db.session.execute(select(UserGameRating.game_uuid, UserGameRating.rating)
                                    .where(UserGameRating.user_id == user.id)).all())
    favorites = {game.uuid for game in user.favorites}
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=COLUMNS)
    writer.writeheader()
    for game in games:
        mine = played.get(game.uuid)
        writer.writerow(neutralize_spreadsheet_formulas({
            'Name': game.name,
            'System': game.library.platform.value if game.library is not None and game.library.platform else '',
            'Developer': game.developer.name if game.developer else '',
            'Publisher': game.publisher.name if game.publisher else '',
            'Genres': ', '.join(genre.name for genre in game.genres),
            'Released': _day(game.first_release_date),
            'Rating': round(game.rating) if game.rating else '',
            'Size (MB)': round((game.size or 0) / 1_000_000, 1),
            'Added': _day(game.date_created),
            'Status': _STATUS.get(status.get(game.uuid), ''),
            'Hours played': round(mine.total_seconds / 3600, 1) if mine else '',
            'Last played': _day(mine.last_played_at) if mine else '',
            'My rating': rated.get(game.uuid, ''),
            'Favorite': 'Yes' if game.uuid in favorites else '',
        }))
    return out.getvalue()
