"""Open-in-launcher deep links for the details page (INSP-30).

Register-only stores stay register-only: these links hand the member to a
launcher they already run. Nothing here downloads, installs or claims a game.

A link is offered only when it can be built from something this server knows:
the game's own Steam app id, or the member's own ownership record matched to
this game. Another member's library never produces a link.
"""

from __future__ import annotations

import re
from urllib.parse import quote, urlencode

from sqlalchemy import select

from oneirodex.runtime_native.db_session import native_db as db

#: Schemes the member app is allowed to open. Keep in step with
#: frontend/member-app/src/utils/safeUrl.ts LAUNCHER_PROTOCOLS.
LAUNCHER_SCHEMES = ('steam', 'goggalaxy', 'com.epicgames.launcher', 'amazon-games', 'heroic')

_SAFE_ID = re.compile(r'^[A-Za-z0-9._:\-]{1,128}$')

# Heroic's runner name for each store it can launch.
_HEROIC_RUNNER = {'gog': 'gog', 'epic': 'legendary', 'amazon': 'nile'}


def _safe_id(value) -> str | None:
    text = str(value or '').strip()
    return text if _SAFE_ID.match(text) else None


def _link(store: str, label: str, url: str, kind: str = 'launch') -> dict:
    return {'store': store, 'label': label, 'url': url, 'kind': kind}


def links_for(store: str, external_id) -> list[dict]:
    """Launcher links for one store id; empty when the id is unusable."""
    ident = _safe_id(external_id)
    if not ident:
        return []
    out: list[dict] = []
    if store == 'steam' and ident.isdigit():
        out.append(_link('steam', 'Launch in Steam', f'steam://run/{ident}'))
    elif store == 'gog' and ident.isdigit():
        out.append(_link('gog', 'Open in GOG Galaxy', f'goggalaxy://openGameView/{ident}', 'open'))
    elif store == 'epic':
        # The ownership register keeps Epic's catalog item id, which the Epic
        # launcher cannot launch by itself; it can open the library.
        out.append(_link('epic', 'Open Epic library', 'com.epicgames.launcher://store/library', 'open'))
    elif store == 'amazon':
        out.append(_link('amazon', 'Launch in Amazon Games', f'amazon-games://play/{quote(ident, safe="._-")}'))
    runner = _HEROIC_RUNNER.get(store)
    if runner and store != 'epic':
        query = urlencode({'appName': ident, 'runner': runner})
        out.append(_link(store, 'Launch in Heroic', f'heroic://launch?{query}'))
    return out


def launcher_links(user_id, game) -> list[dict]:
    """Every launcher link this member can use for this game, Steam first."""
    links: list[dict] = []
    seen: set[str] = set()

    def add(rows):
        for row in rows:
            if row['url'] not in seen:
                seen.add(row['url'])
                links.append(row)

    steam_id = getattr(game, 'steam_app_id', None)
    if steam_id:
        add(links_for('steam', steam_id))
    if user_id is None:
        return links
    try:
        from oneirodex.models import UserOwnedTitle

        owned = db.session.execute(
            select(UserOwnedTitle.store, UserOwnedTitle.external_app_id)
            .where(
                UserOwnedTitle.user_id == user_id,
                UserOwnedTitle.matched_game_uuid == game.uuid,
            )
            .order_by(UserOwnedTitle.store, UserOwnedTitle.id)
        ).all()
    except Exception:  # noqa: BLE001 -- a row never breaks the details page
        return links
    for store, external_id in owned:
        add(links_for(store, external_id))
    return links
