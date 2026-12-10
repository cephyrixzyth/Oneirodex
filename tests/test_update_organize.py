"""Read-only Organize updates plan (docs/dev/update-organization.md, phase 1)."""
import os
from unittest import mock

import pytest

from oneirodex.utils import update_organize as plan
from oneirodex.utils.update_organize import FolderRow, GameRow


def _games(*names):
    return [GameRow(f'g{i}', name, None) for i, name in enumerate(names)]


@pytest.mark.parametrize('title, names, expected', [
    ('Grim Dawn', ['Grim Dawn', 'Grim Fandango'], plan.UNAMBIGUOUS),
    ('Aliens Fireteam Elite', ['Aliens: Fireteam Elite'], plan.UNAMBIGUOUS),
    ('Ratchet and Clank', ['Ratchet & Clank'], plan.UNAMBIGUOUS),
    ('Witcher 3', ['The Witcher 3'], plan.UNAMBIGUOUS),
    ('Alan Wake 2', ['Alan Wake'], plan.AMBIGUOUS),
    ('Alan Wake', ['Alan Wake 2'], plan.AMBIGUOUS),
    ('Dishonored GOTY', ['Dishonored'], plan.AMBIGUOUS),
    ('Hades', ['Hades', 'HADES'], plan.AMBIGUOUS),
    ('Beast of Reincarnaton', ['Beast of Reincarnation'], plan.AMBIGUOUS),
    ('Brand New Game', ['Grim Dawn'], plan.NEW_GAME),
    ('', ['Grim Dawn'], plan.AMBIGUOUS),
])
def test_classify(title, names, expected):
    assert plan.classify(title, _games(*names), pc_library=True)['class'] == expected


def test_console_update_in_pc_library_is_ambiguous():
    result = plan.classify('Hades', _games('Hades'), pc_library=True, raw_name='Hades.Update.v1.2.NSW-GRP')
    assert result['class'] == plan.AMBIGUOUS
    assert 'console' in result['reason']


@pytest.fixture
def library(tmp_path):
    root = tmp_path / 'library'
    (root / 'Grim Dawn').mkdir(parents=True)
    (root / 'incoming').mkdir()
    return root


def _plan(root, folders, games, **kwargs):
    with mock.patch.object(plan, 'mount_read_only', return_value=kwargs.pop('read_only', False)):
        return plan.build_library_plan(
            library_root=root, scan_depth=kwargs.pop('scan_depth', 1), update_folder_name='updates',
            folders=folders, games=games, allowed_bases=[str(root)], **kwargs,
        )


def _update(root, name, parent='incoming'):
    path = root / parent / name
    path.mkdir(parents=True)
    return FolderRow(name, str(path))


def test_exact_match_plans_move_into_game_updates(library):
    folder = _update(library, 'Grim Dawn Update v1.2.3')
    game = GameRow('g1', 'Grim Dawn', str(library / 'Grim Dawn'))
    before = sorted(p.relative_to(library).as_posix() for p in library.rglob('*'))

    result = _plan(library, [folder], [game])

    item = result['items'][0]
    assert item['class'] == plan.UNAMBIGUOUS and item['blocked'] is None
    assert item['game_uuid'] == 'g1'
    assert item['destination_relative'] == 'Grim Dawn/updates/Grim Dawn Update v1.2.3'
    assert item['source_relative'] == 'incoming/Grim Dawn Update v1.2.3'
    assert sorted(p.relative_to(library).as_posix() for p in library.rglob('*')) == before
    assert plan.plan_counts(result['items'])['ready'] == 1


def test_no_paths_in_plan_are_absolute(library):
    folder = _update(library, 'Grim Dawn Update v1.2.3')
    result = _plan(library, [folder], [GameRow('g1', 'Grim Dawn', str(library / 'Grim Dawn'))])
    text = repr(result)
    assert str(library) not in text and str(library).replace('\\', '/') not in text


def test_non_update_folders_are_left_out(library):
    folder = _update(library, 'Grim Dawn')
    assert _plan(library, [folder], [])['items'] == []


def test_no_game_plans_new_folder_in_letter_bucket(library):
    (library / '_g').mkdir()
    folder = _update(library, 'Brand New Game Update v1.0.1')
    item = _plan(library, [folder], [], scan_depth=2)['items'][0]
    assert item['class'] == plan.NEW_GAME and item['blocked'] is None
    assert item['creates_game_folder'] is True
    assert item['new_game_relative'] == '_b/Brand New Game'
    assert item['destination_relative'] == '_b/Brand New Game/updates/Brand New Game Update v1.0.1'


def test_new_folder_that_already_exists_is_blocked(library):
    (library / 'brand new game').mkdir()
    folder = _update(library, 'Brand New Game Update v1.0.1')
    item = _plan(library, [folder], [])['items'][0]
    assert item['blocked'] and 'already exists' in item['blocked']


def test_case_insensitive_collision_is_blocked(library):
    (library / 'Grim Dawn' / 'updates' / 'grim dawn update v1.2.3').mkdir(parents=True)
    folder = _update(library, 'Grim Dawn Update v1.2.3')
    item = _plan(library, [folder], [GameRow('g1', 'Grim Dawn', str(library / 'Grim Dawn'))])['items'][0]
    assert 'already there' in item['blocked']


def test_two_updates_with_the_same_destination_are_both_blocked(library):
    first = _update(library, 'Grim Dawn Update v1.2.3', parent='incoming/a')
    second = _update(library, 'Grim Dawn Update v1.2.3', parent='incoming/b')
    game = GameRow('g1', 'Grim Dawn', str(library / 'Grim Dawn'))
    items = _plan(library, [first, second], [game])['items']
    assert all('same destination' in item['blocked'] for item in items)


def test_source_inside_game_root_is_blocked(library):
    folder = _update(library, 'Grim Dawn Update v1.2.3', parent='Grim Dawn/extra')
    item = _plan(library, [folder], [GameRow('g1', 'Grim Dawn', str(library / 'Grim Dawn'))])['items'][0]
    assert 'overlap' in item['blocked']


def test_game_outside_scan_root_is_blocked(library, tmp_path):
    elsewhere = tmp_path / 'elsewhere' / 'Grim Dawn'
    elsewhere.mkdir(parents=True)
    folder = _update(library, 'Grim Dawn Update v1.2.3')
    item = _plan(library, [folder], [GameRow('g1', 'Grim Dawn', str(elsewhere))])['items'][0]
    assert 'outside' in item['blocked']


def test_game_without_folder_is_blocked(library):
    folder = _update(library, 'Grim Dawn Update v1.2.3')
    item = _plan(library, [folder], [GameRow('g1', 'Grim Dawn', None)])['items'][0]
    assert 'no folder' in item['blocked']


@pytest.mark.skipif(os.name == 'nt', reason='symlinks need privileges on Windows')
def test_symlinked_source_component_is_blocked(library, tmp_path):
    real = tmp_path / 'real'
    (real / 'Grim Dawn Update v1.2.3').mkdir(parents=True)
    (library / 'linked').symlink_to(real, target_is_directory=True)
    folder = FolderRow('x', str(library / 'linked' / 'Grim Dawn Update v1.2.3'))
    item = _plan(library, [folder], [GameRow('g1', 'Grim Dawn', str(library / 'Grim Dawn'))])['items'][0]
    assert 'outside' in item['blocked']


def test_read_only_library_blocks_every_move(library):
    folder = _update(library, 'Grim Dawn Update v1.2.3')
    result = _plan(library, [folder], [GameRow('g1', 'Grim Dawn', str(library / 'Grim Dawn'))], read_only=True)
    assert result['read_only'] is True
    assert result['items'][0]['blocked'] == 'The library is mounted read-only'


def test_different_disk_is_blocked(library):
    folder = _update(library, 'Grim Dawn Update v1.2.3')
    with mock.patch.object(plan, '_same_device', return_value=False):
        item = _plan(library, [folder], [GameRow('g1', 'Grim Dawn', str(library / 'Grim Dawn'))])['items'][0]
    assert 'different disks' in item['blocked']


def test_ambiguous_items_get_no_destination(library):
    (library / 'Alan Wake').mkdir()
    folder = _update(library, 'Alan Wake 2 update 1.2.8 - 1.2.10')
    item = _plan(library, [folder], [GameRow('g1', 'Alan Wake', str(library / 'Alan Wake'))])['items'][0]
    assert item['class'] == plan.AMBIGUOUS
    assert item['destination_relative'] is None and item['blocked'] is None


def test_missing_scan_root_is_unavailable(tmp_path):
    result = _plan(tmp_path / 'missing', [], [])
    assert result['available'] is False and result['items'] == []
