"""Read PlayStation and PlayStation 2 memory card images, one save per game.

A shared card holds the saves of many games in one file. This lists them, ties
each to a game by the product code in its folder name, and hands out one save
as the single-save file other tools import: ``.mcs`` for PlayStation, ``.psu``
for PlayStation 2. Cards are only read, never written.
"""
from __future__ import annotations

import re
import struct
from dataclasses import dataclass, field
from datetime import datetime

PS1_CARD = 128 * 1024
PS1_BLOCK = 8 * 1024
PS2_MAGIC = b'Sony PS2 Memory Card Format '
MAX_CARD = 80 * 1024 * 1024
_CODE = re.compile(r'(S[A-Z]{3}|PAPX|PBPX|ESPM)[-_ ]?(\d{3})[._]?(\d{2})')


class CardError(ValueError):
    pass


@dataclass
class CardSave:
    name: str           # the save's own folder or file name on the card
    title: str
    code: str | None    # SLUS-00594
    size_bytes: int
    modified: datetime | None = None
    data: bytes = field(default=b'', repr=False)


def product_code(name: str) -> str | None:
    match = _CODE.search(name.upper())
    return f'{match[1]}-{match[2]}{match[3]}' if match else None


def _shift_jis(raw: bytes) -> str:
    import unicodedata

    text = raw.split(b'\0\0')[0] if b'\0\0' in raw else raw
    text = text.rstrip(b'\0').decode('shift_jis', errors='replace')
    # Titles use full-width letters; the usual ones read and search better.
    return ' '.join(unicodedata.normalize('NFKC', text).replace('\ufffd', '').split())


def read_card(data: bytes) -> tuple[str, list[CardSave]]:
    """``('ps1' | 'ps2', saves)``, or CardError when this is no card."""
    if len(data) == PS1_CARD and data[:2] == b'MC':
        return 'ps1', _ps1_saves(data)
    if data.startswith(PS2_MAGIC) and len(data) <= MAX_CARD:
        return 'ps2', _ps2_saves(data)
    raise CardError('This is not a PlayStation or PlayStation 2 memory card')


# -- PlayStation: 1 directory block and 15 save blocks ------------------------

def _ps1_saves(data: bytes) -> list[CardSave]:
    found = []
    for slot in range(1, 16):
        frame = data[slot * 128:slot * 128 + 128]
        if frame[0] != 0x51:  # the first block of a save
            continue
        size, following = struct.unpack_from('<IH', frame, 4)
        name = frame[10:30].split(b'\0')[0].decode('ascii', errors='replace')
        chain, seen = [slot], {slot}
        while following < 15 and following + 1 not in seen:
            chain.append(following + 1)
            seen.add(following + 1)
            following = struct.unpack_from('<H', data, (following + 1) * 128 + 8)[0]
        body = b''.join(data[block * PS1_BLOCK:(block + 1) * PS1_BLOCK] for block in chain)
        title = _shift_jis(body[4:68]) if body[:2] == b'SC' else ''
        found.append(CardSave(
            name=name, title=title or name, code=product_code(name),
            size_bytes=size if 0 < size <= len(body) else len(body), data=frame + body,
        ))
    return found


# -- PlayStation 2: a small FAT file system -----------------------------------

class _Ps2Card:
    def __init__(self, data: bytes):
        fields = struct.unpack_from('<HHHHIIII', data, 40)
        self.page_size, self.pages_per_cluster, _block, _magic = fields[:4]
        self.clusters, self.alloc_offset, _alloc_end, self.root = fields[4:]
        if (self.page_size not in (512, 1024) or self.pages_per_cluster not in (1, 2, 4)
                or not 0 < self.clusters <= 1 << 17):
            raise CardError('This memory card is damaged')
        self.cluster_size = self.page_size * self.pages_per_cluster
        # Images made from a real card carry 16 spare bytes after each 512.
        spare = self.page_size // 32
        self.stride = self.page_size + (
            spare if len(data) >= self.clusters * self.pages_per_cluster * (self.page_size + spare) else 0)
        self.data = data
        self.ifc = struct.unpack_from('<32I', data, 80)

    def cluster(self, number: int) -> bytes:
        first = number * self.pages_per_cluster
        out = b''.join(self.data[page * self.stride:page * self.stride + self.page_size]
                       for page in range(first, first + self.pages_per_cluster))
        if len(out) != self.cluster_size:
            raise CardError('This memory card is cut short')
        return out

    def _next(self, number: int) -> int:
        per = self.cluster_size // 4
        indirect, offset = divmod(number, per)
        table, entry = divmod(indirect, per)
        if table >= 32:
            raise CardError('This memory card is damaged')
        fat = struct.unpack_from('<I', self.cluster(self.ifc[table]), entry * 4)[0]
        return struct.unpack_from('<I', self.cluster(fat), offset * 4)[0]

    def chain(self, first: int, length: int) -> bytes:
        out, number, steps = [], first, 0
        needed = -(-length // self.cluster_size)
        while steps < needed:
            if number >= self.clusters:
                raise CardError('This memory card is damaged')
            out.append(self.cluster(self.alloc_offset + number))
            steps += 1
            if steps < needed:
                link = self._next(number)
                if not link & 0x80000000 or link == 0xFFFFFFFF:
                    raise CardError('This memory card is damaged')
                number = link & 0x7FFFFFFF
        return b''.join(out)[:length]

    def directory(self, first: int, count: int) -> list[bytes]:
        if count > 4096:
            raise CardError('This memory card is damaged')
        raw = self.chain(first, count * 512)
        return [raw[i:i + 512] for i in range(0, len(raw), 512)]


def _ps2_time(entry: bytes) -> datetime | None:
    second, minute, hour, day, month, year = struct.unpack_from('<xBBBBBH', entry, 24)
    try:
        return datetime(year, month, day, hour, minute, second)
    except ValueError:
        return None


def _entry(entry: bytes) -> tuple[int, int, int, str]:
    mode, length = struct.unpack_from('<HxxI', entry, 0)
    return mode, length, struct.unpack_from('<I', entry, 16)[0], \
        entry[64:96].split(b'\0')[0].decode('ascii', errors='replace')


def _ps2_saves(data: bytes) -> list[CardSave]:
    try:
        card = _Ps2Card(data)
        top = card.directory(card.root, 1)[0]
        found, taken = [], 0
        for raw in card.directory(card.root, _entry(top)[1])[2:]:
            mode, count, first, name = _entry(raw)
            if not mode & 0x8000 or not mode & 0x20 or not name:  # in use, and a folder
                continue
            taken += count * 512
            children = card.directory(first, count)
            files, total, title = [], 0, ''
            for child in children[2:]:
                child_mode, length, start, child_name = _entry(child)
                if not child_mode & 0x8000 or not child_mode & 0x10:
                    continue
                taken += length
                if taken > len(data):  # entries that point at the same clusters over and over
                    raise CardError('This memory card is damaged')
                body = card.chain(start, length) if length else b''
                files.append((child, body))
                total += length
                if child_name.lower() == 'icon.sys' and body[:4] == b'PS2D':
                    title = _shift_jis(body[192:260])
            # .psu: the folder entry with its file count, "." and "..", then the files.
            head = bytearray(raw)
            struct.pack_into('<I', head, 4, len(files) + 2)
            parts = [bytes(head), *children[:2]]
            for child, body in files:
                parts += [child, body, b'\0' * (-len(body) % 1024)]
            found.append(CardSave(
                name=name, title=title or name, code=product_code(name), size_bytes=total,
                modified=_ps2_time(raw), data=b''.join(parts),
            ))
        return found
    except (struct.error, IndexError):
        raise CardError('This memory card is damaged') from None


# -- a member's cards ---------------------------------------------------------

def _card_files(user) -> list:
    """RetroArch files that may be a card: the right folder and a card's size."""
    from sqlalchemy import or_, select

    from oneirodex.models import RetroarchFile
    from oneirodex.runtime_native.db_session import native_db as db

    return list(db.session.execute(
        select(RetroarchFile).where(
            RetroarchFile.user_id == user.id, RetroarchFile.md5 != '',
            RetroarchFile.path.startswith('saves/'),
            or_(RetroarchFile.size_bytes == PS1_CARD, RetroarchFile.path.ilike('%.ps2'),
                RetroarchFile.path.ilike('%.bin')),
            RetroarchFile.size_bytes <= MAX_CARD,
        ).order_by(RetroarchFile.path)
    ).scalars())


def _games_by_code(user, codes: set[str]) -> dict[str, tuple[str, str]]:
    """Product code -> (uuid, name) for the member's PlayStation games."""
    from sqlalchemy import select
    from sqlalchemy.orm import joinedload

    from oneirodex.models import Game, Library
    from oneirodex.platform import LibraryPlatform
    from oneirodex.runtime_native.db_session import native_db as db
    from oneirodex.utils.disc_serial import disc_serial_for, normalize_serial
    from oneirodex.utils.library_acl import user_can_access_game

    wanted = {normalize_serial(code): code for code in codes}
    found: dict[str, tuple[str, str]] = {}
    if not wanted:
        return found
    for game in db.session.execute(
        select(Game).join(Library, Library.uuid == Game.library_uuid)
        .where(Library.platform.in_((LibraryPlatform.PSX, LibraryPlatform.PS2)))
        .options(joinedload(Game.library)).limit(5000)
    ).unique().scalars():
        if len(found) == len(wanted):
            break
        serial = disc_serial_for(game.full_disk_path, game.library.platform)
        code = wanted.get(normalize_serial(serial)) if serial else None
        if code and code not in found and user_can_access_game(user, game):
            found[code] = (game.uuid, game.name)
    return found


def _describe(user, cards: list[tuple[dict, str, list[CardSave]]]) -> list[dict]:
    games = _games_by_code(user, {save.code for _head, _kind, items in cards for save in items if save.code})
    return [{
        **head, 'system': kind,
        'saves': [{
            'index': index, 'name': save.name, 'title': save.title, 'code': save.code,
            'size_bytes': save.size_bytes,
            'modified': save.modified.isoformat() if save.modified else None,
            'game': ({'uuid': games[save.code][0], 'name': games[save.code][1]}
                     if save.code in games else None),
        } for index, save in enumerate(items)],
    } for head, kind, items in cards]


def member_cards(user) -> list[dict]:
    from oneirodex.utils import retroarch_sync as sync

    cards = []
    for row in _card_files(user):
        try:
            kind, items = read_card(sync.file_bytes(row))
        except (CardError, sync.SyncError):
            continue
        cards.append(({
            'id': row.id, 'path': row.path, 'device': row.device_name,
            'updated_at': row.updated_at.isoformat() if row.updated_at else None,
        }, kind, items))
    return _describe(user, cards)


def one_save(user, file_id: int, index: int) -> tuple[str, bytes]:
    """``(file name, bytes)`` of a single save, ready to import elsewhere."""
    from oneirodex.utils import retroarch_sync as sync

    row = next((row for row in _card_files(user) if row.id == file_id), None)
    if row is None:
        raise CardError('Memory card not found')
    try:
        kind, items = read_card(sync.file_bytes(row))
    except sync.SyncError as exc:
        raise CardError(str(exc)) from None
    if not 0 <= index < len(items):
        raise CardError('Save not found')
    save = items[index]
    stem = re.sub(r'[^A-Za-z0-9._ -]+', '_', save.name).strip(' .') or 'save'
    return f'{stem}.{"mcs" if kind == "ps1" else "psu"}', save.data
