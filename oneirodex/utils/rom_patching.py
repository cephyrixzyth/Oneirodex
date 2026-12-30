"""ROM patch formats applied on the server (INSP-20).

For browser play ``/api/downloadrom/<game>?patch=<extra>``
applies a translation patch from the game's extras before streaming the ROM.
The companion patches on its own (``rom_patch.rs``, the same rules) and falls
back to this route.

Supported: IPS, BPS, UPS, PPF (1.0, 2.0, 3.0) and xdelta / VCDIFF with no or
LZMA secondary compression (the xdelta3 defaults; DJW and FGK are refused).
BPS, UPS and xdelta carry checksums; a patch made for another dump of
the game fails with :class:`PatchMismatch` instead of producing a broken ROM.
A 512-byte copier header (SNES) is dropped and retried when the checksum
only matches without it.
"""

from __future__ import annotations

import lzma
import os
import shutil
import zlib
from pathlib import Path

PATCH_EXTENSIONS = frozenset({'.ips', '.bps', '.ups', '.ppf', '.xdelta', '.vcdiff'})
DEFAULT_MAX_BYTES = 256 * 1024 * 1024
_COPIER_HEADER = 512


class PatchError(Exception):
    """The patch file is damaged or uses a feature this server cannot apply."""


class PatchMismatch(PatchError):
    """The patch was made for a different version of the ROM."""


def detect_format(head: bytes) -> str | None:
    if head.startswith(b'PATCH'):
        return 'ips'
    if head.startswith(b'BPS1'):
        return 'bps'
    if head.startswith(b'UPS1'):
        return 'ups'
    if head[:3] == b'PPF' and head[3:5] in (b'10', b'20', b'30'):
        return 'ppf'
    if head[:3] == b'\xd6\xc3\xc4':
        return 'xdelta'
    return None


def format_for_path(path: str) -> str | None:
    with open(path, 'rb') as handle:
        return detect_format(handle.read(8))


# ---------------------------------------------------------------- IPS


def apply_ips(rom: bytes, patch: bytes, max_bytes: int = DEFAULT_MAX_BYTES) -> bytes:
    if not patch.startswith(b'PATCH'):
        raise PatchError('Not an IPS patch')
    out = bytearray(rom)
    pos = 5
    end = len(patch)
    while True:
        if pos + 3 > end:
            raise PatchError('IPS patch ends early')
        if patch[pos:pos + 3] == b'EOF' and pos + 3 in (end, end - 3):
            if pos + 6 == end:  # optional truncation size
                del out[int.from_bytes(patch[pos + 3:pos + 6], 'big'):]
            break
        offset = int.from_bytes(patch[pos:pos + 3], 'big')
        size = int.from_bytes(patch[pos + 3:pos + 5], 'big')
        pos += 5
        if size:
            data = patch[pos:pos + size]
            if len(data) != size:
                raise PatchError('IPS patch ends early')
            pos += size
        else:
            if pos + 3 > end:
                raise PatchError('IPS patch ends early')
            run = int.from_bytes(patch[pos:pos + 2], 'big')
            data = patch[pos + 2:pos + 3] * run
            pos += 3
        stop = offset + len(data)
        if stop > max_bytes:
            raise PatchError('Patched ROM would be too large')
        if stop > len(out):
            out.extend(b'\0' * (stop - len(out)))
        out[offset:stop] = data
    return bytes(out)


# ---------------------------------------------------------------- BPS / UPS


def _varint_bps(data: bytes, pos: int) -> tuple[int, int]:
    value, shift = 0, 1
    while True:
        if pos >= len(data):
            raise PatchError('Patch ends early')
        byte = data[pos]
        pos += 1
        value += (byte & 0x7F) * shift
        if byte & 0x80:
            return value, pos
        shift <<= 7
        value += shift


def _crc(data: bytes) -> int:
    return zlib.crc32(data) & 0xFFFFFFFF


def _footer(patch: bytes) -> tuple[int, int, int]:
    if len(patch) < 12:
        raise PatchError('Patch ends early')
    size = len(patch)
    source, target, own = (
        int.from_bytes(patch[size - back:size - back + 4], 'little') for back in (12, 8, 4)
    )
    if _crc(patch[:-4]) != own:
        raise PatchError('The patch file is damaged (checksum mismatch)')
    return source, target, own


def _with_header_retry(rom: bytes, expected_crc: int) -> bytes:
    if _crc(rom) == expected_crc:
        return rom
    if len(rom) % 1024 == _COPIER_HEADER and _crc(rom[_COPIER_HEADER:]) == expected_crc:
        return rom[_COPIER_HEADER:]
    raise PatchMismatch('This patch was made for a different version of the ROM')


def apply_bps(rom: bytes, patch: bytes, max_bytes: int = DEFAULT_MAX_BYTES) -> bytes:
    if not patch.startswith(b'BPS1'):
        raise PatchError('Not a BPS patch')
    source_crc, target_crc, _ = _footer(patch)
    source = _with_header_retry(rom, source_crc)
    pos = 4
    source_size, pos = _varint_bps(patch, pos)
    target_size, pos = _varint_bps(patch, pos)
    meta_size, pos = _varint_bps(patch, pos)
    pos += meta_size
    if source_size != len(source):
        raise PatchMismatch('This patch was made for a different version of the ROM')
    if target_size > max_bytes:
        raise PatchError('Patched ROM would be too large')
    out = bytearray(target_size)
    out_pos = source_rel = target_rel = 0
    end = len(patch) - 12
    while pos < end:
        word, pos = _varint_bps(patch, pos)
        action, length = word & 3, (word >> 2) + 1
        if out_pos + length > target_size:
            raise PatchError('BPS patch writes past the end of the ROM')
        if action == 0:  # SourceRead
            if out_pos + length > len(source):
                raise PatchError('BPS patch reads outside the ROM')
            out[out_pos:out_pos + length] = source[out_pos:out_pos + length]
        elif action == 1:  # TargetRead
            if pos + length > end:
                raise PatchError('Patch ends early')
            out[out_pos:out_pos + length] = patch[pos:pos + length]
            pos += length
        else:
            delta, pos = _varint_bps(patch, pos)
            delta = -(delta >> 1) if delta & 1 else delta >> 1
            if action == 2:  # SourceCopy
                source_rel += delta
                if source_rel < 0 or source_rel + length > len(source):
                    raise PatchError('BPS patch reads outside the ROM')
                out[out_pos:out_pos + length] = source[source_rel:source_rel + length]
                source_rel += length
            else:  # TargetCopy, may overlap what it writes
                target_rel += delta
                if target_rel < 0 or target_rel >= out_pos:
                    raise PatchError('BPS patch reads outside the ROM')
                if target_rel + length <= out_pos:
                    out[out_pos:out_pos + length] = out[target_rel:target_rel + length]
                else:
                    # Overlapping copy repeats the bytes between the two
                    # positions; build the run once instead of byte by byte.
                    period = bytes(out[target_rel:out_pos])
                    out[out_pos:out_pos + length] = (period * (length // len(period) + 1))[:length]
                target_rel += length
        out_pos += length
    result = bytes(out)
    if _crc(result) != target_crc:
        raise PatchMismatch('The patched ROM does not match the patch checksum')
    return result


def apply_ups(rom: bytes, patch: bytes, max_bytes: int = DEFAULT_MAX_BYTES) -> bytes:
    if not patch.startswith(b'UPS1'):
        raise PatchError('Not a UPS patch')
    crc_a, crc_b, _ = _footer(patch)
    pos = 4
    size_a, pos = _varint_bps(patch, pos)
    size_b, pos = _varint_bps(patch, pos)
    # UPS is symmetric: applying to either side gives the other.
    if _crc(rom) == crc_b and len(rom) == size_b:
        source, target_size, target_crc = rom, size_a, crc_a
    else:
        source = _with_header_retry(rom, crc_a)
        target_size, target_crc = size_b, crc_b
    if target_size > max_bytes:
        raise PatchError('Patched ROM would be too large')
    out = bytearray(source[:target_size].ljust(target_size, b'\0'))
    cursor = 0
    end = len(patch) - 12
    while pos < end:
        skip, pos = _varint_bps(patch, pos)
        cursor += skip
        stop = patch.find(b'\0', pos, end)
        if stop < 0:
            stop = end
        block = patch[pos:stop]
        pos = stop + 1
        if cursor + len(block) > target_size:
            block = block[:max(0, target_size - cursor)]
        current = bytes(out[cursor:cursor + len(block)])
        mixed = (int.from_bytes(current, 'big') ^ int.from_bytes(block, 'big')).to_bytes(len(block), 'big')
        out[cursor:cursor + len(block)] = mixed
        cursor += len(block) + 1
    result = bytes(out)
    if _crc(result) != target_crc:
        raise PatchMismatch('This patch was made for a different version of the ROM')
    return result


# ---------------------------------------------------------------- PPF


def apply_ppf_file(rom_path: str, patch: bytes, out_path: str) -> None:
    """PPF patches disc images in place, so this copies then writes records."""
    if detect_format(patch[:5]) != 'ppf':
        raise PatchError('Not a PPF patch')
    version = int(patch[3:5].decode())
    if version == 10:
        pos, wide, undo = 56, False, False
    elif version == 20:
        pos, wide, undo = 1084, False, False
        expected = int.from_bytes(patch[56:60], 'little')
        if expected and os.path.getsize(rom_path) != expected:
            raise PatchMismatch('This patch was made for a different version of the disc image')
    else:
        blockcheck, undo = bool(patch[57]), bool(patch[58])
        pos, wide = (1084 if blockcheck else 60), True
    end = patch.find(b'@BEGIN_FILE_ID.DIZ')
    if end < 0:
        end = len(patch)
    shutil.copyfile(rom_path, out_path)
    with open(out_path, 'r+b') as out:
        if version == 20:
            out.seek(0x9320)
            if patch[60:1084] != out.read(1024) and os.path.getsize(out_path) > 0x9320 + 1024:
                raise PatchMismatch('This patch was made for a different version of the disc image')
        while pos < end:
            width = 8 if wide else 4
            if pos + width + 1 > end:
                raise PatchError('PPF patch ends early')
            offset = int.from_bytes(patch[pos:pos + width], 'little')
            size = patch[pos + width]
            pos += width + 1
            data = patch[pos:pos + size]
            if len(data) != size:
                raise PatchError('PPF patch ends early')
            pos += size * (2 if undo else 1)
            out.seek(offset)
            out.write(data)


# ---------------------------------------------------------------- VCDIFF (xdelta)

_VCD_SOURCE, _VCD_TARGET, _VCD_ADLER32 = 0x01, 0x02, 0x04
_NOOP, _ADD, _RUN, _COPY = 0, 1, 2, 3
_NEAR, _SAME = 4, 3
_LZMA_ID = 2


def _unlzma(section: bytes, max_bytes: int, decoder: lzma.LZMADecompressor) -> bytes:
    """xdelta3 secondary section: varint decoded size, then LZMA data.

    xdelta3 keeps one xz stream per section kind (data, instructions,
    addresses) for the whole patch and sync-flushes it at the end of every
    window, so ``decoder`` must be the same object for each window's section
    of that kind. Only the first window's section starts with an xz header.
    """
    reader = _Reader(section)
    size = reader.varint()
    if size > max_bytes:
        raise PatchError('xdelta section is too large')
    try:
        out = decoder.decompress(section[reader.pos:], max_length=size + 1)
    except (lzma.LZMAError, EOFError) as exc:
        raise PatchError('xdelta patch is damaged') from exc
    if len(out) != size:
        raise PatchError('xdelta patch is damaged')
    return out


def _default_code_table() -> list[tuple[tuple[int, int, int], tuple[int, int, int]]]:
    """RFC 3284 section 5.6: (type, size, mode) pairs for each opcode."""
    empty = (_NOOP, 0, 0)
    table = [((_RUN, 0, 0), empty)]
    table += [((_ADD, size, 0), empty) for size in range(0, 18)]
    for mode in range(9):
        table.append(((_COPY, 0, mode), empty))
        table += [((_COPY, size, mode), empty) for size in range(4, 19)]
    for mode in range(6):
        for add in range(1, 5):
            table += [((_ADD, add, 0), (_COPY, size, mode)) for size in (4, 5, 6)]
    for mode in range(6, 9):
        table += [((_ADD, add, 0), (_COPY, 4, mode)) for add in range(1, 5)]
    table += [((_COPY, 4, mode), (_ADD, 1, 0)) for mode in range(9)]
    assert len(table) == 256
    return table


_CODE_TABLE = _default_code_table()


class _Reader:
    __slots__ = ('data', 'pos', 'end')

    def __init__(self, data: bytes, pos: int = 0, end: int | None = None):
        self.data, self.pos = data, pos
        self.end = len(data) if end is None else end

    def byte(self) -> int:
        if self.pos >= self.end:
            raise PatchError('xdelta patch ends early')
        value = self.data[self.pos]
        self.pos += 1
        return value

    def varint(self) -> int:
        value = 0
        for _ in range(10):
            byte = self.byte()
            value = (value << 7) | (byte & 0x7F)
            if not byte & 0x80:
                return value
        raise PatchError('xdelta patch has a bad number')

    def take(self, size: int) -> bytes:
        if size < 0 or self.pos + size > self.end:
            raise PatchError('xdelta patch ends early')
        chunk = self.data[self.pos:self.pos + size]
        self.pos += size
        return chunk


def apply_vcdiff(rom: bytes, patch: bytes, max_bytes: int = DEFAULT_MAX_BYTES) -> bytes:
    reader = _Reader(patch)
    if reader.take(4)[:3] != b'\xd6\xc3\xc4':
        raise PatchError('Not an xdelta patch')
    indicator = reader.byte()
    secondary = None
    if indicator & 0x01:
        secondary = reader.byte()
    if indicator & 0x02:
        raise PatchError('This xdelta patch uses a custom code table, which is not supported')
    if indicator & 0x04:
        reader.take(reader.varint())
    out = bytearray()
    decoders: dict[int, lzma.LZMADecompressor] = {}
    while reader.pos < reader.end:
        win = reader.byte()
        if win & _VCD_SOURCE and win & _VCD_TARGET:
            raise PatchError('xdelta window has both source and target segments')
        segment = b''
        if win & (_VCD_SOURCE | _VCD_TARGET):
            size = reader.varint()
            position = reader.varint()
            base = rom if win & _VCD_SOURCE else out
            if position + size > len(base):
                raise PatchMismatch('This patch was made for a different version of the ROM')
            segment = bytes(base[position:position + size])
        reader.varint()  # length of the delta encoding
        target_len = reader.varint()
        if len(out) + target_len > max_bytes:
            raise PatchError('Patched ROM would be too large')
        compressed = reader.byte()
        if compressed and secondary != _LZMA_ID:
            raise PatchError(
                'This xdelta patch uses DJW or FGK compression. Re-create it with "xdelta3 -S lzma" or "-S none".'
            )
        data_len, inst_len, addr_len = reader.varint(), reader.varint(), reader.varint()
        checksum = int.from_bytes(reader.take(4), 'big') if win & _VCD_ADLER32 else None
        sections = []
        for bit, length in ((0x01, data_len), (0x02, inst_len), (0x04, addr_len)):
            raw = reader.take(length)
            if compressed & bit:
                decoder = decoders.setdefault(bit, lzma.LZMADecompressor())
                raw = _unlzma(raw, max_bytes, decoder)
            sections.append(_Reader(raw))
        data, inst, addr = sections
        window = bytearray()
        near = [0] * _NEAR
        same = [0] * (_SAME * 256)
        next_near = 0
        seg_len = len(segment)
        while inst.pos < inst.end:
            for kind, size, mode in _CODE_TABLE[inst.byte()]:
                if kind == _NOOP:
                    continue
                if size == 0:
                    size = inst.varint()
                # An instruction may not grow the window past the size the
                # header declared, or a few bytes of patch could ask for
                # gigabytes of output.
                if len(window) + size > target_len:
                    raise PatchError('xdelta window has the wrong size')
                if kind == _ADD:
                    window += data.take(size)
                elif kind == _RUN:
                    window += data.take(1) * size
                else:
                    here = seg_len + len(window)
                    if mode == 0:
                        address = addr.varint()
                    elif mode == 1:
                        address = here - addr.varint()
                    elif mode < 2 + _NEAR:
                        address = near[mode - 2] + addr.varint()
                    else:
                        address = same[(mode - 2 - _NEAR) * 256 + addr.byte()]
                    near[next_near] = address
                    next_near = (next_near + 1) % _NEAR
                    same[address % (_SAME * 256)] = address
                    if address < 0 or address >= here:
                        raise PatchError('xdelta patch copies from outside the window')
                    if address + size <= seg_len:
                        window += segment[address:address + size]
                    else:
                        for i in range(size):
                            src = address + i
                            window.append(segment[src] if src < seg_len else window[src - seg_len])
        if len(window) != target_len:
            raise PatchError('xdelta window has the wrong size')
        if checksum is not None and (zlib.adler32(bytes(window)) & 0xFFFFFFFF) != checksum:
            raise PatchMismatch('This patch was made for a different version of the ROM')
        out += window
    return bytes(out)


# ---------------------------------------------------------------- entry point

_IN_MEMORY = {'ips': apply_ips, 'bps': apply_bps, 'ups': apply_ups, 'xdelta': apply_vcdiff}


def apply_patch_file(
    rom_path: str, patch_path: str, out_path: str, *, max_bytes: int = DEFAULT_MAX_BYTES,
    max_copy_bytes: int | None = None,
) -> str:
    """Write the patched ROM to ``out_path``; returns the format applied.

    ``max_bytes`` bounds what is held in memory. PPF patches a disc image as a
    copy on disk instead; ``max_copy_bytes`` bounds that copy when given.
    """
    patch_size = os.path.getsize(patch_path)
    if patch_size > max_bytes:
        raise PatchError('The patch file is too large')
    patch = Path(patch_path).read_bytes()
    kind = detect_format(patch[:8])
    if kind is None:
        raise PatchError('Unknown patch format')
    if kind == 'ppf':
        if max_copy_bytes is not None and os.path.getsize(rom_path) > max_copy_bytes:
            raise PatchError('The disc image is too large to patch here')
        tmp = f'{out_path}.part'
        try:
            apply_ppf_file(rom_path, patch, tmp)
            os.replace(tmp, out_path)
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)
        return kind
    if os.path.getsize(rom_path) > max_bytes:
        raise PatchError('The ROM is too large to patch here')
    result = _IN_MEMORY[kind](Path(rom_path).read_bytes(), patch, max_bytes)
    tmp = f'{out_path}.part'
    Path(tmp).write_bytes(result)
    os.replace(tmp, out_path)
    return kind
