"""Onei's night city behind placeholder covers (Onei story phase 4).

The member app draws the lantern route in SVG (frontend/member-app/src/onei).
This paints the same three places in Pillow along the foot of a "no cover"
cover: the far skyline, the water or ground, and the route's lamps, lit in
the theme's accent colour. The title scrim then dims it, so it stays a quiet
backdrop under the title. The place comes from the title, so a shelf of
missing covers shows the whole route rather than one picture repeated.
See docs/dev/onei-story.md.
"""
from __future__ import annotations

import hashlib

from PIL import Image, ImageDraw, ImageFilter

PLACES = ('harbor', 'gate', 'archive')

# Same geometry as OneiScene.tsx, in its 320 x 150 viewBox.
_VIEW_W = 320
_VIEW_H = 150
_GROUND = 122
_LAMP_X = {
    'harbor': (40, 110, 210, 285),
    'gate': (36, 92, 228, 284),
    'archive': (52, 104, 156, 208, 260),
}
_FAR = {
    'harbor': [(0, 98), (30, 98), (30, 84), (48, 84), (48, 92), (70, 92), (70, 72), (86, 72),
               (86, 98), (126, 98), (126, 86), (146, 86), (146, 98), (320, 98), (320, 122), (0, 122)],
    'gate': [(0, 100), (20, 100), (20, 78), (44, 78), (44, 100), (60, 100), (60, 66), (82, 66),
             (82, 100), (238, 100), (238, 72), (258, 72), (258, 100), (276, 100), (276, 82),
             (296, 82), (296, 100), (320, 100), (320, 122), (0, 122)],
    'archive': [(0, 96), (40, 96), (40, 70), (70, 70), (70, 96), (240, 96), (240, 64), (274, 64),
                (274, 96), (320, 96), (320, 122), (0, 122)],
}


def place_for(title: str) -> str:
    digest = hashlib.sha1((title or '').strip().lower().encode('utf-8'), usedforsecurity=False)
    return PLACES[digest.digest()[0] % len(PLACES)]


def _mix(a, b, t):
    return tuple(int(x + (y - x) * t) for x, y in zip(a, b))


def _lamp_base(place: str, index: int) -> int:
    return _GROUND - 4 - index * 9 if place == 'archive' else _GROUND


def paint_city(img: Image.Image, accent: tuple[int, int, int], title: str) -> Image.Image:
    """Return ``img`` with the night city painted along its lower part."""
    img = img.convert('RGB')
    width, height = img.size
    scale = width / _VIEW_W
    band = int(_VIEW_H * scale)
    top = height - band

    def pt(x, y):
        return (x * scale, top + y * scale)

    place = place_for(title)
    base = img.getpixel((width // 2, height - 2))
    far = _mix(base, accent, 0.3)
    near = _mix(base, accent, 0.45)
    dark_post = _mix(base, (255, 255, 255), 0.4)

    layer = img.copy()
    draw = ImageDraw.Draw(layer)
    # Fade the sky band into the art above so the skyline has no hard top.
    draw.polygon([pt(x, y) for x, y in _FAR[place]], fill=far)
    if place == 'harbor':
        draw.rectangle([pt(0, _GROUND), pt(_VIEW_W, _VIEW_H)], fill=_mix(base, accent, 0.2))
        draw.rectangle([pt(0, _GROUND - 3), pt(96, _GROUND + 1)], fill=near)
        draw.rectangle([pt(226, _GROUND - 3), pt(_VIEW_W, _GROUND + 1)], fill=near)
    elif place == 'gate':
        draw.rectangle([pt(0, _GROUND), pt(_VIEW_W, _VIEW_H)], fill=near)
        for x0 in (100, 208):
            draw.rectangle([pt(x0, 96), pt(x0 + 12, _GROUND)], fill=near)
        draw.rectangle([pt(94, 88), pt(226, 97)], fill=near)
    else:
        draw.rectangle([pt(0, _GROUND), pt(_VIEW_W, _VIEW_H)], fill=near)
        steps = [(30, _GROUND), (30, _GROUND - 4), (80, _GROUND - 4), (80, _GROUND - 13),
                 (132, _GROUND - 13), (132, _GROUND - 22), (184, _GROUND - 22),
                 (184, _GROUND - 31), (236, _GROUND - 31), (236, _GROUND - 40),
                 (288, _GROUND - 40), (288, _GROUND)]
        draw.polygon([pt(x, y) for x, y in steps], fill=near)

    # Glow first, blurred once at quarter size, then posts and bulbs on top.
    glow = Image.new('L', (max(1, width // 4), max(1, height // 4)), 0)
    gdraw = ImageDraw.Draw(glow)
    lamps = _LAMP_X[place]
    # The archive's top lamp is the missing one: it stays dark on covers too.
    lit = [i for i in range(len(lamps)) if not (place == 'archive' and i == len(lamps) - 1)]
    for i, x in enumerate(lamps):
        cx, cy = pt(x, _lamp_base(place, i) - 22)
        if i in lit:
            r = 14 * scale / 4
            gdraw.ellipse([cx / 4 - r, cy / 4 - r, cx / 4 + r, cy / 4 + r], fill=200)
    glow = glow.filter(ImageFilter.GaussianBlur(3)).resize((width, height))
    layer = Image.composite(Image.new('RGB', img.size, accent), layer, glow)
    draw = ImageDraw.Draw(layer)
    for i, x in enumerate(lamps):
        b = _lamp_base(place, i)
        x0, y0 = pt(x - 0.8, b - 20)
        x1, y1 = pt(x + 0.8, b)
        draw.rectangle([x0, y0, x1, y1], fill=dark_post)
        cx, cy = pt(x, b - 22)
        r = 3.2 * scale
        if i in lit:
            draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=_mix(accent, (255, 255, 255), 0.55))
        else:
            draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=base, outline=dark_post,
                         width=max(1, int(scale * 0.6)))

    # Blend the painted band in, strongest at the bottom, gone at its top.
    mask = Image.new('L', (1, height), 0)
    fade = max(1, int(band * 0.35))
    for y in range(top, height):
        mask.putpixel((0, y), 255 if y >= top + fade else int(255 * (y - top) / fade))
    return Image.composite(layer, img, mask.resize((width, height)))
