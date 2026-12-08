"""Rebrand generated game artwork in bounded, resumable batches."""
from functools import partial
from pathlib import Path
from uuid import uuid4

from anyio import to_thread
from sqlalchemy import and_, or_, select, update

from oneirodex.models import Game, Image, Library
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.cover_art_studio import BRAND_ARTWORK_ENGINE, render_cover_art

_BATCH_SIZE = 12
_LEGACY_STUDIO_PREFIX = '_cover_studio_'
_WIDE_KINDS = {'screenshot', 'hero', 'fanart'}
_SQUARE_KINDS = {'cart', 'disc', 'logo'}


def _write_rebranded_image(destination, kind, title, system, composition):
    if kind in _WIDE_KINDS:
        width, height, variant = 960, 540, 'wide'
    elif kind in _SQUARE_KINDS:
        width, height, variant = 512, 512, 'square'
    else:
        width, height, variant = 512, 768, 'tile'
    artwork = render_cover_art(
        width, height, title=title, system=system, composition=composition, variant=variant,
    )
    with destination.open('xb') as output:
        artwork.save(output, 'WEBP', quality=88)


def _remove_replaced_file(root, previous_url):
    """Delete the file a rebranded row stopped using, when nothing else points at it."""
    name = str(previous_url or '')
    if not name or name != Path(name).name or name in ('.', '..'):
        return
    if db.session.scalar(select(Image.id).where(Image.url == name).limit(1)) is not None:
        return
    try:
        (root / name).unlink(missing_ok=True)
    except OSError:
        pass


async def regenerate_batch(app, after, composition, limiter):
    rows = db.session.execute(
        select(Image.id, Image.game_uuid, Image.image_type, Image.url,
               Game.name, Library.platform)
        .join(Game, Image.game_uuid == Game.uuid)
        .outerjoin(Library, Game.library_uuid == Library.uuid)
        .where(
            Image.id > after,
            or_(and_(
                Image.is_generated.is_(True),
                # Only Oneirodex title art: AI artwork records its engine here and
                # customized Art Studio covers record CUSTOM_ARTWORK_ENGINE.
                or_(Image.generated_by.is_(None), Image.generated_by == BRAND_ARTWORK_ENGINE),
            ), and_(
                Image.is_generated.isnot(True),
                Image.image_type == 'cover',
                or_(Image.download_url.is_(None), Image.download_url == ''),
                Image.url.contains(_LEGACY_STUDIO_PREFIX, autoescape=True),
            )),
        )
        .order_by(Image.id)
        .limit(_BATCH_SIZE + 1)
    ).all()
    root = Path(app.config['IMAGE_SAVE_PATH']).resolve()
    root.mkdir(parents=True, exist_ok=True)
    applied = failed = 0
    for image_id, game_uuid, kind, previous_url, name, platform in rows[:_BATCH_SIZE]:
        filename = f'{uuid4().hex}_studio.webp'
        destination = root / filename
        try:
            await to_thread.run_sync(partial(
                _write_rebranded_image, destination, kind, name,
                platform.name if platform else None, composition,
            ), limiter=limiter)
            result = db.session.execute(
                update(Image).where(Image.id == image_id, Image.url == previous_url).values(
                    url=filename, is_downloaded=True, download_url=None,
                    is_generated=True, generated_by=BRAND_ARTWORK_ENGINE, last_error=None,
                ),
            )
            if result.rowcount != 1:
                raise LookupError('Artwork changed during regeneration')
            db.session.commit()
            applied += 1
            _remove_replaced_file(root, previous_url)
        except Exception as exc:
            db.session.rollback()
            # Another request may have replaced the row while the image was rendering.
            # Keep the old files and delete only our unpublished output.
            saved_url = db.session.scalar(select(Image.url).where(Image.id == image_id))
            if saved_url == filename:
                applied += 1
            else:
                destination.unlink(missing_ok=True)
                failed += 1
            app.logger.warning('Generated artwork refresh failed for row %s: %s', image_id, type(exc).__name__)
    return {
        'applied': applied, 'failed': failed,
        'next_after': rows[_BATCH_SIZE - 1][0] if len(rows) > _BATCH_SIZE else None,
    }
