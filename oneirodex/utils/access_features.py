"""Accessibility options a game has, from what its makers declare on Steam."""
from __future__ import annotations

FEATURES = {
    'difficulty': 'Difficulty can be adjusted',
    'untimed': 'Playable without timed input',
    'save_anytime': 'Save at any time',
    'text_size': 'Text size can be changed',
    'subtitles': 'Subtitles',
    'color_alternatives': 'Works without telling colors apart',
    'camera_comfort': 'Camera movement can be reduced',
    'narrated_menus': 'Menus are read aloud',
    'volume_controls': 'Separate volume controls',
    'keyboard_only': 'Playable with the keyboard alone',
    'mouse_only': 'Playable with the mouse alone',
    'touch_only': 'Playable by touch alone',
    'speech_chat': 'Chat between speech and text',
}
_STEAM_WORDS = (
    ('difficulty', 'adjustable difficulty'), ('untimed', 'without timed input'), ('save_anytime', 'save anytime'),
    ('text_size', 'adjustable text size'), ('subtitles', 'subtitle options'),
    ('color_alternatives', 'color alternatives'), ('camera_comfort', 'camera comfort'),
    ('narrated_menus', 'narrated game menus'), ('volume_controls', 'custom volume controls'),
    ('keyboard_only', 'keyboard only'), ('mouse_only', 'mouse only'), ('touch_only', 'touch only'),
    ('speech_chat', 'speech-to-text'), ('speech_chat', 'text-to-speech'),
)


def from_steam(categories) -> list[str]:
    texts = [str(text).lower() for text in categories or []]
    found = {feature for feature, words in _STEAM_WORDS if any(words in text for text in texts)}
    return [feature for feature in FEATURES if feature in found]


def _unasked():
    from oneirodex.models import Game

    return Game.steam_app_id.isnot(None), Game.access_features.is_(None)


def status() -> dict:
    from sqlalchemy import func, select

    from oneirodex.models import Game
    from oneirodex.runtime_native.db_session import native_db as db

    def count(*where):
        return db.session.execute(select(func.count(Game.id)).where(*where)).scalar_one()

    return {'known': count(Game.access_features.isnot(None)), 'unchecked': count(*_unasked())}


def backfill(limit: int) -> dict:
    """Ask Steam about games it knows that were never asked about."""
    from sqlalchemy import select

    from oneirodex.models import Game
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.steam_metadata import hydrate_game_from_steam

    games = db.session.execute(
        select(Game).where(*_unasked()).order_by(Game.id).limit(max(1, min(limit, 100)))).scalars().all()
    checked = failed = 0
    for game in games:
        hydrate_game_from_steam(game)
        if game.access_features is None:
            # Not in the store any more, or Steam did not answer: do not ask again on every press.
            game.access_features = []
            failed += 1
        else:
            checked += 1
        db.session.commit()
    return {'checked': checked, 'failed': failed, 'remaining': status()['unchecked']}
