#!/usr/bin/env python3
"""Rasterise the Oneirodex mark into every PNG / ICO / ICNS brand asset.

``oneirodex/static/newstyle/oneirodex_mark.svg`` is the single source of truth.
This script renders it once, large, in headless Chromium (Playwright via Node,
which the frontend toolchain already installs), then derives every size with
Pillow. Earlier versions redrew the geometry by hand in Pillow, and the copy
drifted from the SVG; rendering the SVG itself removes the second copy.

Variants rendered from the one SVG:
  * plate     -- the rounded dark plate and mark (favicons, PWA, desktop, README)
  * bare      -- the mark alone on transparent (the ``.plate`` group hidden)
  * full      -- bare mark centred on a full-bleed square plate (iOS masks its
                 own corners; Android adaptive foreground)
  * round     -- bare mark on a circular plate (Android round launcher)

Usage:
  python scripts/render-brand-assets.py
  python scripts/render-brand-assets.py --preview   # just write a large preview
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
NEWSTYLE = ROOT / "oneirodex" / "static" / "newstyle"
MARK_SVG = NEWSTYLE / "oneirodex_mark.svg"
# Tab-size redraw of the mark: favicons only (see the file's <desc>).
FAVICON_SVG = NEWSTYLE / "oneirodex_favicon.svg"
README_ASSETS = ROOT / "docs" / "assets" / "readme"
ICONS = ROOT / "oneirodex" / "static" / "icons"
TAURI_ICONS = ROOT / "clients" / "desktop" / "src-tauri" / "icons"

MASTER = 1024
PLATE_RGB = (0x0b, 0x0d, 0x10)

_NODE_RENDER = r"""
const { chromium } = require('playwright');
const fs = require('fs');
const [svgPath, size, out, hidePlate] = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: +size, height: +size } });
  const svg = fs.readFileSync(svgPath, 'utf8');
  const css = hidePlate === '1' ? '.plate{display:none}' : '';
  await page.setContent(`<!doctype html><style>html,body{margin:0;background:transparent}
    svg{display:block;width:${size}px;height:${size}px}${css}</style>${svg}`);
  await page.screenshot({ path: out, omitBackground: true });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
"""


def _render_svg(hide_plate: bool, svg: Path = MARK_SVG, size: int = MASTER) -> Image.Image:
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "mark.png"
        script = Path(tmp) / "render.cjs"
        script.write_text(_NODE_RENDER, encoding="utf-8")
        env = dict(os.environ)
        # Resolve `playwright` from the repo's node_modules or a global install.
        env["NODE_PATH"] = os.pathsep.join(
            p for p in (str(ROOT / "node_modules"), env.get("NODE_PATH", "")) if p)
        subprocess.run(
            ["node", str(script), str(svg), str(size),
             str(out), "1" if hide_plate else "0"],
            check=True, env=env, cwd=ROOT)
        return Image.open(out).convert("RGBA").copy()


def _fit(img: Image.Image, size: int) -> Image.Image:
    return img.resize((size, size), Image.LANCZOS)


def _on_plate(bare: Image.Image, shape: str, mark_scale: float) -> Image.Image:
    """Centre the bare mark on a square or circular plate at MASTER size."""
    canvas = Image.new("RGBA", (MASTER, MASTER), (0, 0, 0, 0))
    d = ImageDraw.Draw(canvas)
    if shape == "square":
        d.rectangle([0, 0, MASTER, MASTER], fill=PLATE_RGB + (255,))
    else:
        d.ellipse([0, 0, MASTER - 1, MASTER - 1], fill=PLATE_RGB + (255,))
    inner = round(MASTER * mark_scale)
    off = (MASTER - inner) // 2
    canvas.alpha_composite(_fit(bare, inner), (off, off))
    return canvas


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--preview", action="store_true")
    args = parser.parse_args()

    plate = _render_svg(hide_plate=False)
    if args.preview:
        out = ROOT / "brand-preview.png"
        _fit(plate, 512).save(out)
        print("preview:", out)
        return 0

    bare = _render_svg(hide_plate=True)
    variants = {
        "plate": plate,
        "bare": bare,
        # iOS / Android draw their own mask: full-bleed plate, mark a touch
        # smaller so the spikes clear a squircle or circle crop.
        "full": _on_plate(bare, "square", 0.86),
        "round": _on_plate(bare, "circle", 0.80),
        # Adaptive foreground: only the centre 66% is guaranteed visible.
        "adaptive": _on_plate(bare, "square", 0.62),
        "maskable": _on_plate(bare, "square", 0.70),
    }

    written: list[tuple[Path, int]] = []

    def emit(path: Path, size: int, variant: str = "plate") -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        _fit(variants[variant], size).save(path)
        written.append((path, size))

    # Web: tab / touch / PWA icons — keep filenames stable for browser entry points.
    emit(README_ASSETS / "app-icon.png", 512)
    # Favicons come from the tab-size redraw, each rendered at its own pixel
    # size (not downscaled from the master) so edges land on whole pixels.
    fav = {n: _render_svg(False, FAVICON_SVG, n) for n in (16, 32, 48, 64, 256)}
    for name, n in (("favicon.png", 64), ("favicon-32.png", 32), ("favicon-48.png", 48)):
        fav[n].save(ICONS / name)
        written.append((ICONS / name, n))
    emit(ICONS / "apple-touch-icon.png", 180, "full")
    emit(ICONS / "icon-192.png", 192)
    emit(ICONS / "oneirodex-256.png", 256)
    emit(ICONS / "oneirodex-512.png", 512)
    # PWA maskable: the launcher crops to a circle inside the centre 80%.
    emit(ICONS / "oneirodex-maskable-512.png", 512, "maskable")
    # Legacy sidebar logo and the VR manifest still point at these names.
    emit(NEWSTYLE / "oneirodex_logo.png", 512)
    emit(NEWSTYLE / "oneirodex_logo_small.png", 128)
    (ICONS / "oneirodex-mark.svg").write_text(MARK_SVG.read_text(encoding="utf-8"), encoding="utf-8")
    written.append((ICONS / "oneirodex-mark.svg", 0))
    (README_ASSETS / "oneirodex_mark.svg").write_text(MARK_SVG.read_text(encoding="utf-8"), encoding="utf-8")
    written.append((README_ASSETS / "oneirodex_mark.svg", 0))
    fav[256].save(ICONS / "favicon.ico", sizes=[(n, n) for n in sorted(fav)],
                  append_images=[fav[n] for n in sorted(fav) if n != 256])
    written.append((ICONS / "favicon.ico", 0))

    # Desktop / mobile shells: overwrite every PNG Tauri already ships, at the
    # size it already is, so tauri.conf.json and the platform manifests stay put.
    if TAURI_ICONS.is_dir():
        for path in sorted(TAURI_ICONS.rglob("*.png")):
            size = Image.open(path).size[0]
            rel = path.relative_to(TAURI_ICONS).as_posix()
            if rel.startswith("ios/"):
                variant = "full"
            elif rel.endswith("ic_launcher_round.png"):
                variant = "round"
            elif rel.endswith("ic_launcher_foreground.png"):
                variant = "adaptive"
            else:
                variant = "plate"
            emit(path, size, variant)
        _fit(plate, 256).save(TAURI_ICONS / "icon.ico",
                              sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (256, 256)])
        _fit(plate, 1024).save(TAURI_ICONS / "icon.icns")
        written += [(TAURI_ICONS / "icon.ico", 0), (TAURI_ICONS / "icon.icns", 0)]

    for path, size in written:
        print(f"  {path.relative_to(ROOT)}  {size or 'copy / multi-size'}")
    print(json.dumps({"assets": len(written)}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
