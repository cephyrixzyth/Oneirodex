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



# xdelta3 3.0.11: `-e -A -S lzma -W 16384` over a 48 KB file, so the patch has
# three windows. xdelta3 continues one LZMA stream per section across windows.
def _multi_window_pair() -> tuple[bytes, bytes]:
    import hashlib

    source = b''.join(hashlib.sha256(i.to_bytes(4, 'big')).digest() for i in range(1500))
    target = bytearray(source)
    for i in range(0, len(target), 700):
        target[i:i + 24] = hashlib.sha256(b't%d' % i).digest()[:24]
    return source, bytes(target)


XDELTA_LZMA_WINDOWS = base64.b64decode(
    '1sPEAAECBf9oGIVVgYAAB4RcPTDcbttOhD/9N3pYWgAAAP8S2UECACEBDAAAAI+YQZwBAj5RLyato8PWNKw8axK3szy1'
    'C7CWPD9tmSRyHZBcAo00RnTH3F2gKS6oc9lsyJ8q13db7SB6bDyGInD3fGgvCPT/d13jmADk4FPiYKa+qR+ECEIwihvL'
    'v2Sw5S1/1jBMC9lAPLzAg6alyMjO1zcP5FzWhqGa5f/bP/oAywMsLGGlUwiXsyFp+iEkQVRqPed22JIXNs8jPpUg6wGV'
    'X7skwKaMy7d68SJ6b6G6Hw5fA0AJnOvW2n1LzwT31k+BIP/w4yJJW5rTKyXbqC+qgibPMf+JUaEgZpUhqEO8TIwBSi5f'
    '0ObLzg6fRQ4bb75iXIUG7HYUDtA/hKV3ak7JMRRlwFfzmRSmZZfTlRr7s+zb0bk0Guzu2KHMZiodNdczW4sny4sOAB1G'
    'rfit42/YMYTQehiMrjzCVNHcY6FZfuakFZdnFWZGfvNOnEmjbvSW/el5crXl9tjGWhvseNPaRqFh2JX8UGFq7oWQdoZH'
    'AuLQB0vqgPQ+qLeqEuZgUtpLu4x6lHnCK1/8aPhAVVbS3Zj/AMF7KxBlRZ3bowD+pxEaYempuHUkaJR1P8yyFbs1fIQw'
    'jF55KUDY/rYCLzLyt2heB+HWVwFWNFfbHus5XkQqLZESqxjyTigSoHtwE3C35ozai1QylilI3xasrT1iWf+zemKCVZFx'
    'cDxcC7XjdF1prIQkXLIKrBEBapkOLHuwQzHxvOix3VkoQsLwcKdvnCHKjNsDcw1XrXKyXd8LKyiDtdNCMTgHI/oLyz/W'
    'dAOGqMVwC3j9N3pYWgAAAP8S2UECACEBDAAAAI+YQZzgAHcAHV0AAIanAwL4DU581qvTtoYKekoYmOLI45wDnIjqAAAv'
    '/Td6WFoAAAD/EtlBAgAhAQwAAACPmEGc4AAuABBdAAAiPNBDIF1+Oqh/I/Mq4AAFgYAAgYAAhF+BgAAHhC0VEerVxTiE'
    'KAICJxG/2kmp0VNdul46iEbFgbW9uDBna+owugoKmt7qVffkQGUZ6Ne55n+1erg2SbKa4JwroBif9eldCXPa04ZVonF+'
    '/ur8Unq3xscEpH8V5vcmvkPiLn9beX/3+8q9JLEdEG8Gk4GcNGQMPJ9B2+fX8OkrfxvyDRa2puvJote1xTbf75b+VziW'
    'j0CcCyMW4ambCW7wMPrNsqGttyWu0Jf71ia2glNVP0/zCSv1U+icnPKAzgtuA87DK4M+uTbvHoxZPF9cRyFqG4TsSb1v'
    '5rKshfnY2aIYNu6YzfcR82MnKSUZlcu+usWFjJWgkHOfbRr5Tduak9srHuigKz1ezyZU3djIW/GU2tzVUs/Wz9Xc4Fec'
    'TA+VEmuQ2mY/aaSOT0dxJK3iZAKOLOzv2iBOcn25osRm314Fsozl6Va6kyE2N5BcCs5LUj+1NbwffShoqbkKDrgoGU1p'
    'qHSZiRoOVG/vxt9J+qbz6ap46pG1c26IhTPtTzi4srdKqvDC88bx1JivDMiUL1/lHhauEcUE+fMMs+TkCBucUTa6IGsq'
    '19ME8iFOWVvruCStfyXDp/Xjg8JxrHB5pB29uzsXp3C07rPtWIeO+EPjpoOENSAlaK6ufL4sjjxwE4MqjtLBb6CQxcIo'
    '/Gojd4P6f7YPj67xl3aVW2SXRV9bpCdDtfT/MvsX9GKSx3rq2/y+mac3bFd/j4W31YpiWiu4hzx7gygDtkOdfW1coQZN'
    'U+OQ2naAAHUADgALfTNLzhhP88LXp9KEAC+AAC4ACgAAINLoif+F/KAABfcAgoAAhEP3AAeEFRIRquHvpIQQAgIP9vjz'
    'Px+//HGb7VYy1w5NixVwMrQMHA9eW76F1Vx1p7vl22vRMTPzYUH4aaYRZ7ik49amSZKnIo8ZUFFnzvMMktbyl3iWhYb2'
    'DJB2RP5E2LNpFI1JcsKhyH8E5OnbIleIbAPASERWixhUTEQaPVvZ/fYM6VNMkFqqD6LtI9mBSvnsvVUFG8YiO6OhOhNg'
    'Y35uk/9qCCZz4zfyv6pLGIoqwryFw5ROUti3zry12afafxSE1upi05LkjiDgKwttc3j6yAhFS4u6UX1UQzMqgnXguP8W'
    'eUYjMeE7rbVRUjJCZW6V+UGePHUFRR1Feyni5/gTcZmh4eaRbRGEMdb1+r+y4ZPoo3DD4TSPmjipzbQX0iC9EqPKem92'
    '3xh8D+3crn1zZa9tHi5aW5w2tI/DcKetfR0NU2gFGbmqYTKnnJkBe8PEuY/+hTTIgzRHZC1OpmcDjWr10gTXQeDjVltN'
    'LqIGFRE8kFIVqZ0ufXmUTYsvgJriy209lBb8zGIGIFtNyV9meokChjzyDsLFBb+8QNkoXsXvDWhE1J2AaWdE6tbfzpkP'
    '1Kf42rzSEEmO8wrrjqTWg4+f+pI9zZm8RPVePtil5GqFTXgUpxYirNoL52iPQIg7xMk0kHjxycqNwUrqZ8aPsf9wkQ9B'
    'Xq4bzm5baC0U6D25nm3ceq/ZfcMsp2yxPvohjD4RQulQ2ADsz6dVB3d7cYAAcAALAAmh9wFGiSkMZxoALYAALAAKAAAo'
    'FHuMXZWkvQA='
)


def test_xdelta_lzma_across_several_windows():
    source, target = _multi_window_pair()
    assert rp.apply_vcdiff(source, XDELTA_LZMA_WINDOWS) == target


def test_ups_many_blocks_is_not_quadratic():
    source = bytes(300_000)
    target = bytes(1 if i % 2 else 0 for i in range(300_000))
    assert rp.apply_ups(source, _ups(source, target)) == target


def test_bps_refuses_source_read_past_the_rom():
    patch = bytearray(b'BPS1')
    patch += _varint(4) + _varint(8) + _varint(0)
    patch += _varint((8 - 1) << 2)  # SourceRead 8 bytes from a 4-byte source
    rom = b'ABCD'
    patch += zlib.crc32(rom).to_bytes(4, 'little') + bytes(4)
    patch += zlib.crc32(bytes(patch)).to_bytes(4, 'little')
    with pytest.raises(rp.PatchError):
        rp.apply_bps(rom, bytes(patch))
