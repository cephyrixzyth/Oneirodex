"""Generated covers replace generated covers, and leave chosen ones alone."""
from uuid import uuid4

import pytest

from oneirodex.models import Game, Image, Library
from oneirodex.platform import LibraryPlatform
from oneirodex.utils import ai_artwork


def _game(db_session):
    tag = uuid4().hex[:8]
    library = Library(name=f'PC {tag}', platform=LibraryPlatform.PCWIN, display_order=1)
    db_session.add(library)
    db_session.commit()
    game = Game(uuid=str(uuid4()), name=f'Art probe {tag}', library_uuid=library.uuid,
                full_disk_path=f'/test/art/{tag}')
    db_session.add(game)
    db_session.commit()
    return game


@pytest.fixture
def generator(monkeypatch):
    calls = []
    monkeypatch.setattr(ai_artwork, 'generate_cover_bytes', lambda **_kw: calls.append(1) or b'png')
    monkeypatch.setattr(ai_artwork, 'artwork_engine', lambda _config: 'a1111')
    return calls


def test_a_second_generation_replaces_the_first_and_its_file(db_session, tmp_path, app, generator):
    game = _game(db_session)
    config = {'IMAGE_SAVE_PATH': str(tmp_path)}

    first = ai_artwork.generate_and_store_cover(game.uuid, config=config)
    second = ai_artwork.generate_and_store_cover(game.uuid, config=config)

    rows = db_session.query(Image).filter_by(game_uuid=game.uuid, image_type='cover').all()
    assert [row.url for row in rows] == [second['filename']]
    assert sorted(path.name for path in tmp_path.iterdir()) == [second['filename']]
    assert first['filename'] != second['filename']


def test_a_chosen_cover_is_kept_and_nothing_is_generated(db_session, tmp_path, app, generator):
    game = _game(db_session)
    db_session.add(Image(game_uuid=game.uuid, image_type='cover', url='picked.jpg', is_downloaded=True))
    db_session.commit()

    with pytest.raises(ValueError, match='chosen by hand'):
        ai_artwork.generate_and_store_cover(game.uuid, config={'IMAGE_SAVE_PATH': str(tmp_path)})

    assert generator == []
    assert list(tmp_path.iterdir()) == []
