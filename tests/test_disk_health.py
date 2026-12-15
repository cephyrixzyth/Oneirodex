"""Disk-level library health (INSP-23): report only, never touches files."""

from uuid import uuid4

import pytest

from oneirodex.models import Game, Library
from oneirodex.platform import LibraryPlatform
from oneirodex.utils.disk_health import disk_health_report, identical_files, loose_files, missing_paths


@pytest.fixture
def rom_lib(db_session, tmp_path):
    root = tmp_path / 'snes'
    (root / '_z').mkdir(parents=True)
    library = Library(name=f'DiskLib_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES,
                      last_scan_folder=str(root))
    db_session.add(library)
    db_session.commit()
    return library, root


def _game(lib, name, **fields):
    return Game(uuid=str(uuid4()), name=name, library_uuid=lib.uuid, **fields)


def test_identical_files_group_by_sha1_then_md5(db_session, rom_lib):
    lib, root = rom_lib
    sha = 'a' * 40
    db_session.add_all([
        _game(lib, 'Alpha (USA)', file_sha1=sha, file_md5='1' * 32),
        _game(lib, 'Alpha (Copy)', file_sha1=sha, file_md5='2' * 32),
        _game(lib, 'Beta', file_md5='b' * 32),
        _game(lib, 'Beta again', file_md5='b' * 32),
        _game(lib, 'Unique', file_sha1='c' * 40),
    ])
    db_session.commit()
    groups = identical_files(lib.uuid)
    kinds = {(group['hash_kind'], len(group['games'])) for group in groups}
    assert kinds == {('sha1', 2), ('md5', 2)}
    assert all(game['name'] != 'Unique' for group in groups for game in group['games'])


def test_loose_files_skip_known_paths_sidecars_and_unsafe_roots(db_session, rom_lib):
    lib, root = rom_lib
    (root / 'Known.sfc').write_bytes(b'x')
    (root / 'Stray.sfc').write_bytes(b'yy')
    (root / 'Known.nfo').write_text('n')
    (root / '_z' / 'Zed.sfc').write_bytes(b'z')
    (root / 'Folder').mkdir()
    (root / 'Folder' / 'inside.sfc').write_bytes(b'i')
    db_session.add(_game(lib, 'Known', full_disk_path=str(root / 'Known.sfc')))
    db_session.commit()

    names = sorted(row['name'] for row in loose_files([str(root.parent)], lib.uuid))
    assert names == ['Stray.sfc', 'Zed.sfc']
    assert loose_files(['/somewhere/else'], lib.uuid) == []
    assert (root / 'Stray.sfc').exists()


def test_missing_paths_and_report_counts(db_session, rom_lib):
    lib, root = rom_lib
    db_session.add_all([
        _game(lib, 'Gone', path_status='missing', full_disk_path=str(root / 'Gone.sfc')),
        _game(lib, 'Here', path_status='ok'),
    ])
    db_session.commit()
    assert [row['name'] for row in missing_paths(lib.uuid)] == ['Gone']
    report = disk_health_report([str(root.parent)], lib.uuid)
    assert report['read_only'] is True
    assert report['counts']['missing_paths'] == 1
