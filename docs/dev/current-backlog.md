# Oneirodex current backlog

> **Doc status:** Active

Updated: 2026-12-26

This is a planning snapshot. Check current code, the private rebuild task ledger,
and saved decisions before starting work. Unlisted historical research and open
review findings are not automatically complete. Do not start a feature solely
because it appears here.

## New requests

- Game and system lookup: improve matching across supported systems and data
  sources. Preserve sequel, region, language, edition, disc, and version identity;
  evaluate ambiguous cases rather than silently assigning an uncertain title.
  Title scoring now keeps non-Latin letters and normalizes equivalent Unicode
  spellings; full coverage and provider behavior remain open.
- Suspected mismatches: give operators an explainable way to find and review
  potentially incorrect existing game and system assignments, including entries
  already matched. Preserve manually chosen matches until deliberately changed.
  Phase 9: Unmatched › Suspected mismatches lists PC games whose folder name
  disagrees with their title, with keep, re-check and change actions. It now
  covers every library: ROM file names are read with the console peel, and a
  game whose catalog entry lists other systems but not the library's own is
  flagged, with the reason shown. Master System and PC Engine libraries now
  search IGDB under their own platforms (64 and 86, not TurboGrafx-16 and
  SuperGrafx); old wrong matches show up there as other-system matches.
- Search and name parsing: improve extraction and lookup from real file and folder
  names while protecting meaningful title, system, release and version details.
- Automatic update organization: identify updates and move unambiguous matches to
  their game folders. Design and test permissions, read-only mounts, collisions,
  containment, ambiguity, auditability, and recovery before production use.
  Design written (phase 10): docs/dev/update-organization.md. Code follows
  in three phases: read-only plan, approved moves with undo, opt-in automatic
  mode. Phase 11: the read-only plan is built (Unmatched › Organize updates).
  Phase 12: selected ready updates can be moved, with a move log, undo and
  crash recovery. The opt-in automatic mode shipped in 1.7.1.
- Onei artwork story: develop the night-city lantern-route story, consistent
  locations, persistent world changes, scenes and suitable cover backdrops.
  Existing direction: docs/admin/settings-modules.md, Onei scene direction.
  Story and scene design with open decisions: docs/dev/onei-story.md.
  Phases 1 to 4 are built (chapter one, household night, idle screen, empty
  states, lighting and weather, cover backdrops); later chapters remain.
- Theme icon and button artwork: remove stray decoration from boundaries across
  themes and controls. Sprout, Hairline, Dial and Orbit no longer draw marks
  around their glyphs (UID-239); the visual review is done and the Filled, Duotone and Mono key, refresh and Mono Discover glyphs were redrawn.

- Page polish: every member and admin page was checked at desktop and phone
  width on 2026-12-26; see the changelog for what changed. Shared navigation,
  panes and design tokens are left for the cross-app look work.

## Reported issues (2026-12-08)

Work proceeds in phases, one pull request each, starting with these.

- Fixed (phase 2): Place update created a new game folder at the library
  root. It now follows the library's letter-bucket layout, so "Aliens
  Fireteam Elite 2" lands in `_PC/_a`. Phase 7: scene-style dotted names such as
  `Title.Update.v1.2-GRP` are recognized as update packages, and Place
  update suggests the game in front of the version marker.
- Fixed (phase 1): Activity "Clear completed" failed when a cleared scan job
  had recorded unmatched folders. The folders now stay for review.
- Fixed (phase 1): Libraries > Scan opened the folder picker behind the scan
  drawer.
- Improved (phase 4): unmatched rows show the name searched and up to three
  closest catalog matches with scores, stored in the database so read-only
  mounts no longer hide them; duplicates link to the game they duplicate.
  Phase 6: each candidate links to Manual identify with its IGDB entry loaded.
- Fixed (phase 3): Unmatched rows lost their link to Manual identify
  (IGDB ID and store searches) in 1.6.7; "Identify by ID or store" restores
  it, and Manual identify now searches all sources by default. Phase 8:
  Manual identify's Steam and GOG searches accept a Steam app ID or store
  link and a GOG product ID. An IGDB, Steam or GOG ID typed into Fix search
  now opens Manual identify with that entry looked up, instead of being
  saved as a search name.
- Scan sources: automatic scans already fall back to Steam, GOG and Epic after
  an IGDB miss (Admin > Metadata providers). Revisit if specific titles still
  miss.
- Done (phase 5): members can download the desktop companion from Account >
  API tokens, using installers from the release that matches the server
  version. Phase C: the same panel offers the thin-client installers.

## Existing backlog

- Native recomp catalog and launch support (RECOMP-01): phases 1 and 2 and
  librarian-added ports are built (docs/dev/recomp-support.md). Left: try a
  real port install on a Windows, Linux and macOS companion.
- Heroic architecture and contract research (HEROIC-REA-01).
- Assess local install profiles, provider acquisition, update authority, PC save
  sync and its UI, store discovery, support diagnostics, companion self-update,
  launch links, uninstall save retention, package import, command delivery,
  DRM/offline reporting, external game registration and provider achievements.
  See the private rebuild ledger for HEROIC task IDs and dependencies.
  Grouping and open decisions: docs/dev/heroic-assessments.md.
- Independent review: reconcile the separate review program and remaining
  security, runtime, accessibility and platform acceptance evidence.
- Steam Deck acceptance (DECK-01) and Mac standalone acceptance (DESK-04) need
  actual devices. Release adoption remains separate from source changes.

## Retired direction

- The owner confirmed the 1:1 comparison was completed and directed that it not
  continue. QA-UI-01 is deferred in the historical ledger. Do not restart parity
  work from its old acceptance text. Separate accessibility issues remain valid.

## Status and safety

No production deploy or game-file move is authorized by this backlog. Mark work
complete only with evidence. Preserve saved owner decisions and private records.
