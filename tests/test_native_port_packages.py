"""RECOMP-01 phase 2: port builds placed in a Ports/<slug>/ folder beside the ROMs."""

import os
from types import SimpleNamespace

import pytest

from oneirodex.utils import native_port_packages as packages
from oneirodex.utils.game_versions import resolve_version_file
from oneirodex.utils.native_ports import native_ports_for

MM = "The Legend of Zelda: Majora's Mask"


def _game(rom_path, name=MM, platform='N64'):
    library = SimpleNamespace(platform=SimpleNamespace(name=platform))
    return SimpleNamespace(
        uuid='', name=name, library=library, full_disk_path=str(rom_path),
        file_md5=None, file_sha1=None, file_crc=None,
    )


def _touch(path, size=4, mtime=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b'x' * size)
    if mtime is not None:
        os.utime(path, (mtime, mtime))
    return path


@pytest.mark.parametrize('name, expected', [
    ('Zelda64Recompiled-1.2.0-Windows.zip', 'windows'),
    ('Zelda64Recompiled-1.2.0-Linux-x64.zip', 'linux'),
    ('Zelda64Recompiled-AppImage.zip', 'linux'),
    ('Zelda64Recompiled-macOS.zip', 'macos'),
    ('Zelda64Recompiled-1.2.0.zip', None),
    ('Zelda64Recompiled-windows-linux.zip', None),
    ('Darwinia-windows.zip', 'windows'),
])
def test_archive_os_reads_the_file_name(name, expected):
    assert packages.archive_os(name) == expected


def test_nearest_ports_folder_wins_and_newest_build_per_system(tmp_path):
    rom = _touch(tmp_path / 'n64' / 'Majora' / 'majora.z64')
    _touch(tmp_path / 'Ports' / 'zelda64recomp' / 'Old-Windows.zip')
    _touch(tmp_path / 'n64' / 'Ports' / 'zelda64recomp' / 'Z-1.0-Windows.zip', mtime=1_000)
    _touch(tmp_path / 'n64' / 'Ports' / 'zelda64recomp' / 'Z-1.1-Windows.zip', size=9, mtime=2_000)
    _touch(tmp_path / 'n64' / 'Ports' / 'zelda64recomp' / 'Z-1.1-Linux.zip')
    _touch(tmp_path / 'n64' / 'Ports' / 'zelda64recomp' / 'readme.txt')
    found = packages.port_packages(str(rom), 'zelda64recomp')
    assert [(p['os'], p['filename'], p['size']) for p in found] == [
        ('windows', 'Z-1.1-Windows.zip', 9),
        ('linux', 'Z-1.1-Linux.zip', 4),
    ]


def test_ports_folder_beyond_three_parents_is_not_searched(tmp_path):
    rom = _touch(tmp_path / 'a' / 'b' / 'c' / 'd' / 'game.z64')
    _touch(tmp_path / 'Ports' / 'zelda64recomp' / 'Z-Windows.zip')
    assert packages.port_packages(str(rom), 'zelda64recomp') == []
    _touch(tmp_path / 'a' / 'Ports' / 'zelda64recomp' / 'Z-Windows.zip')
    assert [p['os'] for p in packages.port_packages(str(rom), 'zelda64recomp')] == ['windows']


def test_bad_slug_never_builds_a_path(tmp_path):
    assert packages.port_packages(str(tmp_path), '../etc') == []
    assert packages.port_packages(str(tmp_path), '') == []


def test_details_list_packages_without_server_paths(tmp_path):
    rom = _touch(tmp_path / 'n64' / 'majora.z64')
    _touch(tmp_path / 'n64' / 'Ports' / 'zelda64recomp' / 'Z-Linux.zip')
    [port] = native_ports_for(_game(rom))
    assert port['packages'] == [{'os': 'linux', 'filename': 'Z-Linux.zip', 'size': 4}]
    [bare] = native_ports_for(_game(rom), with_packages=False)
    assert 'packages' not in bare


@pytest.mark.parametrize('value', [None, 'zelda64recomp', 'zelda64recomp:amiga', '../x:linux'])
def test_port_version_must_name_slug_and_system(value):
    with pytest.raises(ValueError):
        packages.parse_port_version(value)


def test_port_download_resolves_only_for_a_port_the_game_shows(tmp_path):
    rom = _touch(tmp_path / 'n64' / 'majora.z64')
    archive = _touch(tmp_path / 'n64' / 'Ports' / 'zelda64recomp' / 'Z-Windows.zip')
    location, hint, version = resolve_version_file(
        _game(rom), kind='port', version_uuid='zelda64recomp:windows',
    )
    assert location == hint == str(archive)
    assert version == 'zelda64recomp:windows'
    with pytest.raises(LookupError, match='No port build'):
        resolve_version_file(_game(rom), kind='port', version_uuid='zelda64recomp:macos')
    # Star Fox's port does not apply to Majora's Mask, even with a build present.
    _touch(tmp_path / 'n64' / 'Ports' / 'starfox64recomp' / 'S-Windows.zip')
    with pytest.raises(LookupError, match='does not apply'):
        resolve_version_file(_game(rom), kind='port', version_uuid='starfox64recomp:windows')
    with pytest.raises(ValueError):
        resolve_version_file(_game(rom), kind='port', version_uuid=None)
