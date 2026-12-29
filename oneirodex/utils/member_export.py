"""Download my data: everything a member has recorded, as JSON or CSV.

JSON holds every record (statuses, ratings, favorites, playtime, play
sessions with notes, collections, store-owned titles, game requests, copies
on the shelf). CSV is one row per game, for a spreadsheet. Store sign-ins,
tokens and passwords are never included.
"""
from __future__ import annotations

import csv
import io
from datetime import datetime, timezone

from sqlalchemy import select

from oneirodex.models import (
    Game,
    GameCollection,
    GameCollectionItem,
    GameRequest,
    Library,
    PlaySession,
    UserGameCopy,
    UserGameProgress,
    UserGameRating,
    UserOwnedTitle,
    user_favorites,
    user_game_status,
)
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.csv_safety import neutralize_spreadsheet_formulas

FORMAT_VERSION = 1
CSV_FIELDS = (
    'game', 'system', 'status', 'status_set_by', 'my_rating_out_of_5', 'favorite',
    'hours_played', 'sessions', 'last_played', 'store_owned_on', 'game_id',
)


def _iso(value) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime) and value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()


def build(user) -> dict:
    uid = user.id
    statuses = db.session.execute(
        select(user_game_status.c.game_uuid, user_game_status.c.status,
               user_game_status.c.source, user_game_status.c.updated_at)
        .where(user_game_status.c.user_id == uid)
    ).all()
    favorites = db.session.execute(
        select(user_favorites.c.game_uuid, user_favorites.c.created_at)
        .where(user_favorites.c.user_id == uid)
    ).all()
    ratings = db.session.execute(
        select(UserGameRating).where(UserGameRating.user_id == uid)
    ).scalars().all()
    progress = db.session.execute(
        select(UserGameProgress).where(UserGameProgress.user_id == uid)
    ).scalars().all()
    sessions = db.session.execute(
        select(PlaySession).where(PlaySession.user_id == uid).order_by(PlaySession.started_at)
    ).scalars().all()
    owned = db.session.execute(
        select(UserOwnedTitle).where(UserOwnedTitle.user_id == uid)
        .order_by(UserOwnedTitle.store, UserOwnedTitle.name)
    ).scalars().all()
    collections = db.session.execute(
        select(GameCollection).where(GameCollection.owner_user_id == uid)
        .order_by(GameCollection.name)
    ).scalars().all()
    items = db.session.execute(
        select(GameCollectionItem).where(
            GameCollectionItem.collection_id.in_([c.id for c in collections] or [0]))
        .order_by(GameCollectionItem.position)
    ).scalars().all()
    requests = db.session.execute(
        select(GameRequest).where(GameRequest.user_id == uid).order_by(GameRequest.created_at)
    ).scalars().all()
    copies = db.session.execute(
        select(UserGameCopy).where(UserGameCopy.user_id == uid)
    ).scalars().all()

    uuids = ({row[0] for row in statuses} | {row[0] for row in favorites}
             | {row.game_uuid for row in ratings} | {row.game_uuid for row in progress}
             | {row.game_uuid for row in sessions} | {row.game_uuid for row in items}
             | {row.matched_game_uuid for row in owned if row.matched_game_uuid}
             | {row.game_uuid for row in copies if row.game_uuid})
    names: dict[str, tuple[str, str]] = {}
    if uuids:
        for uuid, name, platform in db.session.execute(
            select(Game.uuid, Game.name, Library.platform)
            .join(Library, Library.uuid == Game.library_uuid)
            .where(Game.uuid.in_(uuids))
        ).all():
            names[uuid] = (name or '', platform.value if platform is not None else '')

    def game(uuid):
        name, system = names.get(uuid, ('', ''))
        return {'game_id': uuid, 'game': name, 'system': system}

    by_collection: dict[int, list] = {}
    for item in items:
        by_collection.setdefault(item.collection_id, []).append(game(item.game_uuid))

    return {
        'format': 'oneirodex-member-export',
        'version': FORMAT_VERSION,
        'exported_at': _iso(datetime.now(timezone.utc)),
        'member': {
            'name': user.name,
            'email': getattr(user, 'email', None),
            'role': getattr(user, 'role', None),
            'created': _iso(getattr(user, 'created', None) or getattr(user, 'created_at', None)),
        },
        'play_status': [
            {**game(uuid), 'status': status, 'set_by': 'auto' if source == 'auto' else 'you',
             'updated_at': _iso(updated)}
            for uuid, status, source, updated in statuses
        ],
        'ratings': [{**game(row.game_uuid), 'rating_out_of_10': row.rating,
                     'updated_at': _iso(row.updated_at)} for row in ratings],
        'favorites': [{**game(uuid), 'added_at': _iso(added)} for uuid, added in favorites],
        'playtime': [{**game(row.game_uuid), 'total_seconds': int(row.total_seconds or 0),
                      'sessions': int(row.session_count or 0),
                      'last_played_at': _iso(row.last_played_at)} for row in progress],
        'play_sessions': [{**game(row.game_uuid), 'started_at': _iso(row.started_at),
                           'ended_at': _iso(row.ended_at), 'seconds': int(row.duration_seconds or 0),
                           'client': row.client, 'note': row.note} for row in sessions],
        'collections': [{'name': row.name, 'description': row.description, 'public': bool(row.is_public),
                         'games': by_collection.get(row.id, [])} for row in collections],
        'store_titles': [{
            'store': row.store, 'title': row.name, 'store_app_id': row.external_app_id,
            'library_game_id': row.matched_game_uuid,
            'playtime_minutes': getattr(row, 'playtime_minutes', None),
            'last_played_at': _iso(getattr(row, 'last_played_at', None)),
            'achievements_unlocked': getattr(row, 'achievements_unlocked', None),
            'achievements_total': getattr(row, 'achievements_total', None),
        } for row in owned],
        'game_requests': [{'title': row.title, 'notes': row.notes, 'status': row.status,
                           'created_at': _iso(row.created_at), 'resolved_at': _iso(row.resolved_at),
                           'library_game_id': row.linked_game_uuid} for row in requests],
        'copies': [{**row.to_dict(), **(game(row.game_uuid) if row.game_uuid else {'game': row.title})}
                   for row in copies],
    }


def to_csv(export: dict) -> str:
    rows: dict[str, dict] = {}

    def row_for(entry):
        return rows.setdefault(entry['game_id'], {
            'game': entry['game'], 'system': entry['system'], 'game_id': entry['game_id'],
            'favorite': 'no', 'store_owned_on': '',
        })

    for entry in export['play_status']:
        row = row_for(entry)
        row['status'] = entry['status']
        row['status_set_by'] = entry['set_by']
    for entry in export['ratings']:
        row_for(entry)['my_rating_out_of_5'] = entry['rating_out_of_10'] / 2
    for entry in export['favorites']:
        row_for(entry)['favorite'] = 'yes'
    for entry in export['playtime']:
        row = row_for(entry)
        row['hours_played'] = round(entry['total_seconds'] / 3600, 1)
        row['sessions'] = entry['sessions']
        row['last_played'] = (entry['last_played_at'] or '')[:10]
    for entry in export['store_titles']:
        if entry['library_game_id'] and entry['library_game_id'] in rows:
            row = rows[entry['library_game_id']]
            stores = [s for s in row['store_owned_on'].split(';') if s]
            if entry['store'] not in stores:
                stores.append(entry['store'])
            row['store_owned_on'] = ';'.join(stores)

    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=CSV_FIELDS, extrasaction='ignore')
    writer.writeheader()
    for row in sorted(rows.values(), key=lambda item: (item['game'] or '').lower()):
        writer.writerow(neutralize_spreadsheet_formulas(row))
    return out.getvalue()
