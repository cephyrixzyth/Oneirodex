# Native recomp catalog and launch support (design)

> **Doc status:** Active (design for RECOMP-01; the owner accepted every
> recommendation on 2026-12-10). Phase 1 is implemented: the seed list
> (`oneirodex/data/native_ports.json`), `oneirodex/utils/native_ports.py`, the
> details-page line and the `play_mode=port` filter. Librarian-added ports are
> built: Admin → Play → Native ports (`/admin/native_ports`,
> `GET/PUT /api/admin/native-ports`) stores the household's own port records
> in the GlobalSettings JSON (`native_ports_custom`), validated like the seed
> list, matched by title or attached to games by UUID. Phase 2 is built:
> the operator places a port's release archives in a `Ports/<slug>/` folder in
> the ROM's folder or one of its three nearest parents
> (`oneirodex/utils/native_port_packages.py`; the OS comes from the file
> name, newest archive per OS wins). The details payload lists them as
> `packages`, the download route serves them as `kind=port` with
> `version_uuid=<slug>:<os>`, and the companion (`clients/desktop/src/ports.ts`)
> offers Get native port, unpacks it to `installs/<game>-port-<slug>`, launches
> it under the game's id (playtime counts for the game) and shows where the
> game's ROM is for the port's own first-run picker. The Ports folder must sit
> inside an allowed library path, or the download is refused.

**Audience:** Backend · Member UI · Desktop companion
**Related:** [current-backlog.md](current-backlog.md) · [browser-play.md](../user/browser-play.md) · [controllers-and-vr.md](../user/controllers-and-vr.md) (headset records, the same "record and link" pattern) · [desktop-companion.md](../user/desktop-companion.md)

## Goal

Static recompilation and decompilation projects turn a console game into a
native PC program. N64Recomp ports such as Zelda 64: Recompiled, XenonRecomp
ports of Xbox 360 games, and a growing list of PS1, PS2, GameCube, PSP and 3DS
projects all follow the same rule: the project ships an engine, and the player
supplies game data from a copy they own (a ROM, a disc image or a decrypted
dump). The port then runs natively with higher frame rates, widescreen and mods.

Oneirodex already holds the player's ROM in the library and knows its system,
region and hashes. This design lets a game's details page say "a native port
exists for this game", lets the desktop companion install that port, hand it
the household's own ROM, and launch it, without Oneirodex ever shipping game
data or a port binary of its own.

Out of scope: building ports, running recompilers on the server, shipping or
linking to game data, browser play of ports (WebAssembly ports remain links),
save conversion between emulator and port, and any port that requires
circumventing DRM.

## How ports differ in the wild

| Pattern | Examples | What the companion must do |
|---|---|---|
| Prebuilt engine, ROM picked on first run | N64Recomp ports (Zelda 64: Recompiled and others) | Install the release, then point the user (or the port) at the ROM. |
| Prebuilt engine, data extracted from disc on first run | XenonRecomp ports, many PS2/PS3 ports | Same, with a disc image or extracted folder instead of a ROM. |
| Local build from the user's dump | Several PS3, Switch and 3DS recompilers | Out of scope for v1: the build step is heavy and project-specific. |
| Handheld packages (PortMaster, Flatpak, AppImage) | Many Linux and Steam Deck builds | Install the package the project publishes for that OS. |

Each port also pins the exact input it accepts, usually one region and revision
identified by hash. A port fed the wrong ROM refuses to start.

## Model

A port is a **way to play an existing game**, not a separate game. The ROM row
stays the canonical identity, keeps its matches, playtime and favorites, and
gains zero or more port records.

```
game_native_ports
  id, game_uuid (FK games), slug ("zelda64recomp")
  name, project_url (https only), license
  input_kind: rom | disc_image | extracted_folder
  accepted_hashes: [{algo: sha1|md5|crc32, value, region, revision}]
  rom_handoff: picker | argument | copy_into_data_dir
  handoff_detail: JSON (argument template or relative data path; validated)
  platforms: [{os: windows|linux|macos, arch: x64|arm64, package: zip|appimage|flatpak|exe}]
  source: seed | librarian
  status: available | needs_rom_revision | unsupported_on_device (computed)
  created_by, updated_at
```

A port record is **lit** for a game when one of the game's ROM hashes (from
`oneirodex/utils/rom_hash.py`) is in `accepted_hashes`. A game whose system and
title match but whose hash does not shows "Native port needs the US 1.0 ROM"
instead of a Play button.

## Pipeline

1. **Catalog.** Port records come from a curated seed list shipped with
   Oneirodex (see Decision 2) plus librarian additions. The seed list holds
   project metadata, accepted hashes and hand-off rules, never binaries or
   game data.
2. **Match.** After a scan hashes a ROM, the matcher lights any port whose
   accepted hashes include it. A librarian can attach a port to a game by
   hand; a hash mismatch still blocks launch.
3. **Acquire the port.** See Decision 3.
4. **Install.** The companion installs the port under its managed root, the
   same containment rules as game installs, as a separate install record
   (`source_kind = port`) so uninstalling the port never touches the ROM
   install and vice versa.
5. **Hand off the ROM.** The companion downloads the ROM through the normal
   download path if it is not already local, verifies its hash, then applies
   the port's `rom_handoff`: pass the path as an argument, copy the file into
   the port's data folder, or open the port and show the user the exact file
   to pick.
6. **Launch.** The companion launches the port executable with the same
   containment checks as `clients/desktop/src/launch.ts` and records playtime
   against the game.
7. **Saves.** Ports keep their own saves in their own data folders. The
   details page shows where; emulator save states and port saves are not
   interchangeable and are never merged.

## Member surfaces

- **Game details:** the play row gains "Native port: Zelda 64: Recompiled"
  beside browser play and companion play, with the project link, license and
  a one-line note on what it needs.
- **Ways to Play / Systems:** a fourth honesty badge, **Native port**, and a
  `play_mode=port` filter.
- **Member preference:** "Prefer native ports when available" makes the port
  the default Play action on the companion.

## Decisions for the owner

1. **Model.** (a) Port is a way-to-play record on the existing ROM game
   (above). (b) Port is its own catalog item (`item_kind = port`).
   **Recommend (a):** the player thinks of it as the same game; playtime,
   favorites and matches stay on one row.
2. **Where port records come from.** (a) Librarian-entered only. (b) A small
   curated seed list in the repo, plus librarian additions. (c) An external
   community feed fetched at runtime. **Recommend (b):** a dozen well-known
   ports with exact accepted hashes covers most households, and nothing changes
   without a release.
3. **How the port binary arrives.** (a) Link only: Oneirodex shows the
   project page and the player installs it themselves; the companion only
   launches a port it finds. (b) The companion downloads the project's
   official release asset for its OS, verified against a digest pinned in the
   seed list. (c) The operator places port builds beside the game (a `Ports/`
   folder, like `Updates/`) and they flow through the existing catalog
   download and install path. **Recommend (c) with (a) as the fallback:** it
   reuses the existing download, update generations and install records, keeps
   the server as the only download source, and adds no third-party fetch to the
   companion. (b) is a later option once digest pinning exists.
4. **ROM hand-off.** (a) Always let the player pick the ROM in the port.
   (b) Automate per port (argument or copy), falling back to guided pick.
   **Recommend (b).**
5. **Scope of v1.** (a) N64Recomp ports only. (b) Any prebuilt-engine port
   (ROM or disc image). (c) Include local-build recompilers. **Recommend (a)**
   to prove the pipeline on one family with a consistent hand-off, then widen
   to (b).
6. **Platforms.** Windows and Linux (including Steam Deck) first; macOS where
   the project publishes a build. **Recommend** as stated.

## Phases (after decisions)

1. Port records, seed list, hash lighting, details-page line and Ways to Play
   badge (read-only; no companion change).
2. Companion install, ROM hand-off and launch for N64Recomp ports.
3. Widen to disc-image ports; member preference for default Play.

## Risks

- **Legality of individual ports.** Only list projects that ship no game data
  and require the player's own copy. The seed list review checks this per
  entry.
- **Port churn.** Releases change accepted inputs and data paths. Seed entries
  carry a tested version; an untested newer release launches with a warning.
- **Wrong ROM.** Hash checking happens before hand-off, so a mismatch is a
  clear message, not a crashed port.
