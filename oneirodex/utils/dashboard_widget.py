"""Small JSON for homelab dashboards (Homepage, Homarr, Dashy...).

One GET with an API token gives the numbers a dashboard tile shows: games,
libraries, who is playing, hours this week, open requests and whether a scan
is running. Counts follow what the token's member can see.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select

from oneirodex.models import Game, GameRequest, Library, PlaySession, User
from oneirodex.runtime_native.db_session import native_db as db


def build(user, *, now: datetime | None = None) -> dict:
    from oneirodex.runtime_info import app_version
    from oneirodex.utils.activity_feed import list_now_playing
    from oneirodex.utils.library_acl import apply_game_access_filters
    from oneirodex.utils.role_catalog import normalize_role
    from oneirodex.utils.scan_queue import count_queued_jobs, is_scan_busy

    now = now or datetime.now(timezone.utc)
    visible = apply_game_access_filters(select(Game.uuid, Game.library_uuid), user).subquery()
    games = db.session.execute(select(func.count()).select_from(visible)).scalar() or 0
    libraries = db.session.execute(
        select(func.count(func.distinct(visible.c.library_uuid)))
    ).scalar() or 0
    systems = db.session.execute(
        select(func.count(func.distinct(Library.platform)))
        .where(Library.uuid.in_(select(visible.c.library_uuid)))
    ).scalar() or 0

    week_start = (now - timedelta(days=7)).replace(tzinfo=None)
    my_week = db.session.execute(
        select(func.coalesce(func.sum(PlaySession.duration_seconds), 0))
        .where(PlaySession.user_id == user.id, PlaySession.started_at >= week_start)
    ).scalar() or 0
    is_admin = normalize_role(getattr(user, 'role', None)) == 'admin'
    request_filter = [GameRequest.status == 'pending']
    if not is_admin:
        request_filter.append(GameRequest.user_id == user.id)
    pending = db.session.execute(
        select(func.count()).select_from(GameRequest).where(*request_filter)
    ).scalar() or 0
    playing = list_now_playing(viewer=user)

    out = {
        'version': app_version,
        'games': int(games),
        'libraries': int(libraries),
        'systems': int(systems),
        'playing_now': len(playing),
        'playing_now_names': [f"{row['user']}: {row['game_name']}" for row in playing[:5]],
        'my_hours_this_week': round(int(my_week) / 3600, 1),
        'pending_requests': int(pending),
        'scan_running': bool(is_scan_busy()),
        'scans_queued': int(count_queued_jobs()),
    }
    if is_admin:
        household_week = db.session.execute(
            select(func.coalesce(func.sum(PlaySession.duration_seconds), 0))
            .where(PlaySession.started_at >= week_start)
        ).scalar() or 0
        out['members'] = int(db.session.execute(
            select(func.count()).select_from(User).where(User.state.is_(True))
        ).scalar() or 0)
        out['household_hours_this_week'] = round(int(household_week) / 3600, 1)
    return out


_METRICS = (
    # widget field, metric name, what it counts
    ('games', 'oneirodex_games', 'Games this token can see'),
    ('libraries', 'oneirodex_libraries', 'Libraries this token can see'),
    ('systems', 'oneirodex_systems', 'Systems with at least one library'),
    ('playing_now', 'oneirodex_playing_now', 'Members playing right now'),
    ('my_hours_this_week', 'oneirodex_member_hours_7d', 'Hours this member played in the last 7 days'),
    ('household_hours_this_week', 'oneirodex_household_hours_7d', 'Hours everyone played in the last 7 days'),
    ('pending_requests', 'oneirodex_pending_requests', 'Open game requests'),
    ('scan_running', 'oneirodex_scan_running', '1 while a library scan runs'),
    ('scans_queued', 'oneirodex_scans_queued', 'Library scans waiting'),
    ('members', 'oneirodex_members', 'Active members'),
)


def render_prometheus(numbers: dict) -> str:
    """The widget's numbers in the Prometheus text format. No member names."""
    version = str(numbers.get('version') or '').replace('\\', '').replace('"', '').replace('\n', '')
    lines = [
        '# HELP oneirodex_info The running version',
        '# TYPE oneirodex_info gauge',
        f'oneirodex_info{{version="{version}"}} 1',
    ]
    for field, name, text in _METRICS:
        if field in numbers:
            value = numbers[field]
            lines += [f'# HELP {name} {text}', f'# TYPE {name} gauge',
                      f'{name} {int(value) if isinstance(value, bool) else value}']
    return '\n'.join(lines) + '\n'
