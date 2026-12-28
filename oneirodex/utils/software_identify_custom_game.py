"""Custom kinded games for Stage D: mint a custom IGDB id, attach store URLs,
create / upsert the ``Game`` row, hydrate Steam content.

Split out of ``software_identify`` in the v11 cycle (H-D.4) as a pure move.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import func, select

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.models import Game, GameURL
from oneirodex.utils.item_kind import (
    DEFAULT_ITEM_KIND,
    ITEM_KINDS,
    normalize_item_kind,
)
from oneirodex.utils.software_identify_store import scrub_stage_d_payload

logger = logging.getLogger(__name__)

CUSTOM_IGDB_BASE = 2000000420
MASTERPIECE_VR_STEAM_APP_ID = 504650


def _next_custom_igdb_id() -> int:
    highest = db.session.execute(
        select(func.max(Game.igdb_id)).filter(Game.igdb_id >= CUSTOM_IGDB_BASE)
    ).scalar()
    return CUSTOM_IGDB_BASE if highest is None else int(highest) + 1


def _attach_store_url(game, *, url_type: str, url: str | None) -> None:
    store_url = (url or '').strip()
    if not store_url or not game:
        return
    lowered = store_url.lower()
    if any(token in lowered for token in ('download', 'install', 'checkout', 'cart', 'magnet')):
        return
    already = any(
        (getattr(row, 'url_type', '') or '').lower() == url_type
        for row in (game.urls or [])
    )
    if already:
        return
    db.session.add(GameURL(
        game_uuid=game.uuid,
        url_type=url_type,
        url=store_url,
    ))


def create_custom_kinded_game(
    *,
    name: str,
    full_disk_path: str,
    library_uuid: str,
    item_kind: str = DEFAULT_ITEM_KIND,
    steam_app_id: int | None = None,
    gog_id: int | None = None,
    gog_url: str | None = None,
    epic_url: str | None = None,
    summary: str | None = None,
    cover: str | None = None,
    size: int = 0,
) -> Game:
    """
    Create a custom-range Game with item_kind (no real IGDB id).

    Used by Unmatched mark_kind, Stage D store cascade, and software identify.
    GOG / Epic identity is register-only via GameURL (no dedicated gog_id column).
    """
    kind = normalize_item_kind(item_kind)
    if kind not in ITEM_KINDS:
        kind = DEFAULT_ITEM_KIND
    custom_id = _next_custom_igdb_id()
    game = Game(
        igdb_id=custom_id,
        name=(name or '').strip() or 'Untitled',
        summary=summary,
        full_disk_path=full_disk_path,
        library_uuid=library_uuid,
        cover=cover,
        size=int(size or 0),
        steam_app_id=steam_app_id,
        item_kind=kind,
        date_created=datetime.now(timezone.utc),
        date_identified=datetime.now(timezone.utc),
        slug=f"custom-{custom_id}-{uuid4().hex[:8]}",
        path_status='ok',
    )
    if steam_app_id:
        game.steam_url = f'https://store.steampowered.com/app/{int(steam_app_id)}/'
    db.session.add(game)
    db.session.flush()
    try:
        from oneirodex.utils.rom_language import apply_rom_language_fields

        apply_rom_language_fields(game, full_disk_path or name)
    except Exception:
        pass
    if gog_id or gog_url:
        store_url = (gog_url or '').strip()
        if not store_url and gog_id:
            # Product id alone — store as typed register link without inventing a download URL.
            store_url = f'https://www.gog.com/game/{int(gog_id)}'
        _attach_store_url(game, url_type='gog', url=store_url)
    if epic_url:
        _attach_store_url(game, url_type='epic', url=epic_url)
    return game


def upsert_stage_d_custom_game(
    *,
    candidate: dict,
    full_disk_path: str,
    library_uuid: str,
    size: int = 0,
    replace_game: Game | None = None,
) -> Game:
    """
    Create or update a custom-range Game from a Stage D store candidate.

    Update applies only when a custom Game already exists for the same path
    (and matching store id when present). Never attaches DRM install URLs.

    ``replace_game`` re-points an existing Game (a wrong match found on rescan,
    see ``match_audit``) at this store product: its old catalogue identity is
    cleared and the row is kept, with everything people attached to it.
    """
    candidate = scrub_stage_d_payload(candidate or {})
    name = (candidate.get('name') or '').strip() or 'Untitled'
    kind = normalize_item_kind(candidate.get('item_kind'))
    steam_app_id = candidate.get('steam_app_id')
    try:
        steam_app_id = int(steam_app_id) if steam_app_id is not None else None
    except (TypeError, ValueError):
        steam_app_id = None
    is_masterpiece_vr = steam_app_id == MASTERPIECE_VR_STEAM_APP_ID
    if is_masterpiece_vr:
        kind = 'tool'
    gog_id = candidate.get('gog_id')
    try:
        gog_id = int(gog_id) if gog_id is not None else None
    except (TypeError, ValueError):
        gog_id = None
    summary = candidate.get('summary')
    cover = candidate.get('cover_url') or candidate.get('cover')
    if steam_app_id is not None:
        from oneirodex.utils.steam_lookup import steam_cover_for_app

        # Tiles are 2:3; store search hands back a 231x87 capsule.
        cover = steam_cover_for_app(steam_app_id, cover)
    gog_url = candidate.get('url') if candidate.get('source') == 'gog' else None
    epic_url = candidate.get('url') if candidate.get('source') == 'epic' else None
    meta_url = candidate.get('url') if candidate.get('source') == 'meta_quest' else None

    if replace_game is not None:
        existing = replace_game
        clear_catalog_identity(existing)
        if existing.igdb_id is None or existing.igdb_id < CUSTOM_IGDB_BASE:
            existing.igdb_id = _next_custom_igdb_id()
        existing.slug = f"custom-{existing.igdb_id}-{uuid4().hex[:8]}"
        existing.steam_app_id = None
        existing.steam_url = None
        existing.summary = None
        existing.cover = None
    else:
        existing = db.session.execute(
            select(Game).filter(
                Game.full_disk_path == full_disk_path,
                Game.library_uuid == library_uuid,
                Game.igdb_id >= CUSTOM_IGDB_BASE,
            )
        ).scalar_one_or_none()

    if existing is None and steam_app_id is not None:
        existing = db.session.execute(
            select(Game).filter(
                Game.library_uuid == library_uuid,
                Game.steam_app_id == steam_app_id,
                Game.full_disk_path == full_disk_path,
                Game.igdb_id >= CUSTOM_IGDB_BASE,
            )
        ).scalar_one_or_none()

    if existing is not None:
        existing.name = name
        if summary:
            existing.summary = summary
        if cover:
            existing.cover = cover
        existing.item_kind = kind
        if is_masterpiece_vr and existing.vr_compat is None:
            existing.vr_compat = 'native_vr'
        existing.date_identified = datetime.now(timezone.utc)
        existing.path_status = 'ok'
        if steam_app_id:
            existing.steam_app_id = steam_app_id
            existing.steam_url = f'https://store.steampowered.com/app/{int(steam_app_id)}/'
        if gog_id or gog_url:
            store_url = (gog_url or '').strip()
            if not store_url and gog_id:
                store_url = f'https://www.gog.com/game/{int(gog_id)}'
            _attach_store_url(existing, url_type='gog', url=store_url)
        if epic_url:
            _attach_store_url(existing, url_type='epic', url=epic_url)
        _apply_meta_store_details(existing, candidate, meta_url)
        try:
            from oneirodex.utils.rom_language import apply_rom_language_fields

            apply_rom_language_fields(existing, full_disk_path or name)
        except Exception:
            pass
        _hydrate_steam_content(existing, steam_app_id)
        return existing

    created = create_custom_kinded_game(
        name=name,
        full_disk_path=full_disk_path,
        library_uuid=library_uuid,
        item_kind=kind,
        steam_app_id=steam_app_id,
        gog_id=gog_id,
        gog_url=gog_url,
        epic_url=epic_url,
        summary=summary,
        cover=cover,
        size=size,
    )
    if is_masterpiece_vr:
        created.vr_compat = 'native_vr'
    _apply_meta_store_details(created, candidate, meta_url)
    _hydrate_steam_content(created, steam_app_id)
    return created


def clear_catalog_identity(game) -> None:
    """Drop what a previous match attached: taxonomy, companies, links, ratings.

    Used before re-pointing a Game at a different product, so nothing from the
    wrong title survives. User data (favourites, play state, downloads) hangs
    off the Game row and is untouched.
    """
    from sqlalchemy import delete

    for relation in ('genres', 'themes', 'game_modes', 'platforms', 'player_perspectives'):
        if hasattr(game, relation):
            setattr(game, relation, [])
    game.developer = None
    game.publisher = None
    for column in (
        'storyline', 'url', 'url_igdb', 'video_urls', 'first_release_date',
        'aggregated_rating', 'aggregated_rating_count', 'rating', 'rating_count',
        'total_rating', 'total_rating_count', 'status', 'category',
    ):
        if hasattr(game, column):
            setattr(game, column, None)
    if game.uuid:
        db.session.execute(delete(GameURL).where(GameURL.game_uuid == game.uuid))
        db.session.expire(game, ['urls'])


def _apply_meta_store_details(game, candidate: dict, meta_url: str | None) -> None:
    """Store link, developer, publisher and genres from a Meta Quest store page.

    Fills only what is empty, through the same mapper the Steam path uses.
    """
    if not game or candidate.get('source') != 'meta_quest':
        return
    if meta_url:
        _attach_store_url(game, url_type='meta_quest', url=meta_url)
    details = {
        key: candidate.get(key)
        for key in ('developer', 'publisher', 'genres')
        if candidate.get(key)
    }
    # Every Meta Quest store title is a VR title; this is what the VR hub reads.
    details['player_perspectives'] = ['Virtual Reality']
    try:
        from oneirodex.utils import detail_history
        from oneirodex.utils.steam_metadata import apply_steam_metadata_to_game

        with db.session.begin_nested(), detail_history.by('Meta store'):
            apply_steam_metadata_to_game(game, details)
    except Exception as exc:  # noqa: BLE001 -- metadata must not undo an identification
        logger.warning('Meta store details for %r not applied: %s', getattr(game, 'name', '?'), exc)


def hydrate_steam_for_game(game, steam_app_id, *, fast: bool = False) -> dict:
    """Map Steam ``appdetails`` onto ``game`` inside a SAVEPOINT; never raises.

    Returns the report from ``hydrate_game_from_steam`` (``{}`` when Steam had
    nothing or the call failed -- logged, not swallowed silently).
    """
    if not game or not steam_app_id:
        return {}
    try:
        from oneirodex.utils.steam_metadata import hydrate_game_from_steam

        with db.session.begin_nested():
            report = hydrate_game_from_steam(game, app_id=steam_app_id, fast=fast)
        if not report:
            logger.warning('Steam hydrate for %r (app %s) returned nothing', getattr(game, 'name', '?'), steam_app_id)
        return report or {}
    except Exception as exc:  # noqa: BLE001 -- a metadata miss must not undo an identification
        logger.warning('Steam hydrate for %r (app %s) failed: %s', getattr(game, 'name', '?'), steam_app_id, exc)
        return {}


def _hydrate_steam_content(game, steam_app_id) -> None:
    """Pull full store content (summary, genres, dev/publisher, release, modes).

    The storesearch hit that identified the title carries no description and no
    taxonomy, so without this a Stage D game lands with every box empty.

    A Steam App ID gets the direct ``appdetails`` path, which is the richest
    source we have. Everything else — a GOG-identified title, or a console ROM
    that never touched a PC store — falls through to the multi-source cascade,
    which used to be skipped entirely: this function returned early without an
    App ID, so those titles got no enrichment at all.

    Failures are swallowed on purpose — a metadata miss must not undo an
    identification.
    """
    if not game:
        return

    try:
        if steam_app_id:
            hydrate_steam_for_game(game, steam_app_id)
            # Steam answered on the fields it covers; anything still empty is
            # worth one more pass through the other sources.
            from oneirodex.utils.secondary_scrapers import missing_core_fields

            if not missing_core_fields({
                'summary': getattr(game, 'summary', None),
                'genres': list(getattr(game, 'genres', []) or []),
                'developer': getattr(game, 'developer_id', None),
            }):
                return

        from oneirodex.utils.metadata_cascade import hydrate_game_from_cascade

        # With an App ID we already pulled Steam's own appdetails above, which
        # is strictly richer than what the cascade's name search would return.
        hydrate_game_from_cascade(game, skip=('steam',) if steam_app_id else ())
    except Exception as exc:  # noqa: BLE001
        logger.warning('Content hydrate skipped for %r: %s', getattr(game, 'name', '?'), exc)
