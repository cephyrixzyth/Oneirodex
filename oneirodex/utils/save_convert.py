"""Turn a battery save from one emulator's file into another's.

Only the wrapping changes: the bytes a game wrote are moved, never edited. A
file whose size or marker is not one of the known ones is refused rather than
guessed at. Saved states are not handled, because no two emulators share them.
"""
from __future__ import annotations

import os
import struct
from dataclasses import dataclass, field

KIB = 1024
MAX_INPUT = 2 * KIB * KIB


class ConvertError(ValueError):
    pass


@dataclass
class Target:
    id: str
    label: str
    suffix: str
    data: bytes
    #: The form the browser player and RetroArch read, so the cloud save can hold it.
    native: bool = False


@dataclass
class Save:
    found: str
    targets: list[Target] = field(default_factory=list)


def _blank(data: bytes) -> bool:
    return not data or data.count(0) == len(data) or data.count(0xFF) == len(data)


# -- Nintendo 64: RetroArch keeps every kind of save in one file --------------

_EEPROM, _PACK, _SRAM, _FLASH = 2 * KIB, 32 * KIB, 32 * KIB, 128 * KIB
_PACKS = slice(_EEPROM, _EEPROM + 4 * _PACK)
_SRAM_AT = slice(_PACKS.stop, _PACKS.stop + _SRAM)
_FLASH_AT = slice(_SRAM_AT.stop, _SRAM_AT.stop + _FLASH)
_N64_TOTAL = _FLASH_AT.stop


def _empty_pack() -> bytes:
    """A formatted controller pack with nothing on it."""
    pack = bytearray(_PACK)
    label = bytes(24) + b'\x00\x01\x01\x00'
    total = sum(struct.unpack('>14H', label)) & 0xFFFF
    label += struct.pack('>HH', total, (0xFFF2 - total) & 0xFFFF)
    for at in (0x20, 0x60, 0x80, 0xC0):
        pack[at:at + 32] = label
    table = bytearray(10) + b'\x00\x03' * 123
    table[1] = sum(table[10:]) & 0xFF
    pack[0x100:0x200] = pack[0x200:0x300] = table
    return bytes(pack)


def _flip(data: bytes) -> bytes:
    """Reverse each group of four bytes."""
    out = bytearray(len(data))
    for at in range(4):
        out[at::4] = data[3 - at::4]
    return bytes(out)


def _n64_join(current: bytes | None, where: slice, part: bytes) -> bytes:
    """``part`` in its place in a RetroArch save, keeping what the current one also holds."""
    if current is not None and len(current) == _N64_TOTAL:
        whole = bytearray(current)
    else:
        whole = bytearray(b'\xff' * _EEPROM + _empty_pack() * 4 + b'\xff' * (_SRAM + _FLASH))
    whole[where] = part
    return bytes(whole)


def _n64(data: bytes, ending: str, current: bytes | None) -> Save | None:
    size = len(data)
    if size == _N64_TOTAL:
        save = Save('RetroArch save for Nintendo 64')
        eeprom, packs, sram, flash = data[:_EEPROM], data[_PACKS], data[_SRAM_AT], data[_FLASH_AT]
        if not _blank(eeprom):
            small = _blank(eeprom[512:])
            save.targets.append(Target('eep', 'EEPROM file', '.eep',
                                       eeprom[:512] if small else eeprom))
        for kind, label, part in (('sra', 'SRAM file', sram), ('fla', 'FlashRAM file', flash)):
            if not _blank(part):
                save.targets.append(Target(kind, label, f'.{kind}', part))
                save.targets.append(Target(f'{kind}-cart', f'{label} for flash cartridges', f'.{kind}',
                                           _flip(part)))
        first = packs[:_PACK]
        if not _blank(first) and any(first[0x300:]):
            save.targets.append(Target('mpk', 'Controller pack, first player', '.mpk', first))
        if not save.targets:
            raise ConvertError('This save is empty. Save in the game first.')
        return save
    kinds = {
        '.eep': ('EEPROM file', (512, _EEPROM), slice(0, size)),
        '.sra': ('SRAM file', (_SRAM,), _SRAM_AT),
        '.fla': ('FlashRAM file', (_FLASH,), _FLASH_AT),
        '.mpk': ('controller pack', (_PACK, 4 * _PACK), slice(_EEPROM, _EEPROM + size)),
    }
    if ending not in kinds:
        return None
    label, sizes, where = kinds[ending]
    if size not in sizes:
        return None
    save = Save(f'Nintendo 64 {label}')
    save.targets.append(Target('srm', 'RetroArch and the browser player', '.srm',
                               _n64_join(current, where, data), native=True))
    if ending in ('.sra', '.fla'):
        save.targets.append(Target('srm-cart', 'RetroArch, from a flash cartridge', '.srm',
                                   _n64_join(current, where, _flip(data)), native=True))
        save.targets.append(Target(f'{ending[1:]}-cart', 'The other byte order (emulator or flash cartridge)',
                                   ending, _flip(data)))
    return save


# -- Nintendo DS ---------------------------------------------------------------

_DSV_START = b'|<--Snip above here to create a raw sav by excluding this DeSmuME savedata footer:'
_DSV_END = b'|-DESMUME SAVE-|'
_DS_SIZES = {512, 8 * KIB, 32 * KIB, 64 * KIB, 128 * KIB, 256 * KIB, 512 * KIB, 1024 * KIB, 2048 * KIB}


def _nds(data: bytes, _ending: str, _current: bytes | None) -> Save | None:
    if data.endswith(_DSV_END):
        cut = data.rfind(_DSV_START)
        if cut not in _DS_SIZES:
            return None
        raw = data[:cut]
        return Save('DeSmuME save', [Target('sav', 'melonDS and flash cartridges', '.sav', raw)])
    if len(data) in _DS_SIZES:
        return Save('Plain DS save', [
            Target('sav', 'melonDS, flash cartridges, and DeSmuME by its import menu', '.sav', data)])
    return None


# -- Game Boy Advance ----------------------------------------------------------

_GBA_JOINED = 136 * KIB
_GBA_SIZES = {512: 'EEPROM', 8 * KIB: 'EEPROM', 32 * KIB: 'SRAM', 64 * KIB: 'Flash', 128 * KIB: 'Flash'}


def _size(count: int) -> str:
    return f'{count // KIB} KB' if count >= KIB else f'{count} bytes'


def _gba_join(data: bytes) -> bytes:
    eeprom = len(data) <= 8 * KIB
    flash = b'' if eeprom else data
    return flash.ljust(128 * KIB, b'\xff') + (data if eeprom else b'').ljust(8 * KIB, b'\xff')


def _gba(data: bytes, _ending: str, _current: bytes | None) -> Save | None:
    if len(data) == _GBA_JOINED:
        # A game has one kind of save chip, and the file does not say which.
        flash, eeprom = data[:128 * KIB], data[128 * KIB:]
        found, part = 'RetroArch VBA save for Game Boy Advance', flash if _blank(eeprom) else eeprom
    elif len(data) in _GBA_SIZES:
        found, part = f'Plain Game Boy Advance save, {_size(len(data))}', data
    else:
        return None
    if _blank(part):
        raise ConvertError('This save is empty. Save in the game first.')
    save = Save(found)
    # The largest first: mGBA reads as much of it as the game needs.
    for size in sorted(_GBA_SIZES, reverse=True):
        if size <= len(part) and (size <= 8 * KIB) == (len(part) <= 8 * KIB) and _blank(part[size:]):
            save.targets.append(Target(
                f'sav-{size}', f'mGBA and flash cartridges, {_size(size)} {_GBA_SIZES[size]}', '.sav',
                part[:size], native=not save.targets))
    save.targets.append(Target('srm', 'RetroArch VBA cores', '.srm', _gba_join(part)))
    return save


# -- Game Boy and Game Boy Color -----------------------------------------------

_GB_SIZES = {512, 2 * KIB, 8 * KIB, 32 * KIB, 64 * KIB, 128 * KIB}


def _gb(data: bytes, _ending: str, _current: bytes | None) -> Save | None:
    clock = next((extra for extra in (44, 48) if len(data) - extra in _GB_SIZES), 0)
    if not clock and len(data) not in _GB_SIZES:
        return None
    raw = data[:len(data) - clock]
    save = Save('Game Boy save with its clock' if clock else 'Plain Game Boy save', [
        Target('srm', 'RetroArch and the browser player', '.srm', raw, native=True)])
    if clock:
        save.targets.append(Target('sav', 'Emulators that keep the clock apart', '.sav', raw))
    else:
        save.targets.append(Target('sav', 'mGBA, SameBoy and flash cartridges', '.sav', raw))
    return save


# -- PlayStation: a whole card, wrapped in one of several ways -------------------

_CARD, _BLOCK = 128 * KIB, 8 * KIB
_PS1_WRAPS = ((b'123-456-STD', 3904, 'DexDrive card'), (b'VgsM', 64, 'Virtual Game Station card'),
              (b'\x00PMV', 128, 'PSP or PS Vita card'))


def _frame(content: bytes) -> bytes:
    frame = bytearray(content.ljust(128, b'\0'))
    check = 0
    for byte in frame[:127]:
        check ^= byte
    frame[127] = check
    return bytes(frame)


def _card_of(single: bytes) -> bytes:
    """A new card that holds one ``.mcs`` save."""
    blocks = (len(single) - 128) // _BLOCK
    name = single[10:31]
    directory = [_frame(b'MC')]
    for at in range(15):
        if at < blocks:
            state = 0x51 if at == 0 else 0x53 if at == blocks - 1 else 0x52
            after = 0xFFFF if at == blocks - 1 else at + 1
            size, own = (blocks * _BLOCK, name) if at == 0 else (0, b'')
            directory.append(_frame(struct.pack('<IIH', state, size, after) + own))
        else:
            directory.append(_frame(struct.pack('<IIH', 0xA0, 0, 0xFFFF)))
    directory += [_frame(struct.pack('<IIH', 0xFFFFFFFF, 0, 0xFFFF))] * 20
    head = b''.join(directory).ljust(63 * 128, b'\0') + _frame(b'MC')
    return (head + single[128:]).ljust(_CARD, b'\0')


def _ps1(data: bytes, _ending: str, _current: bytes | None) -> Save | None:
    found, card = None, None
    if len(data) == _CARD and data[:2] == b'MC':
        found, card = 'PlayStation memory card', data
    for mark, skip, label in _PS1_WRAPS:
        if data.startswith(mark) and data[skip:skip + 2] == b'MC' and len(data) == skip + _CARD:
            found, card = label, data[skip:]
    blocks, rest = divmod(len(data) - 128, _BLOCK)
    if (card is None and rest == 0 and 1 <= blocks <= 15 and data[0] == 0x51
            and struct.unpack_from('<I', data, 4)[0] == blocks * _BLOCK and data[128:130] == b'SC'):
        found, card = 'Single PlayStation save', _card_of(data)
    if card is None:
        return None
    whole = bytes(card)
    return Save(found, [
        Target('srm', 'RetroArch and the browser player', '.srm', whole, native=True),
        Target('mcd', 'DuckStation', '.mcd', whole),
        Target('mcr', 'Mednafen, PCSX and most others', '.mcr', whole),
    ])


_READERS = {'N64': _n64, 'NDS': _nds, 'GBA': _gba, 'GB': _gb, 'GBC': _gb, 'PSX': _ps1}
#: What the file picker offers for each system.
ENDINGS = {
    'N64': ['.srm', '.eep', '.sra', '.fla', '.mpk'], 'NDS': ['.sav', '.dsv'], 'GBA': ['.srm', '.sav'],
    'GB': ['.srm', '.sav'], 'GBC': ['.srm', '.sav'],
    'PSX': ['.srm', '.mcr', '.mcd', '.mc', '.gme', '.vgs', '.vmp', '.mcs'],
}


def read_save(platform: str | None, data: bytes, filename: str, current: bytes | None = None) -> Save:
    """What ``data`` is and what it can become, or ConvertError.

    ``current`` is the game's present cloud save, for systems whose one file
    holds several saves.
    """
    reader = _READERS.get(platform or '')
    if reader is None:
        raise ConvertError('Saves for this system cannot be converted.')
    if not data:
        raise ConvertError('This file is empty.')
    if len(data) > MAX_INPUT + 1024:
        raise ConvertError('This file is too large to be a battery save.')
    if data.startswith(b'#RZIPv'):
        raise ConvertError('RetroArch compressed this save. Turn off Settings, Saving, SaveRAM Compression, '
                           'save in the game again, and send the new file.')
    save = reader(data, os.path.splitext(filename or '')[1].lower(), current)
    if save is None:
        raise ConvertError('This is not a battery save we know for this system. Saved states cannot be converted.')
    return save
