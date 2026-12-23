"""Xbox ownership register via the unofficial ``python-xbox`` client
(INSP-42, v11 H4a). **Register-only, opt-in, unofficial.**

Same precedent as Epic and Amazon: a household places its own token file,
we read *title ids and names* from the title history and write them to the
ownership register so cards can say *Owned on Xbox*. Nothing here downloads,
installs or touches DRM.

* **Opt-in.** Live sync runs only when ``ENABLE_UNOFFICIAL_STORE_SYNC`` names
  ``xbox``; otherwise the store is a CSV snapshot like Nintendo. The default
  is off (decision gate G5).
* **Optional extra.** ``python-xbox`` is imported lazily; when it is missing
  the plugin reads *available* and sync says which package to install. CSV
  import never needs it.
* **Tokens are the operator's.** The credential is the JSON the client's own
  ``xbox-authenticate`` wrote; it is stored on the member's ``StoreAccount``
  and refreshed there. Nothing is logged, and a 401 fails closed with a
  sentence, not a stack trace.
"""
from __future__ import annotations

import asyncio
import json
import os
from datetime import timezone
from typing import Any

from sqlalchemy import select

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.models import StoreAccount
from oneirodex.utils.store_ownership_common import (
    _any_account_credential,
    _parse_credential_json,
    connect_store_account,
    disconnect_store_account,
    is_ownership_sync_enabled,
    unofficial_store_opt_in,
    upsert_owned_title,
    household_fp,
    stale_household_copy,
    strip_internal_keys,
)
from oneirodex.utils.store_sync_errors import StoreSyncError, StoreSyncPermissionError, rejected_reason

STORE = 'xbox'
PACKAGE = 'python-xbox'
INSTALL_HINT = f'Xbox live sync needs the optional {PACKAGE} package (pip install {PACKAGE}). CSV import works without it.'


OPENXBL_BASE = 'https://xbl.io/api/v2'
# Playtime is one OpenXBL request per title; refresh at most this many a sync,
# most recently played first.
OPENXBL_STATS_PER_SYNC = 40


def python_xbox_available() -> bool:
    try:
        import pythonxbox  # noqa: F401
    except Exception:  # noqa: BLE001
        return False
    return True


def client_available() -> bool:
    """Live sync can run: an OpenXBL key needs no package, python-xbox does."""
    return True


def get_openxbl_key() -> str | None:
    """Household OpenXBL key from env -- fallback when a member saved none."""
    return (os.getenv('OPENXBL_API_KEY') or '').strip() or None


def get_xbox_api_token() -> str | None:
    """Household token JSON from env -- fallback when a member saved none."""
    return (os.getenv('XBOX_TOKENS_JSON') or '').strip() or None


def xbox_live_ready() -> bool:
    """Only when opted in, the client is installed, and some credential exists."""
    if STORE not in unofficial_store_opt_in():
        return False
    if get_openxbl_key() or _any_account_credential(STORE):
        return True
    return python_xbox_available() and bool(get_xbox_api_token())


def connect_xbox_account(
    user_id: int,
    xuid: str | None = None,
    note: str | None = None,
    credential: str | dict | None = None,
    openxbl_key: str | None = None,
) -> StoreAccount:
    external_id = (xuid or note or '').strip() or None
    payload: dict = {}
    if (openxbl_key or '').strip():
        # The simpler path: a personal key from xbl.io, no token file.
        return connect_store_account(
            user_id, STORE, external_id,
            credential=json.dumps({'openxbl_key': openxbl_key.strip()}),
        )
    if isinstance(credential, dict) and credential:
        payload = strip_internal_keys(dict(credential))
    elif isinstance(credential, str) and credential.strip():
        raw = credential.strip()
        payload = strip_internal_keys(_parse_credential_json(raw)) if raw.startswith('{') else {'token': raw}
    xuid_in = str(payload.get('xuid') or (payload.get('xsts') or {}).get('xuid') or '').strip() if payload else ''
    if xuid_in and not external_id:
        external_id = xuid_in[:64]
    cred_json = json.dumps(payload) if payload else None
    return connect_store_account(user_id, STORE, external_id, credential=cred_json)


def disconnect_xbox_account(user_id: int) -> None:
    disconnect_store_account(user_id, STORE)


def _tokens_for(account: StoreAccount) -> dict:
    """Token JSON a sync would use; household (tagged) only when the member
    saved none, and a stored household copy only while it matches the
    operator's current XBOX_TOKENS_JSON."""
    from oneirodex.utils.store_credentials import read_store_credential

    data = _parse_credential_json(read_store_credential(account))
    env_raw = get_xbox_api_token()
    if stale_household_copy(data, env_raw):
        data = {}
    if data:
        return data
    data = _parse_credential_json(env_raw) if env_raw else {}
    if data:
        data = {**data, 'origin': 'household', 'household_fp': household_fp(env_raw)}
    return data


def credential_source(account: StoreAccount) -> str:
    """member | household | none, by the same selection the sync makes."""
    tokens = _tokens_for(account)
    if not tokens:
        return 'none'
    return 'household' if tokens.get('origin') == 'household' else 'member'


async def _title_history_async(tokens: dict) -> tuple[list[tuple[str, str | None]], dict]:
    """Title ids + names from the title hub, via the unofficial client.

    Returns the rows and the (possibly refreshed) token dict to store back.
    Register-only: the title hub endpoint lists what the account has played or
    owns; no content endpoint is ever called.
    """
    from httpx import AsyncClient  # python-xbox's transport
    from pythonxbox.api.client import XboxLiveClient
    from pythonxbox.authentication.manager import AuthenticationManager
    from pythonxbox.authentication.models import OAuth2TokenResponse

    client_id = (os.getenv('XBOX_CLIENT_ID') or tokens.get('client_id') or '').strip()
    client_secret = (os.getenv('XBOX_CLIENT_SECRET') or tokens.get('client_secret') or '').strip()
    oauth = tokens.get('oauth') if isinstance(tokens.get('oauth'), dict) else tokens
    async with AsyncClient() as session:
        auth = AuthenticationManager(session, client_id, client_secret, '')
        auth.oauth = OAuth2TokenResponse.model_validate(oauth) if hasattr(OAuth2TokenResponse, 'model_validate') else OAuth2TokenResponse.parse_obj(oauth)
        await auth.refresh_tokens()
        xbl = XboxLiveClient(auth)
        xuid = auth.xsts_token.xuid
        history = await xbl.titlehub.get_title_history(xuid, max_items=1000)
        rows: list[tuple[str, str | None]] = []
        for title in getattr(history, 'titles', []) or []:
            tid = str(getattr(title, 'title_id', '') or '').strip()
            if tid:
                rows.append((tid, getattr(title, 'name', None)))
        oauth_json = json.loads(auth.oauth.model_dump_json() if hasattr(auth.oauth, 'model_dump_json') else auth.oauth.json())
        return rows, _stored_tokens(tokens, oauth_json, xuid)


def _stored_tokens(tokens: dict, oauth: dict, xuid) -> dict:
    """What a sync writes back to the member's account after a refresh.

    Only the client pair the member's own token JSON carried is kept. The
    operator's XBOX_CLIENT_ID/SECRET are read from the environment on every
    run, so copying them into each member's row gained nothing and spread an
    operator secret across every account.
    """
    refreshed = {'oauth': oauth, 'xuid': xuid}
    household = tokens.get('origin') == 'household'
    operator_pair = (
        (os.getenv('XBOX_CLIENT_ID') or '').strip(),
        (os.getenv('XBOX_CLIENT_SECRET') or '').strip(),
    )
    client_id = str(tokens.get('client_id') or '').strip()
    client_secret = str(tokens.get('client_secret') or '').strip()
    # Rows written before this fix may already hold the operator's pair; it is
    # dropped here, so they heal on their next sync instead of re-saving it.
    if client_id and not household and client_id != operator_pair[0]:
        refreshed['client_id'] = client_id
    if client_secret and not household and client_secret != operator_pair[1]:
        refreshed['client_secret'] = client_secret
    if household:
        refreshed['origin'] = 'household'
        refreshed['household_fp'] = tokens.get('household_fp')
    return refreshed


def _xbox_title_history(tokens: dict) -> tuple[list[tuple[str, str | None]], dict]:
    """Sync wrapper; tests patch this."""
    return asyncio.run(_title_history_async(tokens))


def sync_xbox_owned_games(user_id: int) -> dict[str, Any]:
    """Register IDs and names from the Xbox title history. Never downloads."""
    if not is_ownership_sync_enabled():
        raise StoreSyncPermissionError('Store ownership sync is disabled by administrator', 'sync_disabled')
    if STORE not in unofficial_store_opt_in():
        raise StoreSyncPermissionError(
            'Xbox live sync is opt-in: set ENABLE_UNOFFICIAL_STORE_SYNC=xbox on the server. CSV import works without it.',
            'opt_in_required',
        )
    account = db.session.execute(
        select(StoreAccount).filter_by(user_id=user_id, store=STORE)
    ).scalars().first()
    if not account:
        raise StoreSyncError('Xbox account not connected', 'not_connected')
    tokens = _tokens_for(account)
    openxbl_key = str(tokens.get('openxbl_key') or '').strip() or (
        None if tokens else get_openxbl_key()
    )
    if openxbl_key:
        return _sync_openxbl(user_id, openxbl_key, household=not tokens)
    if not python_xbox_available():
        raise StoreSyncError(INSTALL_HINT, 'client_package_missing')
    if not tokens:
        raise StoreSyncError(
            'Xbox live sync needs the python-xbox token JSON (from xbox-authenticate). CSV import works without it.',
            'credential_missing',
        )
    try:
        rows, refreshed = _xbox_title_history(tokens)
    except Exception as exc:  # noqa: BLE001 -- fail closed with a sentence
        text = str(exc)
        if '401' in text or 'Unauthorized' in text or 'invalid_grant' in text:
            raise StoreSyncError('Xbox rejected the saved token (unofficial python-xbox client). Paste a fresh token JSON; CSV import still works.', rejected_reason(tokens.get('origin'))) from exc
        raise StoreSyncError(f'Xbox sync failed: {type(exc).__name__}', 'upstream_unavailable') from exc
    if refreshed:
        from oneirodex.utils.store_credentials import write_store_credential

        write_store_credential(account, json.dumps(refreshed))
        xuid = str(refreshed.get('xuid') or '').strip()
        # Never label a member's link with the household account's XUID.
        if xuid and not account.external_account_id and tokens.get('origin') != 'household':
            account.external_account_id = xuid[:64]
    matched = 0
    for title_id, name in rows:
        row = upsert_owned_title(user_id, STORE, title_id, name)
        if row.matched_game_uuid:
            matched += 1
    db.session.commit()
    return {'synced': len(rows), 'matched': matched, 'store': STORE}


def _openxbl_get(key: str, path: str):
    from oneirodex.utils.store_ownership_common import _outbound

    return _outbound('GET', f'{OPENXBL_BASE}{path}', headers={
        'X-Authorization': key, 'Accept': 'application/json', 'Accept-Language': 'en-US',
    })


def _epoch(value) -> int | None:
    from datetime import datetime

    if not value:
        return None
    try:
        return int(datetime.fromisoformat(str(value).replace('Z', '+00:00')).timestamp())
    except ValueError:
        return None


def _openxbl_minutes(key: str, title_id: str) -> int | None:
    """Minutes played for one title (``MinutesPlayed`` stat), or None."""
    try:
        resp = _openxbl_get(key, f'/achievements/stats/{title_id}')
    except Exception:  # noqa: BLE001 - playtime is a bonus; never fail the sync on it
        return None
    if resp.status_code != 200:
        return None
    try:
        data = resp.json()
    except ValueError:
        return None
    for group in (data or {}).get('statlistscollection') or []:
        for stat in (group or {}).get('stats') or []:
            if (stat or {}).get('name') == 'MinutesPlayed':
                try:
                    return int(float(stat.get('value') or 0))
                except (TypeError, ValueError):
                    return None
    return None


def _utc_epoch(value) -> int | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return int(value.timestamp())


def _sync_openxbl(user_id: int, key: str, *, household: bool = False) -> dict[str, Any]:
    """Title history, Gamerscore, achievements and playtime through OpenXBL.

    OpenXBL (xbl.io) is a third-party API over Xbox Live that a member signs
    into with their Microsoft account; the key is theirs. Register and
    progress only: nothing is downloaded.
    """
    from oneirodex.utils.store_activity import record_achievements, record_playtime

    try:
        resp = _openxbl_get(key, '/player/titleHistory')
    except StoreSyncError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise StoreSyncError(f'Xbox sync failed: {type(exc).__name__}', 'upstream_unavailable') from exc
    if resp.status_code in (401, 403):
        raise StoreSyncError('OpenXBL refused the saved key. Copy it again from xbl.io; CSV import still works.',
                             rejected_reason('household' if household else 'member'))
    if resp.status_code != 200:
        raise StoreSyncError(f'Xbox sync failed: OpenXBL answered {resp.status_code}', 'upstream_unavailable')
    try:
        data = resp.json() or {}
    except ValueError as exc:
        raise StoreSyncError('OpenXBL sent an answer Oneirodex could not read', 'invalid_response') from exc
    content = data.get('content') if isinstance(data.get('content'), dict) else data
    titles = content.get('titles') if isinstance(content, dict) else None
    titles = titles if isinstance(titles, list) else []

    matched = 0
    completed = []
    stats_budget = OPENXBL_STATS_PER_SYNC
    ordered = sorted(
        (t for t in titles if isinstance(t, dict) and t.get('titleId')),
        key=lambda t: str(((t.get('titleHistory') or {}).get('lastTimePlayed')) or ''),
        reverse=True,
    )
    for title in ordered:
        title_id = str(title.get('titleId'))
        achievement = title.get('achievement') or {}
        history = title.get('titleHistory') or {}
        # The Game Bar records PC games from other stores; only count a title
        # the account has Xbox progress on.
        if not (achievement.get('totalAchievements') or achievement.get('currentGamerscore')):
            if not any(str(d).lower().startswith('xbox') for d in title.get('devices') or []):
                continue
        row = upsert_owned_title(user_id, STORE, title_id, title.get('name'))
        is_new = row.id is None
        last_played = _epoch(history.get('lastTimePlayed'))
        # Stored without a zone and always UTC. A bare .timestamp() reads it as
        # server-local time, so off UTC it never equalled last_played and the
        # stats budget went to the same most recent titles on every sync.
        known_last = _utc_epoch(row.last_played_at)
        minutes = row.playtime_minutes
        if stats_budget > 0 and (row.playtime_minutes is None or last_played != known_last):
            stats_budget -= 1
            fetched = _openxbl_minutes(key, title_id)
            if fetched is not None:
                minutes = fetched
        if minutes is not None:
            record_playtime(row, total_minutes=minutes, last_played_epoch=last_played, is_new=is_new)
        elif last_played:
            from datetime import datetime, timezone

            row.last_played_at = datetime.fromtimestamp(last_played, tz=timezone.utc).replace(tzinfo=None)
        result = record_achievements(
            row, unlocked=achievement.get('currentAchievements'),
            total=achievement.get('totalAchievements'),
        )
        if result['completed_now']:
            completed.append({'store': STORE, 'name': row.name, 'game_uuid': row.matched_game_uuid})
        if row.matched_game_uuid:
            matched += 1
    db.session.commit()
    if completed:
        from oneirodex.utils.milestones import notify_completed

        notify_completed(user_id, completed)
    return {'synced': len(ordered), 'matched': matched, 'store': STORE, 'via': 'openxbl'}
