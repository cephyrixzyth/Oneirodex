"""Patch instructions cannot ask for more output than the patch declares."""
import zlib

import pytest

from oneirodex.utils import rom_patching as rp


def _varint(value):
    out = [value & 0x7F]
    value >>= 7
    while value:
        out.append((value & 0x7F) | 0x80)
        value >>= 7
    return bytes(reversed(out))


def _vcdiff_window(target_len, data, inst):
    body = _varint(target_len) + b'\x00' + _varint(len(data)) + _varint(len(inst)) + _varint(0) + data + inst
    return b'\xd6\xc3\xc4\x00\x00' + b'\x00' + _varint(len(body)) + body


def test_xdelta_run_longer_than_the_window_is_refused_before_allocating():
    # Opcode 0 is RUN with its size in the instruction stream.
    patch = _vcdiff_window(16, b'A', b'\x00' + _varint(8 * 1024 ** 3))
    with pytest.raises(rp.PatchError, match='wrong size'):
        rp.apply_vcdiff(b'', patch)


def test_xdelta_run_of_the_declared_size_still_applies():
    patch = _vcdiff_window(16, b'A', b'\x00' + _varint(16))
    assert rp.apply_vcdiff(b'', patch) == b'A' * 16


def _bps_number(value):
    out = bytearray()
    while True:
        low = value & 0x7F
        value >>= 7
        if value == 0:
            out.append(0x80 | low)
            return bytes(out)
        out.append(low)
        value -= 1


def test_bps_overlapping_target_copy_repeats_the_pattern():
    source = b''
    target = b'ab' + b'ab' * 50
    body = b'BPS1' + _bps_number(0) + _bps_number(len(target)) + _bps_number(0)
    body += _bps_number(((2 - 1) << 2) | 1) + b'ab'            # TargetRead 2 bytes
    body += _bps_number(((100 - 1) << 2) | 3) + _bps_number(0)  # TargetCopy from offset 0
    body += zlib.crc32(source).to_bytes(4, 'little') + zlib.crc32(target).to_bytes(4, 'little')
    patch = body + zlib.crc32(body).to_bytes(4, 'little')
    assert rp.apply_bps(source, patch) == target
