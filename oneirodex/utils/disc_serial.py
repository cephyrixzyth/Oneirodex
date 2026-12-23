"""Disc serials: the product code a disc carries, read without hashing it.

A disc image names itself. A PlayStation disc boots ``SLUS_005.94``, a PSP UMD
carries ``ULUS-10041`` in ``UMD_DATA.BIN``, and a GameCube or Wii disc starts
with its six-character game id (``GALE01``). Compressed and converted images
(RVZ, WBFS, a re-ripped ISO) no longer hash to the reference dump, but they
keep that code, so it identifies the disc when checksums cannot.

Two readers, cheapest first:

* :func:`serial_from_label` reads a code written in the file or folder name
  (``Game [SLUS-00594].chd``, ``BLUS30443``, ``Game [GALE01]``).
* :func:`read_disc_serial` reads it from the image: a few sectors at the
  start, never the whole file.

Every failure (unknown container, short file, not a disc) is ``None``.
"""

from __future__ import annotations

import os
import re
import struct
from pathlib import Path
from typing import BinaryIO

SECTOR = 2048
RAW_SECTOR = 2352
_RAW_SYNC = b'\x00' + b'\xff' * 10 + b'\x00'
# A directory or boot file larger than this is not what we are looking for.
_MAX_READ = 64 * 1024

SONY_DISC_PLATFORMS = frozenset({'PSX', 'PS2'})
SONY_LABEL_PLATFORMS = frozenset({'PSX', 'PS2', 'PS3', 'PSP', 'PSVITA'})
NINTENDO_DISC_PLATFORMS = frozenset({'NGC', 'WII'})
SERIAL_PLATFORMS = SONY_LABEL_PLATFORMS | NINTENDO_DISC_PLATFORMS

# Sony product codes: four letters and five digits, written SLUS-00594,
# SLUS_005.94, SLUS00594 or (Vita) PCSE00001.
_SONY_PREFIX = (
    r'(?:S[CL][A-Z]{2}|P[ABCE]PX|SIPS|ESPM|TCPS|TLES|'   # PlayStation, PlayStation 2
    r'U[CL][A-Z]{2}|NP[A-Z]{2}|'                               # PSP, PSN
    r'B[CL][A-Z]{2}|MRTC|'                                     # PlayStation 3
    r'PCS[A-Z])'                                               # PS Vita
)
_SONY_LABEL = re.compile(
    rf'(?<![A-Za-z0-9])({_SONY_PREFIX})[-_ ]?(\d{{3}})[._]?(\d{{2}})(?![0-9])',
)
_SONY_BOOT = re.compile(
    rb'BOOT2?\s*=\s*cdrom0?:\\*([A-Z]{4})[_-](\d{3})\.?(\d{2})', re.IGNORECASE,
)
_SONY_BOOT_FILE = re.compile(r'^([A-Z]{4})[_-](\d{3})\.(\d{2})$')
# Six-character GameCube / Wii id in brackets, the way Dolphin names folders.
_NINTENDO_LABEL = re.compile(r'\[([A-Z0-9]{6})\]')
_NINTENDO_ID = re.compile(rb'^[A-Z0-9]{6}$')
_WII_MAGIC = b'\x5d\x1c\x9e\xa3'
_GC_MAGIC = b'\xc2\x33\x9f\x3d'
# Where the disc header (game id first) sits in each container.
_NINTENDO_HEADER_OFFSET = {
    '.iso': 0, '.gcm': 0, '.wbfs': 0x200, '.ciso': 0x8000, '.rvz': 0x58, '.wia': 0x58,
}
_SONY_IMAGE_SUFFIXES = frozenset({'.iso', '.bin', '.img', '.mdf'})


def normalize_serial(raw: str | None) -> str:
    """``SLUS-00594`` / ``SLUS_005.94`` / ``slus 00594`` -> ``SLUS00594``."""
    return re.sub(r'[^A-Z0-9]', '', (raw or '').upper())


def _platform_key(platform) -> str:
    return (getattr(platform, 'name', platform) or '').strip().upper()


def supports_serials(platform) -> bool:
    return _platform_key(platform) in SERIAL_PLATFORMS


def serial_from_label(label: str | None, platform) -> str | None:
    """Serial written in a file or folder name, or None. Two different codes are no answer."""
    key = _platform_key(platform)
    text = os.path.basename((label or '').rstrip('\\/'))
    if not text:
        return None
    found: set[str] = set()
    if key in SONY_LABEL_PLATFORMS:
        found = {''.join(match.groups()).upper() for match in _SONY_LABEL.finditer(text.upper())}
    elif key in NINTENDO_DISC_PLATFORMS:
        found = set(_NINTENDO_LABEL.findall(text))
    return found.pop() if len(found) == 1 else None


# --- ISO 9660, just enough to read one root file --------------------------


class _Iso:
    """Sector reader over a plain (2048) or raw (2352 bytes per sector) image."""

    def __init__(self, handle: BinaryIO):
        self.handle = handle
        self.sector_size, self.data_offset = SECTOR, 0
        handle.seek(0)
        head = handle.read(16)
        if head[:12] == _RAW_SYNC:
            # Mode 1 keeps its data after a 16-byte header, mode 2 (XA) after 24.
            self.sector_size = RAW_SECTOR
            self.data_offset = 24 if head[15:16] == b'\x02' else 16

    def read(self, lba: int, length: int) -> bytes:
        out = bytearray()
        length = min(max(length, 0), _MAX_READ)
        while len(out) < length:
            self.handle.seek(lba * self.sector_size + self.data_offset)
            chunk = self.handle.read(SECTOR)
            if not chunk:
                break
            out += chunk
            lba += 1
        return bytes(out[:length])

    def root_files(self) -> dict[str, tuple[int, int]]:
        """``{NAME: (lba, size)}`` for the files in the root directory."""
        volume = self.read(16, SECTOR)
        if volume[:6] != b'\x01CD001':
            return {}
        record = volume[156:190]
        root_lba, root_size = struct.unpack_from('<I', record, 2)[0], struct.unpack_from('<I', record, 10)[0]
        data = self.read(root_lba, root_size)
        files: dict[str, tuple[int, int]] = {}
        pos = 0
        while pos + 33 < len(data):
            size = data[pos]
            if size == 0:
                # Records never span sectors; the rest of this one is padding.
                pos = (pos // SECTOR + 1) * SECTOR
                continue
            name_len = data[pos + 32]
            name = data[pos + 33:pos + 33 + name_len].decode('ascii', errors='ignore')
            if not data[pos + 25] & 0x02 and name:
                files[name.split(';', 1)[0].upper()] = (
                    struct.unpack_from('<I', data, pos + 2)[0],
                    struct.unpack_from('<I', data, pos + 10)[0],
                )
            pos += size
        return files


def _sony_disc_serial(handle: BinaryIO) -> str | None:
    iso = _Iso(handle)
    files = iso.root_files()
    if 'SYSTEM.CNF' in files:
        lba, size = files['SYSTEM.CNF']
        match = _SONY_BOOT.search(iso.read(lba, min(size, SECTOR)))
        if match:
            return b''.join(match.groups()).decode('ascii').upper()
    # Early PlayStation discs have no SYSTEM.CNF; the boot file is the code.
    named = {''.join(m.groups()) for m in map(_SONY_BOOT_FILE.match, files) if m}
    return named.pop() if len(named) == 1 else None


def _psp_disc_serial(handle: BinaryIO) -> str | None:
    iso = _Iso(handle)
    files = iso.root_files()
    if 'UMD_DATA.BIN' not in files:
        return None
    lba, size = files['UMD_DATA.BIN']
    code = iso.read(lba, min(size, 64)).split(b'|', 1)[0].decode('ascii', errors='ignore')
    serial = normalize_serial(code)
    return serial if re.fullmatch(r'[A-Z]{4}\d{5}', serial) else None


def _nintendo_disc_id(handle: BinaryIO, suffix: str) -> str | None:
    offset = _NINTENDO_HEADER_OFFSET.get(suffix)
    if offset is None:
        return None
    handle.seek(offset)
    header = handle.read(0x20)
    if len(header) < 0x20 or not _NINTENDO_ID.match(header[:6]):
        return None
    if header[0x18:0x1c] != _WII_MAGIC and header[0x1c:0x20] != _GC_MAGIC:
        return None
    return header[:6].decode('ascii')


def _cue_data_file(cue: Path) -> Path | None:
    """The first FILE a cue sheet names, when it sits beside the sheet."""
    try:
        text = cue.read_text(encoding='utf-8', errors='replace')[:_MAX_READ]
    except OSError:
        return None
    match = re.search(r'^\s*FILE\s+"([^"]+)"', text, re.IGNORECASE | re.MULTILINE)
    if not match:
        return None
    name = match.group(1)
    if name != os.path.basename(name.replace('\\', '/')):
        return None
    return cue.parent / name


# Which file stands for the disc when a game folder holds several.
_FOLDER_IMAGE_SUFFIXES = ('.cue', '.iso', '.rvz', '.wbfs', '.gcm', '.ciso', '.wia')


def _image_file(path: str | Path) -> Path | None:
    """The plain file a library path stands for, following a cue sheet."""
    from oneirodex.utils.rom_hash import resolve_hashable_file
    from oneirodex.utils.security import is_plain_file_within

    image = resolve_hashable_file(path)
    root = Path(path)
    if image is None and root.is_dir() and not root.is_symlink():
        # A cue sheet beside its tracks: the folder is not one file, the disc is.
        for suffix in _FOLDER_IMAGE_SUFFIXES:
            found = [
                child for child in root.iterdir()
                if child.suffix.lower() == suffix and is_plain_file_within(root, child)
            ]
            if found:
                image = found[0] if len(found) == 1 else None
                break
    if image is not None and image.suffix.lower() == '.cue':
        data = _cue_data_file(image)
        image = data if data is not None and is_plain_file_within(image.parent, data) else None
    return image


def read_disc_serial(path: str | Path | None, platform) -> str | None:
    """Serial read from the disc image at ``path``, or None."""
    key = _platform_key(platform)
    if not path or key not in SERIAL_PLATFORMS:
        return None
    try:
        image = _image_file(path)
        if image is None:
            return None
        suffix = image.suffix.lower()
        with open(image, 'rb') as handle:
            if key in NINTENDO_DISC_PLATFORMS:
                return _nintendo_disc_id(handle, suffix)
            if suffix not in _SONY_IMAGE_SUFFIXES:
                return None
            if key in SONY_DISC_PLATFORMS:
                return _sony_disc_serial(handle)
            if key == 'PSP':
                return _psp_disc_serial(handle)
    except (OSError, struct.error, ValueError):
        return None
    return None


def disc_serial_for(path: str | Path | None, platform) -> str | None:
    """A disc's serial: from the image when it can be read, else from its name."""
    if not supports_serials(platform):
        return None
    return read_disc_serial(path, platform) or serial_from_label(str(path or ''), platform)
