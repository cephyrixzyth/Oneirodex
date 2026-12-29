"""Codes and tags to stick on a box or a card: scanning or tapping one opens the game here."""
from __future__ import annotations

from io import BytesIO


def address(origin: str, game_uuid: str, *, start: bool) -> str:
    return f'{origin}/tap/{game_uuid}{"?do=play" if start else ""}'


def code_svg(origin: str, game_uuid: str, *, start: bool) -> bytes:
    import segno

    out = BytesIO()
    segno.make(address(origin, game_uuid, start=start), error='m', micro=False).save(
        out, kind='svg', scale=4, border=2, light='#fff')
    return out.getvalue()
