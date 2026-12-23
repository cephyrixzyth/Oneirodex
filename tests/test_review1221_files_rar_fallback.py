"""A RAR read that dies part-way hands the command-line path a clean folder."""
import sys
import types

from oneirodex.utils import rom_archive
from oneirodex.utils.rom_archive import extract_rom_from_rar


def test_partial_rar_output_is_removed_before_the_cli_fallback(tmp_path, monkeypatch):
    rar_path = tmp_path / 'game.rar'
    rar_path.write_bytes(b'fake rar')
    cache = tmp_path / 'cache'

    class Info:
        filename = 'game.nes'
        file_size = 128

        @staticmethod
        def is_dir():
            return False

    class BrokenStream:
        def __init__(self):
            self.sent = False

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def read(self, _size=-1):
            if self.sent:
                raise RuntimeError('backend stopped decoding')
            self.sent = True
            return b'X' * 40

    class FakeRarFile:
        def __init__(self, *_args, **_kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        @staticmethod
        def infolist():
            return [Info()]

        @staticmethod
        def open(_name):
            return BrokenStream()

    fake_rarfile = types.ModuleType('rarfile')
    fake_rarfile.RarFile = FakeRarFile
    monkeypatch.setitem(sys.modules, 'rarfile', fake_rarfile)
    monkeypatch.setattr(rom_archive, '_configure_rarfile_tools', lambda _module: ['fake'])
    monkeypatch.setattr(rom_archive, 'find_archive_extractors', lambda: {'7z': '/usr/bin/7z'})
    seen = {}

    def fake_cli(_archive, cache_dir, **_kwargs):
        seen['partial_left'] = (cache / 'game.nes').exists()
        return 'from-cli'

    monkeypatch.setattr(rom_archive, '_extract_archive_via_cli', fake_cli)

    assert extract_rom_from_rar(str(rar_path), str(cache)) == 'from-cli'
    assert seen == {'partial_left': False}
