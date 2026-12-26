"""Memory card images, built here byte by byte from the published layouts."""
import struct
from datetime import datetime
from types import SimpleNamespace

import pytest

from oneirodex.utils import memory_cards as cards


def ps1_card(items):
    """``items``: (name, title, list of block numbers)."""
    data = bytearray(cards.PS1_CARD)
    data[:2] = b'MC'
    for slot in range(1, 16):
        data[slot * 128] = 0xA0
    for name, title, blocks in items:
        for position, block in enumerate(blocks):
            frame = block * 128
            last = position == len(blocks) - 1
            data[frame] = 0x51 if position == 0 else (0x53 if last else 0x52)
            struct.pack_into('<IH', data, frame + 4, len(blocks) * cards.PS1_BLOCK if position == 0 else 0,
                             0xFFFF if last else blocks[position + 1] - 1)
            data[block * cards.PS1_BLOCK + 512] = position + 1
        data[blocks[0] * 128 + 10:blocks[0] * 128 + 10 + len(name)] = name.encode()
        body = blocks[0] * cards.PS1_BLOCK
        raw = title.encode('shift_jis')
        data[body:body + 4] = b'SC\x11' + bytes([len(blocks)])
        data[body + 4:body + 4 + len(raw)] = raw
    return bytes(data)


def ps2_card(folders, spare=False):
    """``folders``: {folder name: {file name: bytes}} on a small card."""
    clusters, alloc, fat_first, indirect = 512, 16, 9, 8
    store = {}
    fat = [0x7FFFFFFF] * 512

    def put(data):
        pages = [data[i:i + 1024] for i in range(0, len(data), 1024)] or [b'']
        # Every other cluster, so a chain has to be followed to be read.
        numbers = []
        for page in pages:
            number = put.next
            put.next += 2
            numbers.append(number)
            store[alloc + number] = page.ljust(1024, b'\0')
        for here, there in zip(numbers, [*numbers[1:], None]):
            fat[here] = 0xFFFFFFFF if there is None else 0x80000000 | there
        return numbers[0]

    put.next = 3
    stamp = struct.pack('<xBBBBBH', 5, 4, 3, 2, 1, 2004)

    def entry(name, mode, length, cluster):
        return (struct.pack('<HxxI', mode, length) + stamp + struct.pack('<II', cluster, 0) + stamp
                + b'\0' * 32 + name.encode().ljust(32, b'\0')).ljust(512, b'\0')

    top = []
    for name, files in folders.items():
        rows = [entry('.', 0x8427, 0, 0), entry('..', 0x8427, 0, 0)]
        rows += [entry(child, 0x8497, len(body), put(body)) for child, body in files.items()]
        top.append(entry(name, 0x8427, len(rows), put(b''.join(rows))))
    top.append(entry('BADELETED', 0x0427, 3, 0))
    rows = [entry('.', 0x8427, len(top) + 2, 0), entry('..', 0x8427, 0, 0), *top]
    root = put(b''.join(rows))
    head = cards.PS2_MAGIC.ljust(40, b'\0') + struct.pack('<HHHHIIII', 512, 2, 16, 0xFF00, clusters, alloc, 500, root)
    head = head.ljust(80, b'\0') + struct.pack('<32I', indirect, *[0] * 31)
    store[0] = head.ljust(1024, b'\0')
    store[indirect] = struct.pack('<2I', fat_first, fat_first + 1).ljust(1024, b'\xff')
    for part in range(2):
        store[fat_first + part] = struct.pack('<256I', *fat[part * 256:(part + 1) * 256])
    pages = []
    for number in range(clusters):
        data = store.get(number, b'\xff' * 1024)
        for half in (data[:512], data[512:]):
            pages.append(half + (b'\0' * 16 if spare else b''))
    return b''.join(pages)


def icon(title):
    return b'PS2D'.ljust(192, b'\0') + title.encode('shift_jis').ljust(68, b'\0') + b'\0' * 704


def test_ps1_saves_follow_their_blocks():
    card = ps1_card([('BASLUS-00594GAME', 'ＭＥＴＡＬ ＧＥＡＲ', [1, 4]), ('BESCES-01234X', 'Two', [2])])
    kind, found = cards.read_card(card)
    assert kind == 'ps1'
    assert [(s.code, s.title, s.size_bytes) for s in found] == [
        ('SLUS-00594', 'METAL GEAR', 16384), ('SCES-01234', 'Two', 8192)]
    # .mcs: the directory frame, then every block in order.
    assert len(found[0].data) == 128 + 16384
    assert (found[0].data[128 + 512], found[0].data[128 + 8192 + 512]) == (1, 2)


@pytest.mark.parametrize('spare', [False, True])
def test_ps2_folders_become_psu_files(spare):
    big = bytes(range(256)) * 12
    card = ps2_card({
        'BASLUS-20312FF10': {'icon.sys': icon('FINAL FANTASY X'), 'BASLUS-20312FF10': big},
        'NETCONFIG': {'net.cnf': b'abc'},
    }, spare)
    kind, found = cards.read_card(card)
    assert kind == 'ps2'
    first, second = found
    assert (first.code, first.title, first.size_bytes) == ('SLUS-20312', 'FINAL FANTASY X', 964 + len(big))
    assert first.modified == datetime(2004, 1, 2, 3, 4, 5)
    assert (second.code, second.title) == (None, 'NETCONFIG')
    data = first.data
    assert struct.unpack_from('<I', data, 4)[0] == 4 and data[512 + 64:512 + 65] == b'.'
    assert data[3 * 512 + 512 + 1024 + 512:][:len(big)] == big
    assert (len(data) - 5 * 512) % 1024 == 0


@pytest.mark.parametrize('data', [
    b'', b'MC', b'x' * cards.PS1_CARD, cards.PS2_MAGIC, cards.PS2_MAGIC + b'\0' * 9000,
    ps2_card({'A': {'b': b'c' * 5000}})[:20000],
])
def test_broken_files_are_refused(data):
    with pytest.raises(cards.CardError):
        cards.read_card(data)


def test_a_looping_ps1_save_ends():
    card = bytearray(ps1_card([('BASLUS-00594', 'Loop', [1, 2])]))
    struct.pack_into('<H', card, 2 * 128 + 8, 0)  # back to the first block
    assert len(cards.read_card(bytes(card))[1][0].data) == 128 + 2 * 8192


def test_cards_list_their_games_and_give_out_one_save(monkeypatch):
    card = ps1_card([('BASLUS-00594GAME', 'Snake', [1]), ('BASLUS-99999', 'Unknown', [2])])
    row = SimpleNamespace(id=5, path='saves/shared.srm', device_name='Deck', updated_at=None)
    monkeypatch.setattr(cards, '_card_files', lambda user: [row])
    monkeypatch.setattr(cards, '_games_by_code', lambda user, codes: {'SLUS-00594': ('u1', 'Metal Gear Solid')})
    monkeypatch.setattr('oneirodex.utils.retroarch_sync.file_bytes', lambda _row: card)
    listed = cards.member_cards(None)[0]
    assert [s['game'] and s['game']['name'] for s in listed['saves']] == ['Metal Gear Solid', None]
    name, data = cards.one_save(None, 5, 1)
    assert name == 'BASLUS-99999.mcs' and len(data) == 128 + 8192
    with pytest.raises(cards.CardError):
        cards.one_save(None, 5, 9)


def test_a_ps2_card_that_claims_more_than_it_holds_is_refused():
    big = b'x' * 150_000
    card = bytearray(ps2_card({'BASLUS-20312A': {'big': big, **{f'small{n}': b's' for n in range(4)}}}))
    assert len(cards.read_card(bytes(card))[1]) == 1
    entry = card.index(b'big\0') - 64
    first = struct.unpack_from('<I', card, entry + 16)[0]
    for n in range(4):  # the same clusters, listed again under other names
        other = card.index(b'small%d' % n) - 64
        struct.pack_into('<I', card, other + 4, len(big))
        struct.pack_into('<I', card, other + 16, first)
    with pytest.raises(cards.CardError):
        cards.read_card(bytes(card))
