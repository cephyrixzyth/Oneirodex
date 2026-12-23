"""Disc bundles carry only the tracks their own descriptor names."""
import zipfile

from oneirodex.utils.rom_archive import bundle_playable_rom_zip


def _names(zip_path):
    with zipfile.ZipFile(zip_path) as archive:
        return sorted(archive.namelist())


def test_cue_bundle_leaves_out_other_games_in_a_flat_folder(tmp_path):
    folder = tmp_path / 'psx'
    folder.mkdir()
    (folder / 'Alpha.cue').write_text(
        'FILE "Alpha (Track 1).bin" BINARY\n  TRACK 01 MODE2/2352\n'
        'FILE "Alpha (Track 2).bin" BINARY\n  TRACK 02 AUDIO\n',
    )
    (folder / 'Alpha (Track 1).bin').write_bytes(b'a1')
    (folder / 'Alpha (Track 2).bin').write_bytes(b'a2')
    (folder / 'Beta.cue').write_text('FILE "Beta.bin" BINARY\n  TRACK 01 MODE2/2352\n')
    (folder / 'Beta.bin').write_bytes(b'b' * 64)
    (folder / 'Gamma.iso').write_bytes(b'g' * 64)

    zip_path, filename = bundle_playable_rom_zip(str(folder / 'Alpha.cue'), str(tmp_path / 'cache'))

    assert filename == 'play.zip'
    assert _names(zip_path) == ['Alpha (Track 1).bin', 'Alpha (Track 2).bin', 'Alpha.cue']


def test_cue_bundle_matches_track_names_without_regard_to_case(tmp_path):
    folder = tmp_path / 'disc'
    folder.mkdir()
    (folder / 'Game.cue').write_text('FILE "GAME.BIN" BINARY\n  TRACK 01 MODE1/2352\n')
    (folder / 'game.bin').write_bytes(b'x')
    (folder / 'other.bin').write_bytes(b'y')

    zip_path, _ = bundle_playable_rom_zip(str(folder / 'Game.cue'), str(tmp_path / 'cache'))

    assert _names(zip_path) == ['Game.cue', 'game.bin']


def test_clonecd_bundle_keeps_only_its_own_image(tmp_path):
    folder = tmp_path / 'saturn'
    folder.mkdir()
    (folder / 'One.ccd').write_text('[CloneCD]\n')
    (folder / 'One.img').write_bytes(b'1')
    (folder / 'One.sub').write_bytes(b's')
    (folder / 'Two.img').write_bytes(b'2' * 32)

    zip_path, _ = bundle_playable_rom_zip(str(folder / 'One.ccd'), str(tmp_path / 'cache'))

    assert _names(zip_path) == ['One.ccd', 'One.img', 'One.sub']
