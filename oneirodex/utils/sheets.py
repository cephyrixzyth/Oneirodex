"""Reading a table somebody made in a spreadsheet, and finding its games in the library."""
from __future__ import annotations

import csv
import io
import re

from oneirodex.models import Game, Library
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.title_grouping import normalize_title

MAX_ROWS = 5000
MAX_SHEET_BYTES = 4 * 1024 * 1024


def heading(text) -> str:
    return re.sub(r'[^a-z0-9]+', ' ', str(text or '').casefold()).strip()


def read(text) -> tuple[list[str], list[dict[str, str]]]:
    """The headings, tidied, and one dict a row. Commas, semicolons and tabs all work."""
    if not isinstance(text, str) or not text.strip():
        raise ValueError('That file is empty')
    if len(text) > MAX_SHEET_BYTES:
        raise ValueError('That file is too big. Keep it under 4 MB.')
    if '\0' in text:
        raise ValueError('That is not a CSV file. Save the sheet as CSV first.')
    text = text.lstrip('\ufeff')
    first = text.lstrip().splitlines()[0]
    delimiter = max(',;\t', key=first.count)
    try:
        reader = csv.reader(io.StringIO(text), delimiter=delimiter)
        names = [heading(cell) for cell in next(row for row in reader if any(cell.strip() for cell in row))]
        rows = []
        for row in reader:
            if not any(cell.strip() for cell in row):
                continue
            if len(rows) >= MAX_ROWS:
                raise ValueError(f'That file has more than {MAX_ROWS} rows. Split it in two.')
            # An apostrophe in front is how our own export keeps a spreadsheet from running a cell.
            rows.append({name: re.sub(r"^'(?=\s*[=+\-@])", '', cell.strip())
                         for name, cell in zip(names, row, strict=False) if name})
    except csv.Error:
        raise ValueError('That is not a CSV file. Save the sheet as CSV first.') from None
    return names, rows


def pick(names: list[str], *wanted: str) -> str | None:
    """The first of the wanted headings that the table has."""
    return next((name for name in wanted if name in names), None)


def system_of(text: str | None) -> LibraryPlatform | None:
    """A system by our name, our short name, or what shops call it."""
    from oneirodex.utils.barcodes import _SYSTEMS

    asked = heading(text)
    if not asked:
        return None
    for system in LibraryPlatform:
        whole = heading(system.value)
        if asked in (whole, heading(system.name), heading(re.sub(r'\(.*', '', system.value))):
            return system
    return dict(_SYSTEMS).get(asked) or dict(_SYSTEMS).get(asked.replace('sony ', '').replace('microsoft ', ''))


class Finder:
    """The library as one member sees it, by name."""

    def __init__(self, user):
        from oneirodex.utils.library_acl import apply_game_access_filters

        query = apply_game_access_filters(
            db.session.query(Game.uuid, Game.name, Library.platform).select_from(Game), user
        ).join(Library, Library.uuid == Game.library_uuid)
        self.games: dict[str, list[tuple[str, str, LibraryPlatform]]] = {}
        for uuid, name, platform in query.order_by(Game.id):
            self.games.setdefault(normalize_title(name), []).append((uuid, name, platform))

    def find(self, title: str, system: LibraryPlatform | None = None) -> list[tuple[str, str, LibraryPlatform]]:
        found = self.games.get(normalize_title(title), []) if normalize_title(title) else []
        return [game for game in found if game[2] is system] if system else found
