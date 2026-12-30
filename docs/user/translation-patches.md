# Translation patches (IPS / BPS / UPS / PPF / xdelta)

> **Doc status:** Active

Some ROMs ship in a region or language that does not match your preferred game language (Preferences → **Preferred game language**, default `en-US`). Oneirodex can detect No-Intro-style tags from filenames and catalog patch files in the game’s **extras** folder.

## Library filter

On Library, the **LANG** badge chip (in the left filter column) filters to titles whose ROM language is known and does **not** match your preferred game language. Unknown / unlabeled ROMs are left out of that filter. Cover badges show **LANG** on mismatch and **PATCH** when a translation patch exists in extras.

## Safety

- Keep a **backup** of the original ROM before applying any patch.
- Prefer patches from a source you trust (operator-curated URLs or your own files).
- Oneirodex does **not** scrape third-party patch databases.
- Operators may enable a **local YAML/JSON catalog** (`ENABLE_PATCH_CATALOG` + `PATCH_CATALOG_PATH`) to attach guide URLs — see [`data/patch_catalog.example.json`](../../data/patch_catalog.example.json).
- Guide links must use an absolute HTTP or HTTPS URL to appear or be attached; other URL schemes are ignored.

## Live translate (no fan patch)

When `ENABLE_ROM_AI_TRANSLATE=true`, game details can show **Live translate (RetroArch AI)** for mismatched ROMs without patches. This is an OCR/MT **overlay** in companion/native RetroArch — not a permanent patch. Setup: [retroarch-ai-service.md](../runbooks/retroarch-ai-service.md). Browser WebRetro cannot use it.

Offline dump→rebuild is **stubbed** per system (local strategy notes).

## Play patched in the browser

On a game that plays in the browser, each patch in **Translations & patches** has **Play patched**. The server applies the patch to a copy of the ROM for that session and streams the result; the ROM file in your library is never changed. Supported formats: IPS, BPS, UPS, PPF (1.0 to 3.0) and xdelta (VCDIFF, with no or LZMA secondary compression, which are xdelta3's defaults). BPS, UPS and xdelta carry checksums, so a patch made for another dump of the game is refused with "This patch was made for a different version of the ROM" instead of producing a broken game. A 512-byte SNES copier header is dropped automatically when the checksum only matches without it. Patches for multi-file discs (cue sheets, archives with several files) are not applied in the browser.

## Apply with the desktop companion

With `ENABLE_ROM_PATCH_APPLY=true` (the default), **Apply with companion** downloads the patch, applies it to a copy of the game you downloaded with the companion, and saves the result in `app_data/patches/{gameUuid}/`. No other program is needed, and the original stays as it is.

It reads the same formats as the browser player and refuses a patch made for another version of the game in the same way. The game may be inside a ZIP. When it cannot apply a patch itself, for example an xdelta patch with compressed sections, it asks the server to do it.

Patches can be up to 256 MiB. A cartridge game can be up to 1 GiB; disc images have no limit with PPF patches.

## Operator: catalog patches

Place `.ips` / `.bps` / `.ups` / `.ppf` / `.xdelta` under the game’s extras folder (same pattern as other extras). On scan, Oneirodex sets `extra_kind=translation_patch` and optional `target_language` from the filename. Optionally set `source_url` on the `GameExtra` row to a patch guide URL you host or trust.

## Related

- [Preferences & themes](preferences-themes.md) — preferred game language
- [Desktop companion](desktop-companion.md) — connect and lifecycle
- [FAQ](faq.md)
