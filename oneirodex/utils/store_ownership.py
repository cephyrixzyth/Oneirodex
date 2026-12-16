"""
Register-only store ownership sync.

Records which titles a user owns according to external store APIs or CSV import.
NEVER downloads games, DRM payloads, or store clients — ownership data is used
solely to annotate library browse/discover cards (owned / store_owned badges).

GOG/Epic matching: Game has no dedicated gog_id/epic_id columns today. When a
CSV row includes a title name, we match on normalized name (casefold + strip)
only when exactly one library game matches; ambiguous or nameless rows stay
unmatched until an admin links them manually.

The v11 cycle (H-D.4) split this by store as pure moves: shared plumbing in
``store_ownership_common``, one module each for GOG / Epic / Amazon. Steam,
the CSV imports and the summary stay here, and every name callers import still
resolves here.
"""

from __future__ import annotations

import csv
import io

from sqlalchemy import func, select

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.launcher_imports import MAX_TITLES
from oneirodex.utils.store_ownership_limits import MAX_OWNERSHIP_CSV_BYTES
from oneirodex.utils.store_credentials import has_store_credential
from oneirodex.models import StoreAccount, UserOwnedTitle
# H-D.4 split: these moved to sibling modules as pure moves. Public names are
# re-exported here because callers and tests import them from this module.
from oneirodex.utils.store_ownership_amazon import (  # noqa: F401
    amazon_live_ready,
    connect_amazon_account,
    disconnect_amazon_account,
    sync_amazon_owned_games,
    _flatten_amazon_credential,
)
from oneirodex.utils.store_ownership_psn import (  # noqa: F401
    connect_psn_account,
    disconnect_psn_account,
    get_psn_api_token,
    psn_live_ready,
    sync_psn_owned_games,
)
from oneirodex.utils.store_ownership_xbox import (  # noqa: F401
    connect_xbox_account,
    disconnect_xbox_account,
    get_xbox_api_token,
    sync_xbox_owned_games,
    xbox_live_ready,
)
from oneirodex.utils.store_ownership_common import (  # noqa: F401
    EXTERNAL_APP_ID_MAX,
    connect_store_account,
    disconnect_store_account,
    get_amazon_api_token,
    get_epic_api_token,
    get_gog_api_token,
    get_steam_web_api_key,
    is_ownership_sync_enabled,
    match_title_to_library_game,
    store_sync_mode,
    STORE_SYNC_MODE,
    unofficial_store_opt_in,
    UNOFFICIAL_OPT_IN_STORES,
    upsert_owned_title,
    VALID_STORES,
    _any_account_credential,
    _CSV_ID_HEADERS,
    _match_by_unique_normalized_name,
    _match_meta_quest_by_url,
    _NAME_MATCH_STORES,
    _normalize_title_name,
    _outbound,
    _parse_credential_json,
)
from oneirodex.utils.store_ownership_epic import (  # noqa: F401
    connect_epic_account,
    disconnect_epic_account,
    epic_live_ready,
    sync_epic_owned_games,
)
from oneirodex.utils.store_ownership_gog import (  # noqa: F401
    connect_gog_account,
    disconnect_gog_account,
    gog_live_ready,
    sync_gog_owned_games,
)
from oneirodex.utils.store_sync_errors import StoreSyncError, StoreSyncPermissionError
from oneirodex.utils.store_sync_jobs import mark_warning


def get_matched_owned_game_uuids(user_id: int) -> set[str]:
    rows = db.session.execute(
        select(UserOwnedTitle.matched_game_uuid).where(
            UserOwnedTitle.user_id == user_id,
            UserOwnedTitle.matched_game_uuid.isnot(None),
        )
    ).all()
    return {row[0] for row in rows}


def ownership_flags(game_uuid: str, owned_uuids: set[str]) -> dict:
    owned = game_uuid in owned_uuids
    return {
        'owned': owned,
        'store_owned': owned,
    }


def connect_steam_account(user_id: int, steam_id: str) -> StoreAccount:
    steam_id = steam_id.strip()
    if not steam_id.isdigit():
        raise ValueError('Steam ID must be numeric')
    return connect_store_account(user_id, 'steam', steam_id)


def disconnect_steam_account(user_id: int) -> None:
    disconnect_store_account(user_id, 'steam')


def sync_steam_owned_games(user_id: int) -> dict:
    """
    Fetch owned games via Steam Web API GetOwnedGames and upsert UserOwnedTitle rows.
    Register-only: records app IDs and names; does not download anything.
    """
    if not is_ownership_sync_enabled():
        raise StoreSyncPermissionError('Store ownership sync is disabled by administrator', 'sync_disabled')

    api_key = get_steam_web_api_key()
    if not api_key:
        raise StoreSyncError(
            'Steam Web API key not configured (set STEAM_WEB_API_KEY env or admin setting)',
            'server_key_missing',
        )

    account = db.session.execute(
        select(StoreAccount).filter_by(user_id=user_id, store='steam')
    ).scalars().first()
    if not account or not account.external_account_id:
        raise StoreSyncError('Steam account not connected', 'not_connected')

    url = 'https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/'
    params = {
        'key': api_key,
        'steamid': account.external_account_id,
        'include_appinfo': 1,
        'include_played_free_games': 1,
        'format': 'json',
    }
    resp = _outbound('GET', url, params=params)
    # The request URL carries the server key, and requests' HTTPError text
    # includes that URL, so no raw exception from here may reach a response.
    if resp.status_code in (401, 403):
        raise StoreSyncError('Steam refused the server key for this request', 'access_denied')
    resp.raise_for_status()
    data = resp.json()
    response = data.get('response') if isinstance(data, dict) else None
    response = response if isinstance(response, dict) else {}
    games = response.get('games') or []
    if 'games' not in response and 'game_count' not in response:
        # Steam answers a private (or friends-only) game list with an empty
        # object. That is not "owns nothing", so say so instead of implying it.
        mark_warning('library_not_visible')

    from oneirodex.utils.store_activity import record_playtime

    matched = 0
    credited = 0
    rows = []
    for game in games:
        app_id = game.get('appid')
        if app_id is None:
            continue
        row = upsert_owned_title(user_id, 'steam', str(app_id), game.get('name'))
        is_new = row.id is None
        # The same answer carries playtime; keep it rather than drop it.
        activity = record_playtime(
            row,
            total_minutes=game.get('playtime_forever'),
            recent_minutes=game.get('playtime_2weeks'),
            last_played_epoch=game.get('rtime_last_played'),
            is_new=is_new,
        )
        credited += activity['credited']
        rows.append(row)
        if row.matched_game_uuid:
            matched += 1
    db.session.commit()
    achievements = sync_steam_achievements(user_id, rows, api_key, account.external_account_id)
    return {'synced': len(games), 'matched': matched, 'store': 'steam',
            'credited_minutes': credited, **achievements}


# One request per game, so a sync looks at a bounded number of titles: ones
# played since the last count, then ones never counted, most played first.
STEAM_ACHIEVEMENT_CALLS_PER_SYNC = 150


def _achievement_candidates(rows: list) -> list:
    picked = []
    for row in rows:
        if not row.playtime_minutes:
            continue
        stale = row.achievements_synced_at is None
        recent = bool(row.playtime_recent_minutes)
        if stale or recent:
            picked.append((0 if recent else 1, -(row.playtime_minutes or 0), row))
    picked.sort(key=lambda item: (item[0], item[1]))
    return [item[2] for item in picked[:STEAM_ACHIEVEMENT_CALLS_PER_SYNC]]


def sync_steam_achievements(user_id: int, rows: list, api_key: str, steam_id: str) -> dict:
    """Unlocked / total achievements for played Steam titles.

    Uses ``ISteamUserStats/GetPlayerAchievements``. A game without
    achievements answers 400, which is expected and skipped. Any other failure
    stops the pass quietly: playtime has already been saved, and achievement
    counts are a bonus, never a reason to fail the sync.
    """
    from oneirodex.utils.store_activity import record_achievements

    url = 'https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v0001/'
    counted = 0
    completed: list[dict] = []
    for row in _achievement_candidates(rows):
        try:
            resp = _outbound('GET', url, params={
                'key': api_key, 'steamid': steam_id, 'appid': row.external_app_id,
            })
        except Exception:  # noqa: BLE001 - see docstring; never echo the keyed URL
            break
        if resp.status_code in (400, 404):
            continue
        if resp.status_code != 200:
            break
        try:
            stats = (resp.json() or {}).get('playerstats') or {}
        except ValueError:
            continue
        unlocked_list = stats.get('achievements')
        if not isinstance(unlocked_list, list) or not unlocked_list:
            continue
        unlocked = sum(1 for entry in unlocked_list
                       if isinstance(entry, dict) and entry.get('achieved') == 1)
        result = record_achievements(row, unlocked=unlocked, total=len(unlocked_list))
        counted += 1
        if result['completed_now']:
            completed.append({'store': 'steam', 'name': row.name,
                              'game_uuid': row.matched_game_uuid})
    if counted:
        db.session.commit()
    if completed:
        from oneirodex.utils.milestones import notify_completed

        notify_completed(user_id, completed)
    return {'achievements_counted': counted, 'completed': len(completed)}


def _parse_store_csv_row(row: list[str], store: str) -> tuple[str, str | None] | None:
    if not row:
        return None
    external_id = row[0].strip()
    if not external_id or external_id.lower() in _CSV_ID_HEADERS:
        return None
    if store == 'steam' and not external_id.isdigit():
        return None
    name = None
    if len(row) > 1:
        name_cell = row[1].strip()
        if name_cell and name_cell.lower() != 'name':
            name = name_cell
    return external_id, name


def _read_store_csv(store: str, csv_text: str) -> tuple[list[tuple[str, str | None]], list[dict]]:
    """Parse an export into ``(pending, skipped)``; ``skipped`` rows carry a reason."""
    if store not in VALID_STORES:
        raise ValueError(f'Unsupported store: {store}')
    if not is_ownership_sync_enabled():
        raise PermissionError('Store ownership sync is disabled by administrator')
    if len(csv_text.encode('utf-8', errors='replace')) > MAX_OWNERSHIP_CSV_BYTES:
        raise ValueError('CSV import exceeds the 16 MiB size limit')

    reader = csv.reader(io.StringIO(csv_text))
    pending: list[tuple[str, str | None]] = []
    skipped: list[dict] = []
    seen: set[str] = set()
    for line, row in enumerate(reader, start=1):
        parsed = _parse_store_csv_row(row, store)
        if not parsed:
            first = (row[0].strip() if row else '')
            if first and first.lower() not in _CSV_ID_HEADERS:
                skipped.append({'line': line, 'external_app_id': first[:64],
                                'reason': 'Not a Steam App ID (numbers only)'})
            continue
        external_id, name = parsed
        if len(external_id) > EXTERNAL_APP_ID_MAX:
            skipped.append({'line': line, 'external_app_id': external_id[:64], 'name': name,
                            'reason': 'ID is longer than Oneirodex records'})
            continue
        if external_id in seen:
            skipped.append({'line': line, 'external_app_id': external_id, 'name': name,
                            'reason': 'Listed twice in this file'})
            continue
        seen.add(external_id)
        if len(pending) >= MAX_TITLES:
            raise ValueError(f'That export has more than {MAX_TITLES} titles')
        pending.append((external_id, name))
    return pending, skipped


def import_store_csv(user_id: int, store: str, csv_text: str) -> dict:
    """
    Import owned titles from CSV (register-only manual sync).
    Accepts product IDs in the first column, optional name in the second.
    """
    pending, skipped = _read_store_csv(store, csv_text)

    count = 0
    matched = 0
    for external_id, name in pending:
        title_row = upsert_owned_title(user_id, store, external_id, name)
        count += 1
        if title_row.matched_game_uuid:
            matched += 1
    db.session.commit()
    return {'imported': count, 'matched': matched, 'skipped': len(skipped), 'store': store}


PREVIEW_ROW_LIMIT = 500


def preview_store_csv(user_id: int, store: str, csv_text: str) -> dict:
    """What :func:`import_store_csv` would do, with a reason per row. Writes nothing.

    Actions: ``link`` (new, links to a library game by its exact store id),
    ``review`` (new, no exact id match; it lands in the review list), ``keep``
    (already registered; its link or review decision stays), ``relink``
    (already registered, unlinked and unreviewed; now links), ``skip`` (not
    imported) and ``over_limit`` (would pass the per-member register cap).
    """
    from oneirodex.models import Game
    from oneirodex.utils.store_ownership_common import MAX_OWNED_TITLES_PER_USER

    pending, skipped = _read_store_csv(store, csv_text)
    existing = {
        row.external_app_id: row
        for row in db.session.execute(
            select(UserOwnedTitle).where(
                UserOwnedTitle.user_id == user_id, UserOwnedTitle.store == store,
            )
        ).scalars()
    }
    total = db.session.execute(
        select(func.count(UserOwnedTitle.id)).where(UserOwnedTitle.user_id == user_id)
    ).scalar_one()
    names: dict[str, str] = {}

    def game_name(uuid: str | None) -> str | None:
        if not uuid:
            return None
        if uuid not in names:
            names[uuid] = db.session.execute(
                select(Game.name).where(Game.uuid == uuid)
            ).scalar_one_or_none() or uuid
        return names[uuid]

    id_label = 'Steam App ID' if store == 'steam' else 'store id'
    rows: list[dict] = []
    counts = {'link': 0, 'review': 0, 'keep': 0, 'relink': 0, 'skip': len(skipped), 'over_limit': 0}
    for external_id, name in pending:
        current = existing.get(external_id)
        candidate = match_title_to_library_game(store, external_id)
        row = {'external_app_id': external_id, 'name': name or (current.name if current else None)}
        if current is not None:
            if current.matched_game_uuid:
                row.update(action='keep', game_uuid=current.matched_game_uuid,
                           game_name=game_name(current.matched_game_uuid),
                           reason='Already linked; the link stays')
            elif current.match_reviewed:
                row.update(action='keep', reason='You reviewed this before; your decision stays')
            elif candidate:
                row.update(action='relink', game_uuid=candidate, game_name=game_name(candidate),
                           reason=f'Already registered; now links by its {id_label}')
            else:
                row.update(action='keep', reason='Already registered; still waiting for review')
        elif total >= MAX_OWNED_TITLES_PER_USER:
            row.update(action='over_limit', reason='Your ownership register is full')
        else:
            total += 1
            if candidate:
                row.update(action='link', game_uuid=candidate, game_name=game_name(candidate),
                           reason=f'Its {id_label} matches a library game')
            else:
                row.update(action='review',
                           reason=('No library game has this Steam App ID' if store == 'steam'
                                   else 'Names are only hints, so it goes to review'))
        counts[row['action']] += 1
        rows.append(row)
    for skip in skipped:
        rows.append({**skip, 'action': 'skip'})
    return {
        'store': store,
        'counts': counts,
        'rows': rows[:PREVIEW_ROW_LIMIT],
        'truncated': len(rows) > PREVIEW_ROW_LIMIT,
        'will_fail': counts['over_limit'] > 0,
    }


def import_steam_csv(user_id: int, csv_text: str) -> dict:
    return import_store_csv(user_id, 'steam', csv_text)


def import_gog_csv(user_id: int, csv_text: str) -> dict:
    return import_store_csv(user_id, 'gog', csv_text)


def import_epic_csv(user_id: int, csv_text: str) -> dict:
    return import_store_csv(user_id, 'epic', csv_text)


def import_amazon_csv(user_id: int, csv_text: str) -> dict:
    return import_store_csv(user_id, 'amazon', csv_text)


def import_xbox_csv(user_id: int, csv_text: str) -> dict:
    """Register-only Xbox ownership import (title ids / PFNs + names)."""
    return import_store_csv(user_id, 'xbox', csv_text)


def import_psn_csv(user_id: int, csv_text: str) -> dict:
    """Register-only PlayStation ownership import (title ids + names)."""
    return import_store_csv(user_id, 'psn', csv_text)


def import_meta_quest_csv(user_id: int, csv_text: str) -> dict:
    """Register-only Meta/Quest ownership import (never downloads DRM titles)."""
    return import_store_csv(user_id, 'meta_quest', csv_text)


def get_ownership_summary(user_id: int) -> dict:
    accounts = db.session.execute(
        select(StoreAccount).filter_by(user_id=user_id)
    ).scalars().all()
    account_by_store = {account.store: account for account in accounts}

    total_owned = db.session.execute(
        select(func.count(UserOwnedTitle.id)).filter_by(user_id=user_id)
    ).scalar() or 0
    total_matched = db.session.execute(
        select(func.count(UserOwnedTitle.id)).where(
            UserOwnedTitle.user_id == user_id,
            UserOwnedTitle.matched_game_uuid.isnot(None),
        )
    ).scalar() or 0

    stores = {}
    for store in sorted(VALID_STORES):
        owned_count = db.session.execute(
            select(func.count(UserOwnedTitle.id)).filter_by(user_id=user_id, store=store)
        ).scalar() or 0
        matched_count = db.session.execute(
            select(func.count(UserOwnedTitle.id)).where(
                UserOwnedTitle.user_id == user_id,
                UserOwnedTitle.store == store,
                UserOwnedTitle.matched_game_uuid.isnot(None),
            )
        ).scalar() or 0
        account = account_by_store.get(store)
        # Newest row wins: a register is only as current as its most recent
        # entry, and that is what someone means by "when did this last update".
        last_seen = db.session.execute(
            select(func.max(UserOwnedTitle.last_synced_at)).filter_by(
                user_id=user_id, store=store,
            )
        ).scalar()

        mode = store_sync_mode(store)
        unofficial = store in UNOFFICIAL_OPT_IN_STORES
        stores[store] = {
            # INSP-42: an unofficial store says so, and whether the operator
            # opted its live sync in; off means CSV snapshot and the UI says it.
            'unofficial': unofficial,
            'opt_in': (store in unofficial_store_opt_in()) if unofficial else None,
            'connected': account is not None,
            'external_account_id': account.external_account_id if account else None,
            'has_credential': has_store_credential(account),
            'owned_count': owned_count,
            'matched_count': matched_count,
            # The UI needs to be able to say "snapshot from 3 weeks ago" rather
            # than presenting a stale list as though it were current.
            'sync_mode': mode,
            'live_sync': mode == 'live',
            'last_synced_at': last_seen.isoformat() if last_seen else None,
        }

    return {
        'enabled': is_ownership_sync_enabled(),
        'has_steam_api_key': get_steam_web_api_key() is not None,
        'has_gog_api_key': get_gog_api_token() is not None,
        'has_epic_api_key': get_epic_api_token() is not None,
        'has_amazon_api_key': get_amazon_api_token() is not None,
        'has_xbox_api_key': get_xbox_api_token() is not None,
        'has_psn_api_key': get_psn_api_token() is not None,
        'unofficial_opt_in': sorted(unofficial_store_opt_in()),
        'stores': stores,
        'total_owned': total_owned,
        'total_matched': total_matched,
    }
