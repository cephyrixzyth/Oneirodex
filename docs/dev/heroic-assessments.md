# Heroic comparison: assessments and decisions (design)

> **Doc status:** Active (design; the owner accepted every recommendation on
> 2026-12-10). Phase 1, uninstall that keeps saves, is implemented. Phase 2,
> command delivery, is implemented: device claims, leases and backoff were
> already in place, and failed commands can now be retried or dismissed.
> Phase 3, device-scoped install records, is implemented: each companion files
> its install states under its device ID, the web shows a game installed on any
> device as installed and names those PCs, and the old per-member map stays as
> the last-seen state until a device reports that game.
> Phase 4, package digests, is implemented as `<package>.sha256` files beside
> single-file packages: the server checks before serving and the companion
> checks before installing. Phase 5 is implemented: `oneirodex://launch/<game>`
> links launch an installed game after a confirmation, and **Add installed
> folder…** registers a sideloaded game through the OS folder dialog (the owner
> chose this on 2026-12-11); removing it never deletes the folder. All five
> phases are done.

**Audience:** Backend · Desktop companion · Product
**Related:** [current-backlog.md](current-backlog.md) · [launcher-import-plan.md](launcher-import-plan.md) · [desktop-companion.md](../user/desktop-companion.md) · [library-and-systems.md](../user/library-and-systems.md) (Ownership)

## Where this comes from

Heroic Games Launcher is an open-source desktop launcher for Epic, GOG and
Amazon games. A private research pass (October 2026, against Heroic 2.22.4)
mapped how it signs in to each store, lists the library, downloads and verifies
installs, applies updates and DLC, launches through compatibility tools, syncs
saves and uninstalls. It then compared each step with Oneirodex's contracts
and recorded fifteen candidate tasks. This page turns that list into decisions.

Since then Heroic 3.0 entered beta (November and December 2026) with Steam and
itch.io support and a redesigned UI. The findings below are about contracts,
which that release does not change, but store coverage now differs from the
research baseline.

## What Oneirodex already has

Canonical catalog and ownership register (Steam, GOG, Epic, Amazon, imports
from Playnite, Heroic, Lutris and Galaxy), server-hosted catalog archives with
updates and extras, companion download, extraction, launch with containment,
playtime, update generations with rollback, a command channel with heartbeat,
and encrypted storage for saved store sign-ins.

## What the comparison found missing

| Gap | Today | Why it matters |
|---|---|---|
| Uninstall keeps nothing | Companion Uninstall removes the extracted install, archive and snapshots straight away, with no confirmation. Saves kept inside the install folder go with it. | Data loss for PC games that save next to the executable. |
| Install state is per member, not per device | Lifecycle reports sync to a map keyed by user. | Two PCs with different installs show one merged state. |
| Packages carry no expected digest | Download requests and update/extra rows record size, not a digest or manifest. | The companion cannot tell a corrupt or swapped archive from a good one before promoting it. |
| Commands are claimed per member | Heartbeat records a device, but command claiming is user-scoped. | A "download to my PC" request cannot target one of several devices. |
| No store acquisition | Ownership is register-only by design. | Heroic's main feature; a product decision, not a bug. |

## The fifteen candidates, grouped

**Fix regardless of store plans** (contract hygiene; no store sign-in involved)

- `HEROIC-UNINSTALL-01` Uninstall confirmation and save retention.
- `HEROIC-COMMAND-01` Device-targeted command delivery with ack and retry
  (partly done: the heartbeat now dispatches `download`).
- `HEROIC-LAUNCH-01` Device-scoped install records and runtime profiles.
- `HEROIC-UPDATE-01` Package digest/provenance and verified-before-promoted
  install states.

**Only if store acquisition is chosen**

- `HEROIC-STORE-01` One-store acquisition feasibility.
- `HEROIC-DRM-01` Per-title DRM and offline-launch reporting.
- `HEROIC-ACHIEVEMENTS-01` Store achievements on details pages.

**Independent product features** (each stands alone)

- `HEROIC-SAVE-01` and `HEROIC-SAVE-UI-01` PC save sync and its UI.
- `HEROIC-DISCOVERY-01` Cross-store deal prices on Discover.
- `HEROIC-SUPPORT-01` Opt-in redacted companion logs on support reports.
- `HEROIC-APP-UPDATE-01` Companion self-update.
- `HEROIC-LINK-01` `oneirodex://` launch links for installed games.
- `HEROIC-IMPORT-01` Player-imported installer packages.
- `HEROIC-SIDELOAD-01` Registering an already-installed game folder.

## Decisions for the owner

1. **Store acquisition model.**
   (A) Stay register-only: Oneirodex never downloads from a store; operator
   archives remain the only download source.
   (B) Device-local adapter: the companion signs in to one store on that PC and
   downloads there, as Heroic does.
   (C) Server brokerage: the server signs in, downloads to household storage
   and serves devices.
   (D) Player-imported packages only (no store sign-in).
   **Recommend A now**, revisit B for a single store later. C moves store
   credentials and licensed payloads onto the server and carries the most
   policy and breach risk. B means helpers, terms review and support load per
   store and per OS.
2. **Which hygiene fixes to schedule, and in what order.**
   **Recommend all four, in this order:** Uninstall retention (live data-loss
   risk), Command delivery (already half done), Device-scoped installs, Package
   digests. Each is one phase and one PR, and none needs a store decision.
3. **Uninstall default.** (a) Confirm, then keep known save folders and the
   game's settings by default, with "Also delete saves" as an explicit choice.
   (b) Confirm and delete everything. **Recommend (a).**
4. **Independent features: build, park or drop.**
   **Recommend:** build `HEROIC-SIDELOAD-01` (register an installed folder)
   and `HEROIC-LINK-01` (launch links), which are small and useful without a
   store; park save sync, deal prices, support logs, self-update and package
   import; drop the store-only three while Decision 1 is A.
5. **Refresh the research against Heroic 3.0?** **Recommend no** while
   Decision 1 is A. Refresh only if B is picked, and then for the one chosen
   store.

## Phases (after decisions, with the recommendations above)

1. Uninstall: confirmation dialog, save-folder detection (known paths from the
   existing save-path rules), keep-by-default, explicit delete.
2. Command delivery: claim by device ID, idempotent job IDs, ack and retry.
3. Device-scoped install records: lifecycle keyed by member and device, with a
   migration that keeps the current per-member map as the "last seen" device.
4. Package digests: operator-published SHA-256 on base/update/extra rows,
   verified by the companion before an install is promoted.
5. Sideload registration and launch links.

## Boundaries that stay

- Saved store accounts are for ownership sync only and are never reused to
  download games.
- Each store and title enforces its own DRM; nothing here works around it.
- No store sign-in or download happens in any research or test step without a
  separate owner decision.
