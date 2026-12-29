"""Private RSS and JSON feeds of a member's lists (INSP-26).

Auth story: a feed is a capability URL. The member creates it, sees the URL
once, and can revoke it. Only the token's SHA-256 is stored, so a database
read does not reveal working URLs. A feed lists game names and release years
only -- no covers, paths, ratings, notes or copies -- and only games its owner
can currently see, so a child's feed never shows a hidden library.
"""
from __future__ import annotations

import hashlib
import json
import secrets
import threading
import time
from datetime import date, datetime, timedelta, timezone
from email.utils import format_datetime
from xml.sax.saxutils import escape

from sqlalchemy import func, select

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.models import (
    Game,
    GameCollection,
    GameCollectionItem,
    GameRequest,
    ListFeed,
    User,
    user_favorites,
)

KINDS = ('collection', 'favorites', 'wishlist', 'releases', 'nights')
#: Pages of what the member plays now, for a stream, a cabinet or a small display (utils/screens.py).
SCREEN_KINDS = ('overlay', 'marquee', 'panel')
#: Kinds with dates in them, which a calendar app can follow.
CALENDAR_KINDS = ('releases', 'nights')
#: How far the release feed looks, the same reach as a long look at the Calendar page.
RELEASE_DAYS_AHEAD = 180
RELEASE_DAYS_BEHIND = 14
RELEASE_LIMIT = 100
MAX_FEEDS_PER_MEMBER = 20
MAX_ITEMS = 200


class FeedError(ValueError):
    pass


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode('utf-8')).hexdigest()


def _collection_for(user, collection_uuid):
    row = db.session.execute(select(GameCollection).filter_by(uuid=collection_uuid)).scalars().first()
    if row is None:
        return None
    if row.owner_user_id != user.id and not row.is_public:
        return None
    return row


def create_feed(user, kind: str, collection_uuid: str | None = None, *, kinds=KINDS) -> tuple[dict, str]:
    if kind not in kinds:
        raise FeedError(f'Kind must be one of: {", ".join(kinds)}')
    count = db.session.execute(select(func.count(ListFeed.id)).where(ListFeed.user_id == user.id)).scalar()
    if count >= MAX_FEEDS_PER_MEMBER:
        raise FeedError('Take back an address you no longer use before making another')
    if kind == 'collection':
        if not collection_uuid or _collection_for(user, collection_uuid) is None:
            raise FeedError('Choose one of your collections')
    else:
        collection_uuid = None
    token = secrets.token_urlsafe(32)
    row = ListFeed(user_id=user.id, kind=kind, collection_uuid=collection_uuid,
                   token_hash=_hash(token), token_hint=token[:6])
    db.session.add(row)
    db.session.commit()
    return row.to_dict(), token


def list_feeds(user, kinds=KINDS) -> list[dict]:
    rows = db.session.execute(
        select(ListFeed).where(ListFeed.user_id == user.id, ListFeed.kind.in_(kinds)).order_by(ListFeed.id)
    ).scalars().all()
    return [row.to_dict() for row in rows]


def revoke_feed(user, feed_id: int) -> None:
    row = db.session.get(ListFeed, feed_id)
    if row is None or row.user_id != user.id:
        raise LookupError('Feed not found')
    db.session.delete(row)
    db.session.commit()


def _visible(owner, games):
    from oneirodex.utils.library_acl import user_can_access_game

    return [game for game in games if user_can_access_game(owner, game)]


def feed_items(feed: ListFeed, owner) -> tuple[str, list[dict]]:
    """(title, items) for a feed, newest first, as its owner sees them."""
    if feed.kind == 'collection':
        collection = _collection_for(owner, feed.collection_uuid)
        if collection is None:
            return 'Collection', []
        rows = db.session.execute(
            select(Game, GameCollectionItem.position).join(
                GameCollectionItem, GameCollectionItem.game_uuid == Game.uuid)
            .where(GameCollectionItem.collection_id == collection.id)
            .order_by(GameCollectionItem.position).limit(MAX_ITEMS)
        ).all()
        games = _visible(owner, [game for game, _position in rows])
        return collection.name, [_game_item(game, None) for game in games]
    if feed.kind == 'favorites':
        rows = db.session.execute(
            select(Game, user_favorites.c.created_at).join(
                user_favorites, user_favorites.c.game_uuid == Game.uuid)
            .where(user_favorites.c.user_id == owner.id)
            .order_by(user_favorites.c.created_at.desc()).limit(MAX_ITEMS)
        ).all()
        visible = {game.uuid for game in _visible(owner, [game for game, _when in rows])}
        return f"{owner.name}'s favorites", [
            _game_item(game, added) for game, added in rows if game.uuid in visible]
    if feed.kind == 'releases':
        return 'Game releases', _release_items()
    if feed.kind == 'nights':
        from oneirodex.utils.game_nights import calendar_items

        return 'Game nights', calendar_items(owner)
    requests = db.session.execute(
        select(GameRequest).where(GameRequest.user_id == owner.id, GameRequest.status == 'pending')
        .order_by(GameRequest.created_at.desc()).limit(MAX_ITEMS)
    ).scalars().all()
    return f"{owner.name}'s wishlist", [
        {'id': f'request-{row.id}', 'title': row.title, 'year': None,
         'added_at': _iso(row.created_at)} for row in requests]


class FeedUnavailable(RuntimeError):
    """The release source did not answer, so the feed must not claim to be empty."""


_release_lock = threading.Lock()
_release_cache: tuple[float, list[dict]] | None = None
RELEASE_CACHE_SECONDS = 3600


def _release_items() -> list[dict]:
    """Upcoming and recent releases, asked of IGDB at most once an hour.

    Calendar apps drop every event when a subscription comes back empty, so a
    failed lookup keeps the last good list, or says it is unavailable.
    """
    global _release_cache
    from oneirodex.utils.release_calendar import fetch_release_calendar

    with _release_lock:
        if _release_cache and time.monotonic() - _release_cache[0] < RELEASE_CACHE_SECONDS:
            return _release_cache[1]
        status: dict = {}
        rows = fetch_release_calendar(days_ahead=RELEASE_DAYS_AHEAD, days_behind=RELEASE_DAYS_BEHIND,
                                      limit=RELEASE_LIMIT, status=status)
        if status.get('reason'):
            if _release_cache:
                return _release_cache[1]
            raise FeedUnavailable('Release dates are not available right now')
        items = [
            {'id': f"release-{row['igdb_id']}", 'title': row['name'], 'year': None, 'added_at': None,
             'date': row['first_release_date']}
            for row in rows if row.get('name') and row.get('first_release_date')
        ]
        _release_cache = (time.monotonic(), items)
        return items


def _iso(value):
    if value is None:
        return None
    stamp = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    return stamp.isoformat()


def _game_item(game, added_at):
    year = game.first_release_date.year if getattr(game, 'first_release_date', None) else None
    return {'id': game.uuid, 'title': game.name, 'year': year, 'added_at': _iso(added_at)}


def resolve_token(token: str, kinds=KINDS):
    """(feed, owner) for a live token of one of these kinds, else (None, None)."""
    if not token or len(token) > 128:
        return None, None
    feed = db.session.execute(select(ListFeed).filter_by(token_hash=_hash(token))).scalars().first()
    if feed is None or feed.kind not in kinds:
        return None, None
    owner = db.session.get(User, feed.user_id)
    if owner is None or not getattr(owner, 'state', True):
        return None, None
    now = datetime.now(timezone.utc)
    # A screen asks every few seconds.
    if feed.last_read_at is None or now - feed.last_read_at > timedelta(minutes=1):
        feed.last_read_at = now
        db.session.commit()
    return feed, owner


def _describe(item: dict) -> str:
    if item.get('starts_at'):
        return f"{item['title']}, {item['starts_at'].astimezone(timezone.utc):%Y-%m-%d %H:%M} UTC"
    return f"{item['title']}, out {item['date']}" if item.get('date') else item['title']


def _ics_text(value: str) -> str:
    value = value.replace('\\', '\\\\').replace(';', '\\;').replace(',', '\\,')
    return ' '.join(value.split())


def _ics_fold(line: str) -> str:
    """RFC 5545 lines hold at most 75 bytes; a longer one continues after a space."""
    out, current, size = [], '', 0
    for char in line:
        width = len(char.encode('utf-8'))
        if size + width > 74:
            out.append(current)
            current, size = '', 0
        current += char
        size += width
    out.append(current)
    return '\r\n '.join(out)


def _timed_event(item: dict, stamp: str) -> list[str]:
    lines = [
        'BEGIN:VEVENT', f"UID:{item['id']}@oneirodex", f'DTSTAMP:{stamp}', f"SEQUENCE:{item['revision']}",
        f"DTSTART:{item['starts_at'].astimezone(timezone.utc):%Y%m%dT%H%M%SZ}",
        f"DTEND:{item['ends_at'].astimezone(timezone.utc):%Y%m%dT%H%M%SZ}",
        f"SUMMARY:{_ics_text(item['title'])}", f"STATUS:{'CANCELLED' if item['cancelled'] else 'CONFIRMED'}",
    ]
    if item['location']:
        lines.append(f"LOCATION:{_ics_text(item['location'])}")
    if item['about']:
        lines.append('DESCRIPTION:' + '\\n'.join(_ics_text(line) for line in item['about'].splitlines()))
    return [*lines, 'END:VEVENT']


def render_ics(title: str, items: list[dict], *, now: datetime | None = None) -> str:
    """An iCalendar subscription: an event with a time, or one all-day event per dated item."""
    stamp = (now or datetime.now(timezone.utc)).strftime('%Y%m%dT%H%M%SZ')
    lines = [
        'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Oneirodex//Calendar//EN',
        'CALSCALE:GREGORIAN', f'X-WR-CALNAME:{_ics_text(title)}',
        'REFRESH-INTERVAL;VALUE=DURATION:PT12H', 'X-PUBLISHED-TTL:PT12H',
    ]
    for item in items:
        if item.get('starts_at'):
            lines += _timed_event(item, stamp)
            continue
        if not item.get('date'):
            continue
        day = date.fromisoformat(item['date'])
        lines += [
            'BEGIN:VEVENT', f"UID:{item['id']}@oneirodex", f'DTSTAMP:{stamp}',
            f'DTSTART;VALUE=DATE:{day:%Y%m%d}',
            f'DTEND;VALUE=DATE:{day + timedelta(days=1):%Y%m%d}',
            f"SUMMARY:{_ics_text(item['title'])}", 'TRANSP:TRANSPARENT', 'END:VEVENT',
        ]
    lines.append('END:VCALENDAR')
    return '\r\n'.join(_ics_fold(line) for line in lines) + '\r\n'


def render_json(title: str, items: list[dict], *, base_url: str) -> str:
    return json.dumps({
        'version': 'https://jsonfeed.org/version/1.1',
        'title': title,
        'home_page_url': base_url,
        'items': [
            {'id': item['id'], 'title': item['title'] + (f" ({item['year']})" if item['year'] else ''),
             'content_text': _describe(item), 'date_published': item['added_at']}
            for item in items
        ],
    }, ensure_ascii=False)


def render_rss(title: str, items: list[dict], *, base_url: str) -> str:
    parts = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0"><channel>',
        f'<title>{escape(title)}</title>',
        f'<link>{escape(base_url)}</link>',
        f'<description>{escape(title)} from Oneirodex</description>',
    ]
    for item in items:
        label = item['title'] + (f" ({item['year']})" if item['year'] else '')
        parts.append('<item>')
        parts.append(f'<title>{escape(label)}</title>')
        if item.get('date'):
            parts.append(f'<description>{escape(_describe(item))}</description>')
        parts.append(f'<guid isPermaLink="false">{escape(item["id"])}</guid>')
        if item['added_at']:
            when = datetime.fromisoformat(item['added_at'])
            parts.append(f'<pubDate>{format_datetime(when)}</pubDate>')
        parts.append('</item>')
    parts.append('</channel></rss>')
    return ''.join(parts)
