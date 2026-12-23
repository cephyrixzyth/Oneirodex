"""PlayStation Network ownership register via the unofficial ``psnawp``
client (INSP-42, v11 H4a). **Register-only, opt-in, unofficial.**

A member's own ``npsso`` token (copied from a signed-in browser session, the
way every community tool does it) lets the client list the account's title
history -- ids and names -- which we write to the ownership register so a
card can say *Owned on PlayStation*. Nothing here downloads, installs or
touches a console.

* **Opt-in.** Live sync runs only when ``ENABLE_UNOFFICIAL_STORE_SYNC`` names
  ``psn``; otherwise the store is a CSV snapshot. Default off (gate G5).
* **Lazy client.** ``psnawp`` ships in the Docker image and is imported
  lazily; on a source install without it the plugin reads *available* and
  the sync says which package to install. CSV needs nothing.
* **The token is the member's.** Stored on their ``StoreAccount``, never
  logged; a rejected token fails closed with one sentence.
"""
from __future__ import annotations

import json
import os
import re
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
)
from oneirodex.utils.store_sync_errors import StoreSyncError, StoreSyncPermissionError, rejected_reason

STORE = 'psn'
PACKAGE = 'psnawp'
INSTALL_HINT = f'PlayStation live sync needs the {PACKAGE} package, which this install is missing (pip install {PACKAGE}). CSV import works without it.'
NPSSO_URL = 'https://ca.account.sony.com/api/v1/ssocookie'


def normalize_npsso(value: Any) -> str:
    """The bare npsso from whatever the member pasted.

    Sony's cookie page answers ``{"npsso":"<64 characters>"}``, so the whole
    answer is what people copy. Accept that JSON (a dict too), an
    ``npsso=<value>`` cookie pair, or the bare value with stray quotes.
    """
    if isinstance(value, dict):
        value = value.get('npsso') or value.get('token') or ''
    text = str(value or '').strip()
    if text.startswith('{'):
        try:
            data = json.loads(text)
        except ValueError:
            data = None
        if isinstance(data, dict):
            text = str(data.get('npsso') or data.get('token') or '').strip()
        else:
            found = re.search(r'"npsso"\s*:\s*"([^"]+)"', text)
            text = found.group(1) if found else ''
    elif text.lower().startswith('npsso='):
        text = text[6:].split(';', 1)[0]
    return text.strip().strip('"\'').strip()


# psnawp's own names for a token Sony will not accept.
_REJECTED_ERRORS = frozenset({
    'PSNAWPAuthenticationError', 'PSNAWPInvalidTokenError', 'PSNAWPUnauthorizedError',
})


def client_available() -> bool:
    try:
        import psnawp_api  # noqa: F401
    except Exception:  # noqa: BLE001
        return False
    return True


def get_psn_api_token() -> str | None:
    """Household npsso from env -- fallback when a member saved none."""
    return normalize_npsso(os.getenv('PSN_NPSSO')) or None


def psn_live_ready() -> bool:
    if STORE not in unofficial_store_opt_in() or not client_available():
        return False
    return bool(get_psn_api_token()) or _any_account_credential(STORE)


def connect_psn_account(
    user_id: int,
    online_id: str | None = None,
    note: str | None = None,
    npsso: str | None = None,
) -> StoreAccount:
    external_id = (online_id or note or '').strip() or None
    token = normalize_npsso(npsso)
    payload = {'npsso': token} if token else {}
    cred_json = json.dumps(payload) if payload else None
    return connect_store_account(user_id, STORE, external_id, credential=cred_json)


def disconnect_psn_account(user_id: int) -> None:
    disconnect_store_account(user_id, STORE)


def _npsso_source(account: StoreAccount) -> tuple[str, str | None]:
    """(npsso, origin): the member's own token, else the household PSN_NPSSO."""
    from oneirodex.utils.store_credentials import read_store_credential

    data = _parse_credential_json(read_store_credential(account))
    token = normalize_npsso(data)
    if token:
        return token, None
    household = get_psn_api_token() or ''
    return household, ('household' if household else None)


def credential_source(account: StoreAccount) -> str:
    """member | household | none, by the same selection the sync makes."""
    token, origin = _npsso_source(account)
    if not token:
        return 'none'
    return 'household' if origin == 'household' else 'member'


def _norm_name(value) -> str:
    return ''.join(ch for ch in str(value or '').lower() if ch.isalnum())


def _trophy_counts(me) -> dict[str, tuple[int, int]]:
    """``{normalized title name: (earned, defined)}`` from the trophy list.

    Trophy lists are keyed by a different id than title stats, so they are
    joined by name. Any failure leaves trophies out; titles still sync.
    """
    counts: dict[str, tuple[int, int]] = {}
    try:
        titles = me.trophy_titles(limit=None)
    except TypeError:
        titles = me.trophy_titles()
    except Exception:  # noqa: BLE001 - trophies are a bonus
        return counts
    try:
        for entry in titles:
            earned = getattr(entry, 'earned_trophies', None)
            defined = getattr(entry, 'defined_trophies', None)
            total = sum(int(getattr(defined, k, 0) or 0) for k in ('bronze', 'silver', 'gold', 'platinum'))
            got = sum(int(getattr(earned, k, 0) or 0) for k in ('bronze', 'silver', 'gold', 'platinum'))
            name = _norm_name(getattr(entry, 'title_name', None))
            if name and total:
                counts[name] = (got, total)
    except Exception:  # noqa: BLE001
        return counts
    return counts


def _psn_titles(npsso: str) -> tuple[list[tuple], str | None]:
    """Title ids, names and activity from the account's title stats, via the
    unofficial client; also the online id when the client reports it.

    Each row is ``(title_id, name, activity)`` where activity carries
    ``minutes``, ``last_played`` (epoch) and trophy ``unlocked`` / ``total``
    when the client reports them. Tests patch this (two-item rows still work).
    """
    from psnawp_api import PSNAWP

    client = PSNAWP(npsso)
    me = client.me()
    online_id = getattr(me, 'online_id', None)
    trophies = _trophy_counts(me)
    rows: list[tuple] = []
    seen: set[str] = set()
    for stat in me.title_stats(limit=1000):
        tid = str(getattr(stat, 'title_id', '') or '').strip()
        if not tid or tid in seen:
            continue
        seen.add(tid)
        name = getattr(stat, 'name', None)
        activity: dict[str, Any] = {}
        duration = getattr(stat, 'play_duration', None)
        if duration is not None and hasattr(duration, 'total_seconds'):
            activity['minutes'] = int(duration.total_seconds() // 60)
        last = getattr(stat, 'last_played_date_time', None)
        if last is not None and hasattr(last, 'timestamp'):
            activity['last_played'] = int(last.timestamp())
        counted = trophies.get(_norm_name(name))
        if counted:
            activity['unlocked'], activity['total'] = counted
        rows.append((tid, name, activity))
    return rows, (str(online_id) if online_id else None)


def sync_psn_owned_games(user_id: int) -> dict[str, Any]:
    """Register IDs and names from the PSN title history. Never downloads."""
    if not is_ownership_sync_enabled():
        raise StoreSyncPermissionError('Store ownership sync is disabled by administrator', 'sync_disabled')
    if STORE not in unofficial_store_opt_in():
        raise StoreSyncPermissionError(
            'PlayStation live sync is opt-in: set ENABLE_UNOFFICIAL_STORE_SYNC=psn on the server. CSV import works without it.',
            'opt_in_required',
        )
    if not client_available():
        raise StoreSyncError(INSTALL_HINT, 'client_package_missing')
    account = db.session.execute(
        select(StoreAccount).filter_by(user_id=user_id, store=STORE)
    ).scalars().first()
    if not account:
        raise StoreSyncError('PlayStation account not connected', 'not_connected')
    npsso, origin = _npsso_source(account)
    if not npsso:
        raise StoreSyncError(f'PlayStation live sync needs an npsso token: sign in at playstation.com, then open {NPSSO_URL} and paste what it shows. CSV import works without it.', 'credential_missing')
    try:
        rows, online_id = _psn_titles(npsso)
    except Exception as exc:  # noqa: BLE001
        text = str(exc)
        kind = type(exc).__name__
        if (
            kind in _REJECTED_ERRORS
            or '401' in text or 'Unauthorized' in text or 'npsso' in text.lower()
        ):
            raise StoreSyncError(
                'PlayStation rejected the saved npsso token; they expire after about two months. '
                f'Sign in at playstation.com, open {NPSSO_URL} and paste the new value. CSV import still works.',
                rejected_reason(origin),
            ) from exc
        if kind == 'PSNAWPTooManyRequestsError':
            raise StoreSyncError('PlayStation is rate limiting this account. Try again in a few minutes.', 'upstream_unavailable') from exc
        raise StoreSyncError(f'PlayStation sync failed: {type(exc).__name__}', 'upstream_unavailable') from exc
    # Never label a member's link with the household account's online ID.
    if online_id and not account.external_account_id and origin != 'household':
        account.external_account_id = online_id[:64]
    from oneirodex.utils.store_activity import record_achievements, record_playtime

    matched = 0
    completed = []
    for entry in rows:
        title_id, name = entry[0], entry[1]
        activity = entry[2] if len(entry) > 2 and isinstance(entry[2], dict) else {}
        row = upsert_owned_title(user_id, STORE, title_id, name)
        is_new = row.id is None
        if 'minutes' in activity:
            record_playtime(row, total_minutes=activity['minutes'],
                            last_played_epoch=activity.get('last_played'), is_new=is_new)
        if activity.get('total'):
            result = record_achievements(row, unlocked=activity.get('unlocked'), total=activity['total'])
            if result['completed_now']:
                completed.append({'store': STORE, 'name': row.name, 'game_uuid': row.matched_game_uuid})
        if row.matched_game_uuid:
            matched += 1
    db.session.commit()
    if completed:
        from oneirodex.utils.milestones import notify_completed

        notify_completed(user_id, completed)
    return {'synced': len(rows), 'matched': matched, 'store': STORE}
