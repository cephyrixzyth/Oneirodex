from oneirodex.utils.disk_rename import new_game_root


def test_flat_library_places_new_game_at_root(tmp_path):
    (tmp_path / 'Existing Game').mkdir()
    assert new_game_root(tmp_path, 'Aliens Fireteam Elite 2') == tmp_path / 'Aliens Fireteam Elite 2'


def test_letter_bucket_library_places_new_game_in_its_bucket(tmp_path):
    (tmp_path / '_a').mkdir()
    (tmp_path / '_b').mkdir()
    assert new_game_root(tmp_path, 'Aliens Fireteam Elite 2') == tmp_path / '_a' / 'Aliens Fireteam Elite 2'


def test_scan_depth_two_creates_the_bucket_when_none_exist(tmp_path):
    assert new_game_root(tmp_path, 'Zork', scan_depth=2) == tmp_path / '_z' / 'Zork'


def test_existing_bucket_spelling_is_reused(tmp_path):
    (tmp_path / '_A').mkdir()
    assert new_game_root(tmp_path, 'aliens', scan_depth=2) == tmp_path / '_A' / 'aliens'


def test_titles_starting_with_digits_use_the_hash_bucket(tmp_path):
    (tmp_path / '_#').mkdir()
    assert new_game_root(tmp_path, '7 Days to Die') == tmp_path / '_#' / '7 Days to Die'


def test_place_update_creates_new_game_folder_inside_letter_bucket(app, db_session, tmp_path):
    """Placing an update for a game with no folder yet follows the library's bucket layout."""
    from oneirodex.models import Library, UnmatchedFolder
    from oneirodex.platform import LibraryPlatform
    from oneirodex.runtime_native.scan_unmatched_mutations import ScanUnmatchedMutationData

    root = tmp_path / '_PC'
    (root / '_a').mkdir(parents=True)
    (root / '_b').mkdir()
    source = root / 'Aliens Fireteam Elite 2 Update v1.2'
    source.mkdir()
    (source / 'patch.bin').write_bytes(b'update')
    library = Library(name='PC bucket test', platform=LibraryPlatform.PCWIN, last_scan_folder=str(root))
    db_session.add(library)
    db_session.commit()
    folder = UnmatchedFolder(folder_path=str(source), status='Unmatched', library_uuid=library.uuid)
    db_session.add(folder)
    db_session.commit()

    previous = {key: app.config.get(key) for key in ('DATA_FOLDER_GAMES', 'BASE_FOLDER_POSIX', 'BASE_FOLDER_WINDOWS')}
    app.config.update(DATA_FOLDER_GAMES=str(tmp_path), BASE_FOLDER_POSIX=str(tmp_path), BASE_FOLDER_WINDOWS=str(tmp_path))
    try:
        result = ScanUnmatchedMutationData().place_update(app, folder.id, 'Aliens Fireteam Elite 2')
    finally:
        app.config.update(previous)

    game_root = root / '_a' / 'Aliens Fireteam Elite 2'
    assert result['created_game_root'] is True
    assert result['game_root_relative'] == '_a/Aliens Fireteam Elite 2'
    assert (game_root / 'updates' / source.name / 'patch.bin').read_bytes() == b'update'
    assert not (root / 'Aliens Fireteam Elite 2').exists()
    assert not source.exists()


def test_place_update_accepts_a_scene_dotted_package_and_derives_the_game(app, db_session, tmp_path):
    """A dotted scene name is recognized, and an empty name falls back to the game it updates."""
    from oneirodex.models import Library, UnmatchedFolder
    from oneirodex.platform import LibraryPlatform
    from oneirodex.runtime_native.scan_unmatched_mutations import ScanUnmatchedMutationData
    from oneirodex.utils.scan_unmatched_rows import _unmatched_list_row

    root = tmp_path / '_PC'
    (root / '_a').mkdir(parents=True)
    source = root / 'Aliens.Fireteam.Elite.2.Update.v1.2-GRP'
    source.mkdir()
    (source / 'patch.bin').write_bytes(b'update')
    library = Library(name='PC scene test', platform=LibraryPlatform.PCWIN, last_scan_folder=str(root))
    db_session.add(library)
    db_session.commit()
    folder = UnmatchedFolder(folder_path=str(source), status='Unmatched', library_uuid=library.uuid)
    db_session.add(folder)
    db_session.commit()

    row = _unmatched_list_row(folder, library.name, None, app=app)
    assert row['is_bare_update_package'] is True
    assert row['suggested_search_name'] == 'Aliens Fireteam Elite 2'

    previous = {key: app.config.get(key) for key in ('DATA_FOLDER_GAMES', 'BASE_FOLDER_POSIX', 'BASE_FOLDER_WINDOWS')}
    app.config.update(DATA_FOLDER_GAMES=str(tmp_path), BASE_FOLDER_POSIX=str(tmp_path), BASE_FOLDER_WINDOWS=str(tmp_path))
    try:
        result = ScanUnmatchedMutationData().place_update(app, folder.id, '')
    finally:
        app.config.update(previous)

    game_root = root / '_a' / 'Aliens Fireteam Elite 2'
    assert result['game_root_relative'] == '_a/Aliens Fireteam Elite 2'
    assert (game_root / 'updates' / source.name / 'patch.bin').read_bytes() == b'update'
