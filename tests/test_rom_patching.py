"""ROM patch formats applied on the server (INSP-20)."""

import base64
import zlib

import pytest

from oneirodex.utils import rom_patching as rp

ROM = bytes(range(256)) * 64
_target = bytearray(ROM)
_target[1000:1010] = b'HELLOWORLD'
_target[9000:9004] = b'ABCD'
_target += b'tail' * 10
TARGET = bytes(_target)

# xdelta3 3.0.11: `-e -s s_a.bin s_b.bin` (LZMA secondary) and `-S none`.
XDELTA_LZMA = base64.b64decode(
    '1sPEAAUCEXNfYi5iaW4vL3NfYS5iaW4vBcYoAGiBgCgDLioFhujsmRL9N3pYWgAAAP8S2UECACEBDAAAAI+YQZwBABFI'
    'RUxMT1dPUkxEQUJDRHRhaWwO/Td6WFoAAAD/EtlBAgAhAQwAAACPmEGcAQANE4doCxO+NgVDuVQFIyQAh3I6BA=='
)
XDELTA_NONE = base64.b64decode(
    '1sPEAAQRc19iLmJpbi8vc19hLmJpbi8FxigAMIGAKAASDgWG6OyZSEVMTE9XT1JMREFCQ0R0YWlsE4doCxO+NgVDuVQF'
    'IyQAh3I6BA=='
)


def _varint(value: int) -> bytes:
    out = bytearray()
    while True:
        byte = value & 0x7F
        value >>= 7
        if value == 0:
            out.append(0x80 | byte)
            return bytes(out)
        out.append(byte)
        value -= 1


def _with_footer(body: bytes, source: bytes, target: bytes) -> bytes:
    body += (zlib.crc32(source) & 0xFFFFFFFF).to_bytes(4, 'little')
    body += (zlib.crc32(target) & 0xFFFFFFFF).to_bytes(4, 'little')
    return body + (zlib.crc32(body) & 0xFFFFFFFF).to_bytes(4, 'little')


def _bps(source: bytes, target: bytes) -> bytes:
    """Minimal encoder: SourceRead where bytes match, TargetRead otherwise."""
    body = bytearray(b'BPS1' + _varint(len(source)) + _varint(len(target)) + _varint(0))
    i = 0
    while i < len(target):
        same = i < len(source) and source[i] == target[i]
        j = i
        while j < len(target) and (j < len(source) and source[j] == target[j]) == same:
            j += 1
        body += _varint(((j - i - 1) << 2) | (0 if same else 1))
        if not same:
            body += target[i:j]
        i = j
    return _with_footer(bytes(body), source, target)


def _ups(source: bytes, target: bytes) -> bytes:
    body = bytearray(b'UPS1' + _varint(len(source)) + _varint(len(target)))
    padded = source.ljust(len(target), b'\0')
    i = last = 0
    while i < len(target):
        if padded[i] == target[i]:
            i += 1
            continue
        body += _varint(i - last)
        while i < len(target) and padded[i] != target[i]:
            body.append(padded[i] ^ target[i])
            i += 1
        body.append(0)
        i += 1
        last = i
    return _with_footer(bytes(body), source, target)


def _ips(records: list[tuple[int, bytes]], rle: tuple[int, int, int] | None = None) -> bytes:
    out = bytearray(b'PATCH')
    for offset, data in records:
        out += offset.to_bytes(3, 'big') + len(data).to_bytes(2, 'big') + data
    if rle:
        offset, count, value = rle
        out += offset.to_bytes(3, 'big') + b'\0\0' + count.to_bytes(2, 'big') + bytes([value])
    return bytes(out + b'EOF')


def _ppf(version: int, records: list[tuple[int, bytes]], undo: bool = False) -> bytes:
    head = f'PPF{version}0'.encode() + bytes([version - 1]) + b'Test patch'.ljust(50)
    if version == 1:
        wide = False
    elif version == 2:
        head += (0).to_bytes(4, 'little') + b'\0' * 1024
        wide = False
    else:
        head += bytes([0, 0, 1 if undo else 0, 0])
        wide = True
    body = bytearray(head)
    for offset, data in records:
        body += offset.to_bytes(8 if wide else 4, 'little') + bytes([len(data)]) + data
        if undo:
            body += b'\0' * len(data)
    return bytes(body + b'@BEGIN_FILE_ID.DIZhello@END_FILE_ID.DIZ' + (5).to_bytes(2, 'little'))


def test_detects_formats():
    assert rp.detect_format(b'PATCH') == 'ips'
    assert rp.detect_format(b'BPS1') == 'bps'
    assert rp.detect_format(b'UPS1') == 'ups'
    assert rp.detect_format(b'PPF30') == 'ppf'
    assert rp.detect_format(XDELTA_NONE[:8]) == 'xdelta'
    assert rp.detect_format(b'nope') is None


def test_ips_records_rle_and_growth():
    patch = _ips([(1000, b'HELLOWORLD'), (len(ROM), b'XY')], rle=(5, 3, 0xAA))
    out = rp.apply_ips(ROM, patch)
    assert out[1000:1010] == b'HELLOWORLD'
    assert out[5:8] == b'\xaa\xaa\xaa'
    assert out[-2:] == b'XY'
    with pytest.raises(rp.PatchError):
        rp.apply_ips(ROM, _ips([(1, b'x' * 10)]), max_bytes=5)


def test_bps_and_header_retry_and_mismatch():
    patch = _bps(ROM, TARGET)
    assert rp.apply_bps(ROM, patch) == TARGET
    # A copier header in front of the dump is dropped.
    assert rp.apply_bps(b'\0' * 512 + ROM, patch) == TARGET
    with pytest.raises(rp.PatchMismatch):
        rp.apply_bps(ROM[::-1], patch)
    damaged = patch[:10] + bytes([patch[10] ^ 1]) + patch[11:]
    with pytest.raises(rp.PatchError, match='damaged'):
        rp.apply_bps(ROM, damaged)


def test_ups_both_directions():
    patch = _ups(ROM, TARGET)
    assert rp.apply_ups(ROM, patch) == TARGET
    assert rp.apply_ups(TARGET, patch) == ROM
    with pytest.raises(rp.PatchMismatch):
        rp.apply_ups(ROM[::-1], patch)


def test_xdelta_plain_and_lzma():
    assert rp.apply_vcdiff(ROM, XDELTA_NONE) == TARGET
    assert rp.apply_vcdiff(ROM, XDELTA_LZMA) == TARGET
    with pytest.raises(rp.PatchMismatch):
        rp.apply_vcdiff(bytes(len(ROM)), XDELTA_NONE)


def test_xdelta_refuses_djw_sections():
    # Same patch, but naming DJW (1) as the compressor of its compressed sections.
    djw = XDELTA_LZMA[:5] + b'\x01' + XDELTA_LZMA[6:]
    with pytest.raises(rp.PatchError, match='DJW'):
        rp.apply_vcdiff(ROM, djw)


@pytest.mark.parametrize('version,undo', [(1, False), (2, False), (3, False), (3, True)])
def test_ppf_versions(tmp_path, version, undo):
    rom = tmp_path / 'disc.bin'
    rom.write_bytes(ROM)
    out = tmp_path / 'out.bin'
    rp.apply_ppf_file(str(rom), _ppf(version, [(1000, b'HELLOWORLD'), (9000, b'ABCD')], undo),
                      str(out))
    assert out.read_bytes() == TARGET[:len(ROM)]
    assert rom.read_bytes() == ROM


def test_apply_patch_file_dispatches(tmp_path):
    rom = tmp_path / 'game.sfc'
    rom.write_bytes(ROM)
    for name, data in (('a.xdelta', XDELTA_LZMA), ('b.bps', _bps(ROM, TARGET)),
                       ('c.ups', _ups(ROM, TARGET))):
        patch = tmp_path / name
        patch.write_bytes(data)
        out = tmp_path / f'{name}.out'
        rp.apply_patch_file(str(rom), str(patch), str(out))
        assert out.read_bytes() == TARGET
    bad = tmp_path / 'bad.ips'
    bad.write_bytes(b'garbage')
    with pytest.raises(rp.PatchError, match='Unknown'):
        rp.apply_patch_file(str(rom), str(bad), str(tmp_path / 'x'))

