"""Disc serials and Playmatch: two more ways a scan identifies a console game.

A disc image names itself by its serial, which survives compression; Playmatch
maps a ROM's checksums to the IGDB id of that dump.
"""
from __future__ import annotations

import struct
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest

from oneirodex.models import Library, ReferenceSetSerial
from oneirodex.platform import LibraryPlatform
from oneirodex.utils.software_identify import CUSTOM_IGDB_BASE

pytestmark = pytest.mark.integration

HASHES = {'crc': 'aabbccdd', 'md5': '0123456789abcdef0123456789abcdef', 'sha1': 'f' * 40}
PM_ENV = {'ENABLE_PLAYMATCH': 'true', 'PLAYMATCH_IN_TESTS': '1'}

LIBRETRO_DAT = b'''clrmamepro (
	name "Sony - PlayStation"
)

game (
	name "Final Fantasy VII (USA) (Disc 1)"
	region "USA"
	serial "SCUS-94163"
	rom ( name "Final Fantasy VII (USA) (Disc 1).bin" size 747435024 crc 1459CBEF md5 AC5F7B8D8B2A1E6E0D0B6B8E0A6C7B21 sha1 0000000000000000000000000000000000000001 serial "SCUS-94163" )
)
game (
	name "Final Fantasy VII (Europe) (Disc 1)"
	region "Europe"
	serial "SCES-00867"
	rom ( name "Final Fantasy VII (Europe) (Disc 1).bin" size 1 crc 00000002 serial "SCES-00867" )
)
game (
	name "Final Fantasy VII (USA) (Disc 2)"
	serial "SCUS-94164"
	rom ( name "Final Fantasy VII (USA) (Disc 2).bin" size 1 crc 00000003 serial "SCUS-94164" )
)
game (
	name "Demo One (USA)"
	serial "SCUS-94999"
	rom ( name "Demo One (USA).bin" size 1 crc 00000004 )
)
game (
	name "Demo Two (USA)"
	serial "SCUS-94999"
	rom ( name "Demo Two (USA).bin" size 1 crc 00000005 )
)
'''


# --- Reading a serial ------------------------------------------------------


@pytest.mark.parametrize('label, platform, serial', [
    ('Final Fantasy VII (USA) (Disc 1) [SCUS-94163].chd', 'PSX', 'SCUS94163'),
    ('SLUS_005.94', 'PSX', 'SLUS00594'),
    ('God of War [SCUS 97399]', 'PS2', 'SCUS97399'),
    ('BLUS30443 - Demons Souls', 'PS3', 'BLUS30443'),
    ('Persona 4 Golden [PCSE00120]', 'PSVITA', 'PCSE00120'),
    ('Lumines (ULUS-10002).cso', 'PSP', 'ULUS10002'),
    ('Super Smash Bros. Melee [GALE01].rvz', 'NGC', 'GALE01'),
    ('Two codes SLUS-00594 SLUS-00776', 'PSX', None),
    ('Plain Name (USA).chd', 'PSX', None),
    ('Version 12345 build', 'PSX', None),
    ('Super Mario World [GALE01].sfc', 'SNES', None),
])
def test_serial_written_in_a_name(label, platform, serial):
    from oneirodex.utils.disc_serial import serial_from_label

    assert serial_from_label(label, platform) == serial


def _dir_record(name: bytes, lba: int, size: int, *, directory: bool = False) -> bytes:
    body = bytearray(33 + len(name))
    struct.pack_into('<I', body, 2, lba)
    struct.pack_into('<I', body, 10, size)
    body[25] = 0x02 if directory else 0
    body[32] = len(name)
    body[33:] = name
    if len(body) % 2:
        body.append(0)
    body[0] = len(body)
    return bytes(body)


def _iso(files: dict[bytes, bytes], *, raw_mode: int | None = None) -> bytes:
    """A tiny ISO 9660 image: volume descriptor, root directory, one sector per file."""
    sectors = [bytes(2048)] * 16
    volume = bytearray(2048)
    volume[:6] = b'\x01CD001'
    root = b''.join(
        [_dir_record(b'\x00', 17, 2048, directory=True), _dir_record(b'\x01', 17, 2048, directory=True)]
        + [_dir_record(name, 18 + index, len(data)) for index, (name, data) in enumerate(files.items())]
    )
    volume[156:156 + 34] = _dir_record(b'\x00', 17, 2048, directory=True)
    sectors += [bytes(volume), root.ljust(2048, b'\x00')]
    sectors += [data.ljust(2048, b'\x00') for data in files.values()]
    if raw_mode is None:
        return b''.join(sectors)
    header = b'\x00' + b'\xff' * 10 + b'\x00' + b'\x00\x02\x00' + bytes([raw_mode])
    header += bytes(8) if raw_mode == 2 else b''
    return b''.join((header + sector).ljust(2352, b'\x00') for sector in sectors)


def test_a_playstation_disc_names_itself(tmp_path):
    from oneirodex.utils.disc_serial import disc_serial_for, read_disc_serial

    ps2 = tmp_path / 'game.iso'
    ps2.write_bytes(_iso({b'SYSTEM.CNF;1': b'BOOT2 = cdrom0:\\SLUS_200.62;1\r\nVER = 1.00\r\n'}))
    assert read_disc_serial(ps2, 'PS2') == 'SLUS20062'

    # A raw 2352-byte-sector image behind a cue sheet, in a game folder.
    folder = tmp_path / 'Final Fantasy VII (USA) (Disc 1)'
    folder.mkdir()
    (folder / 'ff7.bin').write_bytes(
        _iso({b'SYSTEM.CNF;1': b'BOOT = cdrom:\\SCUS_941.63;1\r\n'}, raw_mode=2),
    )
    (folder / 'ff7.cue').write_text('FILE "ff7.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n')
    assert read_disc_serial(folder, 'PSX') == 'SCUS94163'
    assert read_disc_serial(folder / 'ff7.cue', 'PSX') == 'SCUS94163'

    # An early disc with no SYSTEM.CNF: the boot file is the serial.
    early = tmp_path / 'early.bin'
    early.write_bytes(_iso({b'SLPS_000.01;1': b'exe'}, raw_mode=1))
    assert read_disc_serial(early, 'PSX') == 'SLPS00001'

    umd = tmp_path / 'lumines.iso'
    umd.write_bytes(_iso({b'UMD_DATA.BIN;1': b'ULUS-10002|0001|0001|G'}))
    assert read_disc_serial(umd, 'PSP') == 'ULUS10002'

    # Not a disc, a cue that points outside its folder, a system without serials.
    junk = tmp_path / 'junk.iso'
    junk.write_bytes(b'\x00' * 40000)
    assert read_disc_serial(junk, 'PS2') is None
    (tmp_path / 'escape.cue').write_text('FILE "../game.iso" BINARY\n')
    assert read_disc_serial(tmp_path / 'escape.cue', 'PS2') is None
    assert read_disc_serial(ps2, 'SNES') is None
    # The image wins over the name; the name is the fallback.
    named = tmp_path / 'Other [SLUS-99999].iso'
    named.write_bytes(ps2.read_bytes())
    assert disc_serial_for(named, 'PS2') == 'SLUS20062'
    chd = tmp_path / 'Game [SLUS-00594].chd'
    chd.write_bytes(b'MComprHD')
    assert disc_serial_for(chd, 'PSX') == 'SLUS00594'


@pytest.mark.parametrize('suffix, offset', [('.iso', 0), ('.rvz', 0x58), ('.wbfs', 0x200), ('.ciso', 0x8000)])
def test_a_gamecube_or_wii_disc_names_itself(tmp_path, suffix, offset):
    from oneirodex.utils.disc_serial import read_disc_serial

    gamecube = bytearray(0x20)
    gamecube[:6] = b'GALE01'
    gamecube[0x1c:0x20] = b'\xc2\x33\x9f\x3d'
    image = tmp_path / f'melee{suffix}'
    image.write_bytes(bytes(offset) + bytes(gamecube) + bytes(64))
    assert read_disc_serial(image, 'NGC') == 'GALE01'

    wii = bytearray(0x20)
    wii[:6] = b'RMGE01'
    wii[0x18:0x1c] = b'\x5d\x1c\x9e\xa3'
    image.write_bytes(bytes(offset) + bytes(wii) + bytes(64))
    assert read_disc_serial(image, 'WII') == 'RMGE01'

    # Six plausible characters with no disc magic are not an id.
    image.write_bytes(bytes(offset) + b'GALE01' + bytes(64))
    assert read_disc_serial(image, 'NGC') is None


# --- Serials in reference DATs --------------------------------------------


def test_a_dat_keeps_every_serial_it_lists():
    from oneirodex.utils.set_completion import parse_dat_serials

    rows = parse_dat_serials(LIBRETRO_DAT)
    assert {row['serial'] for row in rows} == {'SCUS94163', 'SCES00867', 'SCUS94164', 'SCUS94999'}
    xml = (
        '<datafile><game name="Pokemon FireRed (USA)"><rom name="a.gba" crc="1" serial="BPRE"/></game>'
        '<game name="Two Serials (USA)"><serial>SLUS-00001, SLUS-00002</serial><rom name="b.bin" crc="2"/></game>'
        '</datafile>'
    )
    assert [row['serial'] for row in parse_dat_serials(xml)] == ['BPRE', 'SLUS00001', 'SLUS00002']
    assert parse_dat_serials('<not xml') == []


@pytest.fixture
def psx_library(db_session):
    from oneirodex.models import ReferenceSet
    from oneirodex.utils.set_completion import upsert_reference_set

    lib = Library(name=f'PSX_{uuid4().hex[:6]}', platform=LibraryPlatform.PSX)
    db_session.add(lib)
    db_session.commit()
    ref = upsert_reference_set(library_platform='PSX', region='USA', source='redump', dat_bytes=LIBRETRO_DAT)
    yield lib
    db_session.rollback()
    stale = db_session.get(ReferenceSet, ref.id)
    if stale is not None:
        db_session.delete(stale)
        db_session.commit()


def test_a_serial_names_one_title_or_none(app, db_session, psx_library):
    from oneirodex.utils.set_completion import lookup_unique_dat_serial_hit

    assert db_session.query(ReferenceSetSerial).count() >= 5
    hit = lookup_unique_dat_serial_hit(library_platform='PSX', serial='SCES-00867')
    assert hit['name'] == 'Final Fantasy VII (Europe) (Disc 1)' and hit['match_method'] == 'serial'
    # Two different titles under one serial: no answer.
    assert lookup_unique_dat_serial_hit(library_platform='PSX', serial='SCUS-94999') is None
    assert lookup_unique_dat_serial_hit(library_platform='PSX', serial='SLUS-00000') is None
    assert lookup_unique_dat_serial_hit(library_platform='PS2', serial='SCES-00867') is None
    assert lookup_unique_dat_serial_hit(library_platform='PCWIN', serial='SCES-00867') is None


def test_a_compressed_disc_is_identified_by_its_serial(app, db_session, psx_library, tmp_path):
    from oneirodex.utils.set_completion import try_dat_hash_identify

    disc = tmp_path / 'ff7 disc two [SCUS-94164].chd'
    disc.write_bytes(b'MComprHD' + b'\x01' * 64)
    game = try_dat_hash_identify(
        full_disk_path=str(disc), library_uuid=psx_library.uuid, library_platform='PSX',
    )
    db_session.commit()

    assert game is not None and game.igdb_id >= CUSTOM_IGDB_BASE
    assert game.name == 'Final Fantasy VII (USA) (Disc 2)'
    assert 'disc serial SCUS94164' in game.summary
    assert game.file_md5

    unknown = tmp_path / 'mystery [SLUS-00000].chd'
    unknown.write_bytes(b'MComprHD' + b'\x02' * 64)
    assert try_dat_hash_identify(
        full_disk_path=str(unknown), library_uuid=psx_library.uuid, library_platform='PSX',
    ) is None


def test_screenscraper_serial_answer_counts_only_when_a_listed_dump_has_it(app):
    from oneirodex.utils.providers import screenscraper

    env = {'SCREENSCRAPER_DEV_ID': 'dev', 'SCREENSCRAPER_DEV_PASSWORD': 'pw', 'SCREENSCRAPER_IN_TESTS': '1'}
    game = {
        'id': '55', 'noms': [{'region': 'us', 'text': 'Castlevania: Symphony of the Night'}],
        'roms': [{'romcrc': '11111111', 'romserial': 'SLUS-00067'}],
    }
    response = MagicMock(status_code=200)
    response.json.return_value = {'response': {'jeu': game}}
    with patch.dict('os.environ', env), patch(
        'oneirodex.utils.http_safe.safe_request', return_value=response,
    ) as request:
        hit = screenscraper.lookup_by_serial('SLUS00067', platform='PSX')
        assert screenscraper.lookup_by_serial('SLUS00999', platform='PSX') is None
        assert screenscraper.lookup_by_serial('SLUS00067', platform='PCWIN') is None
    assert hit['name'] == 'Castlevania: Symphony of the Night'
    params = request.call_args_list[0].kwargs['params']
    assert params['serialnum'] == 'SLUS00067' and params['systemeid'] == '57' and 'crc' not in params


# --- Playmatch ----------------------------------------------------------------


def _answer(match_type='MD5', rows=None):
    return {
        'gameMatchType': match_type,
        'externalMetadata': [
            {'providerName': 'IGDB', 'providerId': '1070'},
            {'providerName': 'MobyGames', 'providerId': '6589'},
            {'providerName': 'Unknown', 'providerId': '1'},
        ] if rows is None else rows,
    }


def test_playmatch_answer_counts_only_on_a_checksum():
    from oneirodex.utils.playmatch import parse_ids

    assert parse_ids(_answer()) == {'igdb_id': 1070, 'mobygames_id': 6589, 'match_method': 'md5'}
    assert parse_ids(_answer('SHA1'))['match_method'] == 'sha1'
    assert parse_ids(_answer('FileNameAndSize')) is None
    assert parse_ids(_answer('NoMatch')) is None
    assert parse_ids(_answer(rows=[])) is None
    assert parse_ids(_answer(rows=[{'providerName': 'IGDB', 'providerId': 'abc'}])) is None
    assert parse_ids(['unexpected']) is None


def test_playmatch_lookup_sends_checksums_name_and_size(app):
    from oneirodex.utils import playmatch

    response = MagicMock(status_code=200)
    response.json.return_value = _answer()
    with patch.object(playmatch, 'MIN_SECONDS_BETWEEN_REQUESTS', 0), patch.dict('os.environ', PM_ENV), patch(
        'oneirodex.utils.http_safe.safe_request', return_value=response,
    ) as request:
        found = playmatch.lookup_ids(HASHES, file_name='smw.sfc', size=524288)
        assert request.call_args.args[1] == 'https://playmatch.retrorealm.dev/api/v2/identify/ids'
        assert request.call_args.kwargs['params'] == {
            'md5': HASHES['md5'], 'sha1': HASHES['sha1'], 'crc': HASHES['crc'],
            'fileName': 'smw.sfc', 'fileSize': '524288',
        }
        # The service refuses a request without a name and size, so both always go.
        playmatch.lookup_ids({'md5': HASHES['md5']})
        assert request.call_args.kwargs['params'] == {'md5': HASHES['md5'], 'fileName': 'rom', 'fileSize': '0'}
        limited = MagicMock(status_code=429)
        with patch('oneirodex.utils.http_safe.safe_request', return_value=limited):
            assert playmatch.lookup_ids(HASHES) is None
        with patch('oneirodex.utils.http_safe.safe_request', side_effect=OSError('down')):
            assert playmatch.lookup_ids(HASHES) is None
    assert found['igdb_id'] == 1070

    # Off under tests unless asked for, off until turned on, and nothing to ask without checksums.
    with patch('oneirodex.utils.http_safe.safe_request') as request:
        assert playmatch.lookup_ids(HASHES) is None
        with patch.dict('os.environ', {'PLAYMATCH_IN_TESTS': '1', 'ENABLE_PLAYMATCH': ''}):
            assert playmatch.lookup_ids(HASHES) is None  # opt in: unset is off
        with patch.dict('os.environ', PM_ENV):
            assert playmatch.lookup_ids({'crc': ''}) is None
    request.assert_not_called()


@pytest.fixture
def snes_library(db_session):
    lib = Library(name=f'SNES_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add(lib)
    db_session.commit()
    return lib


def test_a_rom_playmatch_knows_takes_the_title_of_its_igdb_entry(app, db_session, snes_library, tmp_path):
    from oneirodex.utils import playmatch
    from oneirodex.utils.set_completion import try_dat_hash_identify

    rom = tmp_path / 'smw.sfc'
    rom.write_bytes(b'\x07' * 64)
    ids = {'igdb_id': 1070, 'match_method': 'sha1'}
    with patch.dict('os.environ', PM_ENV), patch.object(playmatch, 'lookup_ids', return_value=ids) as lookup, patch(
        'oneirodex.utils.match_audit.igdb_is_configured', return_value=True,
    ), patch(
        'oneirodex.utils.services.scan_identify.fetch_game_by_igdb_id',
        return_value=[{'id': 1070, 'name': 'Super Mario World'}],
    ) as fetch:
        game = try_dat_hash_identify(
            full_disk_path=str(rom), library_uuid=snes_library.uuid, library_platform='SNES',
        )
        db_session.commit()

    fetch.assert_called_once_with(1070)
    assert lookup.call_args.kwargs['file_name'] == 'smw.sfc' and lookup.call_args.kwargs['size'] == 64
    assert game.name == 'Super Mario World' and game.igdb_id >= CUSTOM_IGDB_BASE
    assert 'IGDB #1070' in game.summary and 'unique sha1' in game.summary
    assert game.file_sha1

    # Without IGDB there is no title to take, so Playmatch is not asked.
    with patch.dict('os.environ', PM_ENV), patch.object(playmatch, 'lookup_ids') as lookup, patch(
        'oneirodex.utils.match_audit.igdb_is_configured', return_value=False,
    ):
        assert playmatch.playmatch_identify_hit(HASHES, file_name='smw.sfc') is None
    lookup.assert_not_called()


def test_a_game_added_without_igdb_moves_onto_the_igdb_id_playmatch_gives(app, db_session, snes_library):
    from oneirodex.utils.match_audit import _igdb_payload_from_checksums
    from oneirodex.utils.software_identify import create_custom_kinded_game

    game = create_custom_kinded_game(
        name='Super Mario World (USA)', full_disk_path=f'/tmp/snes/{uuid4().hex[:6]}/smw.sfc',
        library_uuid=snes_library.uuid, item_kind='game',
    )
    game.file_md5 = HASHES['md5']
    db_session.commit()
    payload = [{'id': 1070, 'name': 'Super Mario World'}]
    with patch('oneirodex.utils.hash_identify.lookup_by_hashes', return_value=None), patch(
        'oneirodex.utils.playmatch.lookup_ids', return_value={'igdb_id': 1070, 'match_method': 'md5'},
    ) as lookup, patch(
        'oneirodex.utils.services.scan_identify.fetch_game_by_igdb_id', return_value=payload,
    ):
        assert _igdb_payload_from_checksums(game, LibraryPlatform.SNES) == payload[0]
    assert lookup.call_args.kwargs['file_name'] == 'smw.sfc'
