"""Member milestone notices: changes only, never a flood.

Each helper raises one in-app notification (which also reaches the household
Apprise / ntfy bus when the operator opted member kinds in with
``NOTIFY_SOCIAL_TO_BUS``). They are called only on a change: a set reaching
100 % on this sync, a wishlisted game landing, a scheduled store sync that
worked last time and failed now. The first sync of a store never notifies,
because everything in it is "new".
"""
from __future__ import annotations

import logging

logger = logging.getLogger(__name__)

KIND = 'milestone'
MAX_PER_SYNC = 5


def _notify(user_id: int, **kwargs) -> None:
    try:
        from oneirodex.utils.notifications import notify_user

        notify_user(user_id, **kwargs)
    except Exception as exc:  # noqa: BLE001 - a notice never breaks the work that raised it
        logger.info('Milestone notice skipped: %s', type(exc).__name__)


def notify_completed(user_id: int, items: list[dict]) -> None:
    """``items``: ``{'store', 'name', 'game_uuid'}`` for each set that just hit 100 %."""
    if not items:
        return
    shown = items[:MAX_PER_SYNC]
    for item in shown:
        name = item.get('name') or 'a game'
        store = {'steam': 'Steam', 'retroachievements': 'RetroAchievements',
                 'psn': 'PlayStation', 'xbox': 'Xbox'}.get(item.get('store'), item.get('store') or '')
        _notify(
            user_id, kind=KIND,
            title=f'100% in {name}',
            body=f'Every {store} achievement unlocked.' if store else 'Every achievement unlocked.',
            link=f"/game_details/{item['game_uuid']}" if item.get('game_uuid') else '/playtime',
            payload={'store': item.get('store'), 'game_uuid': item.get('game_uuid')},
        )
    if len(items) > len(shown):
        _notify(user_id, kind=KIND, title=f'{len(items) - len(shown)} more games completed',
                body='See your Playtime page.', link='/playtime')


def notify_wishlist_arrived(user_id: int, title: str, game_uuid: str | None) -> None:
    _notify(
        user_id, kind='wishlist',
        title=f'On your wishlist and now here: {title}'[:200],
        body='It is in the library now.',
        link=f'/game_details/{game_uuid}' if game_uuid else '/wishlist',
        payload={'game_uuid': game_uuid},
    )


def notify_store_sync_failed(user_id: int, store_name: str) -> None:
    _notify(
        user_id, kind='store_sync',
        title=f'{store_name} stopped syncing',
        body='The scheduled refresh failed. Open My stores to reconnect or retry.',
        link='/ownership',
    )
