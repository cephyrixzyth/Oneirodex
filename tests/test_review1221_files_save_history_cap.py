"""A slot keeps a bounded history, so autosaves cannot fill the member quota."""
from io import BytesIO
from pathlib import Path
from uuid import uuid4

from oneirodex.models import EmulatorSaveGeneration, Game, Library, User
from oneirodex.platform import LibraryPlatform
from oneirodex.utils.emulator_saves import MAX_GENERATIONS_PER_SLOT, audit_save_storage, store_save


def _member_and_game(db_session):
    tag = uuid4().hex[:8]
    user = User(
        name=f'cap-{tag}', email=f'cap-{tag}@example.com', password_hash='unused',
        role='user', user_id=str(uuid4()), state=True,
    )
    user.set_password('password123')
    library = Library(name=f'NES {tag}', platform=LibraryPlatform.NES, display_order=1)
    db_session.add_all([user, library])
    db_session.commit()
    game = Game(
        uuid=str(uuid4()), name=f'Cap probe {tag}', library_uuid=library.uuid,
        full_disk_path=f'/test/saves/{tag}.nes',
    )
    db_session.add(game)
    db_session.commit()
    return user, game


def test_history_beyond_the_cap_is_dropped_with_its_bytes(db_session, tmp_path, app):
    app.config['EMULATOR_SAVES_PATH'] = str(tmp_path)
    app.config['ENABLE_EMULATOR_SAVE_SYNC'] = True
    user, game = _member_and_game(db_session)
    writes = MAX_GENERATIONS_PER_SLOT + 4
    paths = []

    for revision in range(writes):
        stream = BytesIO(f'state-{revision}'.encode())
        stream.filename = f'gen-{revision}.state'
        active = store_save(
            user_id=user.id, game_uuid=game.uuid, slot_name='auto',
            file_storage=stream, expected_revision=revision,
        )
        paths.append(active.storage_path)

    history = db_session.query(EmulatorSaveGeneration).filter_by(save_id=active.id).all()
    kept = paths[-(MAX_GENERATIONS_PER_SLOT + 1):-1]
    assert {item.storage_path for item in history} == set(kept)
    assert all(Path(path).is_file() for path in kept)
    assert not any(Path(path).exists() for path in paths[:-(MAX_GENERATIONS_PER_SLOT + 1)])
    audit = audit_save_storage(db_session, tmp_path)
    assert audit['referenced_files'] == MAX_GENERATIONS_PER_SLOT + 1
    assert audit['unreferenced_files'] == 0
