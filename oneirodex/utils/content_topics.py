"""What a game contains that somebody may want to know beforehand.

The words come from the rating boards (through IGDB) and from Steam. Boards
word the same thing in dozens of ways, so they are sorted into a few topics.
"""
from __future__ import annotations

TOPICS = {
    'violence': 'Violence',
    'blood': 'Blood and gore',
    'fear': 'Horror and fear',
    'sex': 'Nudity and sexual content',
    'language': 'Strong language',
    'drugs': 'Alcohol, tobacco and drugs',
    'gambling': 'Gambling',
    'discrimination': 'Discrimination',
    'online': 'Contact with strangers online',
    'purchases': 'Purchases in the game',
}
#: Parts of the boards' own words. First match wins, so "blood" comes before "violence".
_WORDS = (
    ('purchases', ('purchase', 'loot box', 'random item')),
    ('gambling', ('gambl',)),
    ('blood', ('blood', 'gore', 'dismember', 'mutilat')),
    ('sex', ('sex', 'nud', 'suggestive', 'erotic', 'romance')),
    ('fear', ('horror', 'fear', 'scary', 'frighten', 'disturbing')),
    ('discrimination', ('discriminat', 'racis')),
    ('language', ('language', 'lyric', 'swear', 'profan', 'crude humor', 'mature humor')),
    ('drugs', ('drug', 'alcohol', 'tobacco', 'smok', 'drinking', 'substance')),
    ('online', ('online', 'users interact', 'chat', 'shares location', 'unrestricted internet')),
    ('violence', ('violen', 'weapon', 'crime', 'killing')),
)
#: Steam's content descriptor ids; 5 is "general mature content", which says nothing more.
_STEAM = {1: 'sex', 2: 'violence', 3: 'sex', 4: 'sex'}


def topic_of(text) -> str | None:
    text = str(text or '').lower()
    return next((topic for topic, words in _WORDS if any(word in text for word in words)), None)


def from_igdb(rows) -> list[str]:
    found = {
        topic_of(item.get('description'))
        for row in rows or [] if isinstance(row, dict)
        for item in row.get('rating_content_descriptions') or [] if isinstance(item, dict)
    }
    return sorted(found - {None})


def from_steam(descriptors) -> list[str]:
    ids = descriptors.get('ids') if isinstance(descriptors, dict) else None
    return sorted({_STEAM[item] for item in ids or [] if item in _STEAM})


def add_topics(game, topics) -> None:
    """Sources add to each other: one naming nothing does not take back what another said."""
    merged = sorted({*(game.content_topics or []), *topics})
    if game.content_topics is None or merged != game.content_topics:
        game.content_topics = merged


def clean(topics) -> list[str]:
    if not isinstance(topics, list) or not all(isinstance(topic, str) and topic in TOPICS for topic in topics):
        raise ValueError(f'Choose from: {", ".join(TOPICS)}')
    return [topic for topic in TOPICS if topic in topics]
