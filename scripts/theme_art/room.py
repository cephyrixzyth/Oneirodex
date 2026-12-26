"""The default Oneirodex theme's own room: a dream room at night.

An aurora sky with the logo's crescent moon through a tall arched window, a
shelf of game cases and a desk with a CRT and a controller in silhouette. The
other themes have painted rooms; this one is drawn, in the same 16:9 format.
"""
from __future__ import annotations

import math
import random

W, H = 1920, 1080


def render_default_room() -> str:
    rnd = random.Random(20261121)
    stars = ''.join(
        f'<circle cx="{rnd.uniform(420, 1500):.0f}" cy="{rnd.uniform(90, 600):.0f}" r="{rnd.uniform(0.8, 2.4):.1f}" '
        f'fill="#ffffff" fill-opacity="{rnd.uniform(0.35, 0.95):.2f}"/>'
        for _ in range(140)
    )

    def band(y, amp, col, op, width, phase):
        pts = ' '.join(
            f'{x},{y + math.sin(x / 260 + phase) * amp + math.sin(x / 90 + phase * 2) * amp * 0.25:.0f}'
            for x in range(380, 1561, 20)
        )
        return (f'<polyline points="{pts}" fill="none" stroke="{col}" stroke-opacity="{op}" '
                f'stroke-width="{width}" stroke-linecap="round" filter="url(#soft)"/>')

    aurora = (band(250, 60, '#3ddc84', 0.55, 90, 0.2) + band(330, 50, '#7a5cff', 0.45, 80, 1.4)
              + band(200, 40, '#36c9e8', 0.35, 60, 2.6) + band(390, 30, '#3ddc84', 0.25, 50, 3.3))
    # Shelf of game cases (left) with a few lit spines.
    cases = []
    x = 60
    for i in range(26):
        w = rnd.choice((18, 20, 22, 26))
        h = rnd.choice((150, 160, 170))
        lit = rnd.random() < 0.22
        col = rnd.choice(('#3ddc84', '#7a5cff', '#36c9e8', '#ff6fae')) if lit else '#0d1420'
        cases.append(f'<rect x="{x}" y="{560 - h}" width="{w}" height="{h}" rx="2" fill="{col}" fill-opacity="{0.55 if lit else 1}"/>')
        x += w + 3
        if x > 330:
            break
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">
<defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#0b0f2e"/><stop offset="0.55" stop-color="#13244a"/><stop offset="1" stop-color="#0f3a3a"/>
  </linearGradient>
  <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#0d1124"/><stop offset="1" stop-color="#070912"/>
  </linearGradient>
  <radialGradient id="moonglow" cx="0.5" cy="0.5" r="0.5">
    <stop offset="0" stop-color="#b9a6ff" stop-opacity="0.55"/><stop offset="1" stop-color="#b9a6ff" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="screen" cx="0.5" cy="0.5" r="0.6">
    <stop offset="0" stop-color="#7cf3b6"/><stop offset="1" stop-color="#1b6b4a"/>
  </radialGradient>
  <linearGradient id="lamp" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffcf8a" stop-opacity="0.28"/><stop offset="1" stop-color="#ffcf8a" stop-opacity="0"/>
  </linearGradient>
  <filter id="soft" filterUnits="userSpaceOnUse" x="0" y="-200" width="1920" height="1200"><feGaussianBlur stdDeviation="22"/></filter>
  <mask id="crescent"><rect width="{W}" height="{H}" fill="#fff"/><circle cx="1215" cy="210" r="88" fill="#000"/></mask>
  <clipPath id="window"><path d="M400 900V330a560 300 0 0 1 1120 0v570z"/></clipPath>
</defs>
<rect width="{W}" height="{H}" fill="url(#wall)"/>
<g clip-path="url(#window)">
  <rect x="380" y="0" width="1160" height="900" fill="url(#sky)"/>
  {aurora}
  {stars}
  <circle cx="1170" cy="250" r="230" fill="url(#moonglow)"/>
  <circle cx="1160" cy="250" r="105" fill="#c8bbff" mask="url(#crescent)"/>
  <path d="M380 760c180-60 330-40 470-90s300-30 420-10 220-40 290-20v260H380z" fill="#0b2128"/>
  <path d="M380 820c210-30 390-10 560-40s320 0 600-30v150H380z" fill="#081619"/>
</g>
<path d="M400 900V330a560 300 0 0 1 1120 0v570" fill="none" stroke="#1d2540" stroke-width="26"/>
<line x1="960" y1="40" x2="960" y2="900" stroke="#1d2540" stroke-width="14"/>
<line x1="400" y1="560" x2="1520" y2="560" stroke="#1d2540" stroke-width="12"/>
<rect x="40" y="560" width="320" height="16" fill="#1a2238"/>
{''.join(cases)}
<rect x="40" y="320" width="320" height="16" fill="#1a2238"/>
<path d="M1700 110L1560 900h280z" fill="url(#lamp)"/>
<line x1="1700" y1="0" x2="1700" y2="44" stroke="#2a2f45" stroke-width="4"/>
<path d="M1660 44h80l30 66h-140z" fill="#2a2f45"/><ellipse cx="1700" cy="112" rx="64" ry="6" fill="#ffcf8a" fill-opacity="0.7"/>
<rect x="0" y="900" width="{W}" height="180" fill="#05070d"/>
<rect x="1180" y="880" width="640" height="26" rx="6" fill="#141a2c"/>
<rect x="1300" y="700" width="300" height="190" rx="22" fill="#10162a"/>
<rect x="1326" y="722" width="248" height="146" rx="14" fill="url(#screen)" fill-opacity="0.85"/>
<g fill="none" stroke="#0b3b29" stroke-width="3" stroke-opacity="0.5">
  <line x1="1330" y1="760" x2="1570" y2="760"/><line x1="1330" y1="800" x2="1570" y2="800"/><line x1="1330" y1="840" x2="1570" y2="840"/>
</g>
<rect x="1240" y="852" width="120" height="34" rx="17" fill="none" stroke="#3ddc84" stroke-width="5" stroke-opacity="0.8"/>
<circle cx="1270" cy="869" r="5" fill="#3ddc84" fill-opacity="0.8"/><circle cx="1330" cy="866" r="4" fill="#3ddc84" fill-opacity="0.8"/>
<rect x="120" y="760" width="520" height="140" rx="10" fill="#0c1120"/>
<rect x="150" y="730" width="140" height="40" rx="6" fill="#151c33"/>
<rect x="320" y="736" width="40" height="34" rx="4" fill="#7a5cff" fill-opacity="0.35"/>
</svg>
'''


def render_daybreak_room() -> str:
    """Daybreak Loft: morning light through a tall window onto pine and linen."""
    rnd = random.Random(20261225)
    spines = ('#2f7d57', '#c77a3c', '#4a7fa8', '#d9a441', '#b9584a', '#8a9a86', '#e4d9c2')
    shelves = []
    for row, y in enumerate((330, 540, 750)):
        x = 1330
        while x < 1800:
            w, h = rnd.choice((22, 26, 30, 34)), rnd.choice((118, 128, 138, 146))
            if rnd.random() < 0.13:
                x += 46
                continue
            shelves.append(f'<rect x="{x}" y="{y - h}" width="{w}" height="{h}" rx="3" fill="{rnd.choice(spines)}" fill-opacity="0.8"/>')
            x += w + 4
        shelves.append(f'<rect x="1300" y="{y}" width="540" height="16" rx="3" fill="#c9a070"/>'
                       f'<rect x="1300" y="{y + 16}" width="540" height="10" fill="#6b4a26" fill-opacity="0.12"/>')
    leaves = ''.join(
        f'<ellipse cx="{x}" cy="{y}" rx="58" ry="20" transform="rotate({r} {x} {y})" fill="{c}"/>'
        for x, y, r, c in ((150, 640, -62, '#4f8f68'), (215, 610, -88, '#3f7f59'), (285, 650, -120, '#5a9b73'),
                           (120, 720, -30, '#3f7f59'), (310, 725, -150, '#4f8f68'), (220, 690, -80, '#66a77e'))
    )
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">
<defs>
  <linearGradient id="wall" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbf7ee"/><stop offset="1" stop-color="#ebe3d3"/></linearGradient>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bcdcec"/><stop offset="0.6" stop-color="#fbe9cf"/><stop offset="1" stop-color="#fff6e6"/></linearGradient>
  <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dcbd92"/><stop offset="1" stop-color="#c9a272"/></linearGradient>
  <linearGradient id="beam" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff8e4" stop-opacity="0.85"/><stop offset="1" stop-color="#fff8e4" stop-opacity="0"/></linearGradient>
  <clipPath id="pane"><rect x="430" y="110" width="640" height="620" rx="8"/></clipPath>
</defs>
<rect width="{W}" height="{H}" fill="url(#wall)"/>
<rect y="880" width="{W}" height="200" fill="url(#floor)"/>
<g stroke="#a67f4f" stroke-opacity="0.3" stroke-width="3"><path d="M0 930H1920M0 990H1920M300 880v50M900 880v50M1500 880v50M600 930v60M1240 930v60"/></g>
<rect y="864" width="{W}" height="18" fill="#fffdf7"/>
<rect x="412" y="92" width="676" height="656" rx="14" fill="#fffdf7"/>
<g clip-path="url(#pane)">
  <rect x="430" y="110" width="640" height="620" fill="url(#sky)"/>
  <circle cx="890" cy="420" r="70" fill="#ffd98f"/><circle cx="890" cy="420" r="130" fill="#ffe7b8" fill-opacity="0.45"/>
  <path d="M430 600c120-70 220-50 330-90s200-20 310-60v280H430z" fill="#9dbfa6"/>
  <path d="M430 660c150-40 330-30 640-70v140H430z" fill="#7da888"/>
</g>
<path d="M750 110v620M430 420h640" stroke="#fffdf7" stroke-width="16"/>
<path d="M450 740L1070 740 1420 1080 640 1080z" fill="url(#beam)"/>
{leaves}
<path d="M220 690v90" stroke="#3f7f59" stroke-width="8"/><path d="M150 770h140l-18 112h-104z" fill="#c77a3c"/>
{''.join(shelves)}
<rect x="520" y="800" width="560" height="22" rx="6" fill="#c9a070"/><path d="M560 822v90M1040 822v90" stroke="#a67f4f" stroke-width="16"/>
<rect x="650" y="640" width="210" height="150" rx="16" fill="#e8dfcd"/><rect x="668" y="656" width="174" height="108" rx="10" fill="#2f6b4d"/>
<rect x="690" y="790" width="130" height="10" rx="4" fill="#cdbfa3"/>
<rect x="910" y="768" width="110" height="32" rx="16" fill="#1d6b47"/><circle cx="936" cy="784" r="5" fill="#fbf7ee"/><circle cx="994" cy="784" r="5" fill="#fbf7ee"/>
</svg>
'''


def render_blackout_room() -> str:
    """Blackout: a media wall drawn only by its edges, low on a black screen."""
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">
<rect width="{W}" height="{H}" fill="#000000"/>
<g fill="none" stroke="#ff8a6b" stroke-width="3" stroke-opacity="0.75" stroke-linejoin="round">
  <rect x="640" y="600" width="640" height="300" rx="12"/><path d="M880 900v36M1040 900v36M820 936h280"/>
  <path d="M0 1010H1920"/>
</g>
<g fill="none" stroke="#8fd6e8" stroke-width="3" stroke-opacity="0.6" stroke-linejoin="round">
  <rect x="400" y="700" width="130" height="310" rx="10"/><circle cx="465" cy="780" r="34"/><circle cx="465" cy="910" r="48"/>
  <rect x="1390" y="700" width="130" height="310" rx="10"/><circle cx="1455" cy="780" r="34"/><circle cx="1455" cy="910" r="48"/>
  <path d="M890 976c-26 0-34 34-24 34h188c10 0 2-34-24-34z"/>
</g>
</svg>
'''


DRAWN_ROOMS = {'daybreak': render_daybreak_room, 'blackout': render_blackout_room}
