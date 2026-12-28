"""Battery saves between emulators: every wrapping there and back, byte for byte."""
import base64
import os
import struct

import pytest

from oneirodex.platform import LibraryPlatform
from oneirodex.utils import emulator_saves as saves
from oneirodex.utils import save_convert as convert
from oneirodex.utils.memory_cards import read_card
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse
from tests.test_memory_cards import ps1_card
from tests.test_save_playthroughs import _now, _put, world  # noqa: F401 -- the fixture

KIB = 1024


def forms(platform, data, name, current=None):
    return {item.id: item for item in convert.read_save(platform, data, name, current).targets}


@pytest.mark.parametrize('ending,size,back', [
    ('eep', 512, 'eep'), ('eep', 2048, 'eep'), ('sra', 32 * KIB, 'sra'), ('fla', 128 * KIB, 'fla'),
])
def test_n64_parts_go_into_a_retroarch_save_and_back(ending, size, back):
    part = os.urandom(size)
    joined = forms('N64', part, f'Game.{ending}')['srm']
    assert len(joined.data) == 0x48800 and joined.native
    split = forms('N64', joined.data, 'Game.srm')
    assert split[back].data == part
    assert set(split) <= {back, f'{back}-cart'}  # the empty packs are not offered


def test_n64_part_keeps_what_the_cloud_save_also_holds():
    pack = bytearray(convert._empty_pack())
    pack[0x500:0x504] = b'note'
    before = forms('N64', bytes(pack), 'Game.mpk')['srm'].data
    after = forms('N64', b'\x01' * 512, 'Game.eep', before)['srm'].data
    split = forms('N64', after, 'Game.srm')
    assert split['mpk'].data == bytes(pack) and split['eep'].data == b'\x01' * 512


def test_n64_cartridge_byte_order():
    part = bytes([1, 2, 3, 4]) * (8 * KIB)
    found = forms('N64', part, 'Game.sra')
    assert found['sra-cart'].data[:8] == bytes([4, 3, 2, 1, 4, 3, 2, 1])
    assert forms('N64', found['srm-cart'].data, 'x.srm')['sra-cart'].data == part


def test_empty_n64_pack_has_valid_checksums():
    pack = convert._empty_pack()
    label = pack[0x20:0x40]
    total, inverse = struct.unpack('>HH', label[28:])
    assert total == sum(struct.unpack('>14H', label[:28])) & 0xFFFF and (total + inverse) & 0xFFFF == 0xFFF2
    assert pack[0x101] == 0x71 and pack[0x100:0x200] == pack[0x200:0x300]


def test_ds_footer_comes_off():
    raw = os.urandom(8 * KIB)
    dsv = raw + convert._DSV_START + bytes(24) + convert._DSV_END
    assert len(dsv) == len(raw) + 122
    assert forms('NDS', dsv, 'Game.dsv')['sav'].data == raw


@pytest.mark.parametrize('size', [512, 8 * KIB, 32 * KIB, 64 * KIB, 128 * KIB])
def test_gba_there_and_back(size):
    raw = os.urandom(size)
    joined = forms('GBA', raw, 'Game.sav')['srm'].data
    assert len(joined) == 139264
    found = forms('GBA', joined, 'Game.srm')
    assert found[f'sav-{size}'].data == raw
    # Never offers a size that would cut the save short.
    assert min(int(key[4:]) for key in found if key.startswith('sav-')) == size
    assert sum(item.native for item in found.values()) == 1


def test_game_boy_clock_comes_off():
    raw = os.urandom(32 * KIB)
    assert forms('GBC', raw + bytes(48), 'Game.sav')['srm'].data == raw
    assert forms('GB', raw, 'Game.srm')['sav'].data == raw


def test_playstation_wrappers():
    card = ps1_card([('BASLUS-00594GAME', 'Save', [1, 2])])
    for wrapped in (card, b'123-456-STD'.ljust(3904, b'\0') + card, b'VgsM'.ljust(64, b'\0') + card,
                    b'\0PMV'.ljust(128, b'\0') + card):
        assert forms('PSX', wrapped, 'x')['srm'].data == card


def test_single_playstation_save_lands_on_a_new_card():
    single = read_card(ps1_card([('BASLUS-00594GAME', 'Save', [3, 7])]))[1][0]
    card = forms('PSX', single.data, 'x.mcs')['mcd'].data
    kind, saves = read_card(card)
    assert kind == 'ps1' and [item.code for item in saves] == ['SLUS-00594']
    assert saves[0].data[128:] == single.data[128:]
    for frame in range(36):  # every directory frame carries its checksum
        check = 0
        for byte in card[frame * 128:frame * 128 + 128]:
            check ^= byte
        assert check == 0


@pytest.mark.parametrize('platform,data,name', [
    ('N64', b'x' * 5000, 'a.srm'), ('N64', b'x' * 512, 'a.bin'), ('GBA', b'x' * 999, 'a.sav'),
    ('NDS', b'x' * 1000, 'a.dsv'), ('PSX', b'x' * 131072, 'a.mcr'), ('GB', b'', 'a.sav'),
    ('GBA', bytes(139264), 'a.srm'), ('GB', b'#RZIPv\x01#' + bytes(100), 'a.srm'), ('PS2', b'x', 'a'),
])
def test_unknown_files_are_refused(platform, data, name):
    with pytest.raises(convert.ConvertError):
        convert.read_save(platform, data, name)


def test_convert_over_the_api_keeps_the_replaced_save(world, db_session):  # noqa: F811
    client, user, game = world
    game.library.platform = LibraryPlatform.N64
    db_session.commit()
    url = f'/api/games/{game.uuid}/save-convert'
    assert client.request('POST', url, content=b'', as_user='me').status_code == 404

    part = b'\x05' * 512
    answer = client.request('POST', f'{url}?name=Game.eep', content=part, as_user='me')
    assert answer.status_code == 200, answer.text
    form = answer.json()['forms'][0]
    assert form['filename'] == 'Alpha.srm' and form['native'] is True
    assert len(base64.b64decode(form['data'])) == 0x48800
    assert _now(user, game) == {}  # looking changes nothing

    _put(user, game, 'cloud-sram', b'old')
    used = client.request('POST', f'{url}?name=Game.eep&use=srm', content=part, as_user='me')
    assert used.status_code == 200 and used.json()['revision'] == 2, used.text
    assert _now(user, game)['cloud-sram'] == base64.b64decode(form['data'])
    assert len(saves.save_history(user.id, game.uuid, 'cloud-sram')['generations']) == 1

    from_cloud = client.request('POST', url, content=b'', as_user='me').json()
    assert [item['id'] for item in from_cloud['forms']] == ['eep']
    assert client.request('POST', f'{url}?use=eep', content=b'', as_user='me').status_code == 400
    assert client.request('POST', f'{url}?name=a.srm', content=b'?' * 77, as_user='me').status_code == 400
