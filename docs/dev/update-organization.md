# Automatic update organization (design)

> **Doc status:** Active (design; phases 1 and 2, the plan and approved moves with undo, are implemented)

**Audience:** Backend · Admin UI · Ops
**Related:** [libraries-and-scans.md](../admin/libraries-and-scans.md) (Place update) · [current-backlog.md](current-backlog.md)

## Goal

Standalone update packages (for example `Title.Update.v1.2-GRP`) land in the
Unmatched list today, and an admin moves each one with **Place update**. This
design lets Oneirodex find every recognized update, decide which game it
belongs to, and move only the unambiguous ones into that game's Updates folder,
with a reviewable plan, an audit trail and an undo. Nothing here changes how a
single **Place update** works; it reuses that move.

Out of scope: DLC and extras folders, console/ROM patch files, renaming game
folders, merging two update folders, and copying across filesystems.

## Principles

1. **Plan, then move.** Detection writes no files. A plan is stored, shown and
   approved before any move. Automatic moves are an opt-in mode added last.
2. **Only rename, never copy or overwrite.** A move is one `os.rename` inside
   the same library root. A cross-device error, an existing destination or a
   read-only mount stops that item; nothing falls back to copy-and-delete.
3. **Ambiguous means skipped.** Any doubt leaves the folder in Unmatched for
   Place update, with the reason shown.
4. **Every move is logged before it happens** and can be undone.

## Pipeline

### 1. Detect (read-only)

Candidates are `UnmatchedFolder` rows with status `Unmatched` whose basename
passes `looks_like_patch_package` or parses as `is_bare_update_package`, in a
library whose scan root is available. Each candidate gets a title from
`update_package_title` (falling back to the parsed cleaned name).

### 2. Resolve the target game

Candidate games come from the **same library only**. The title is compared
with each game's name after the same normalization the matcher uses (case,
punctuation, Unicode, `&`/`and`, articles). Classification:

| Class | Rule | Action |
|---|---|---|
| Unambiguous | Exactly one game in the library has an equal normalized name, and all preflight checks pass | Eligible to move |
| Ambiguous | More than one equal match; or only fuzzy/partial matches; or the sequel number, edition, region or language token differs between update and game (`Alan Wake 2` vs `Alan Wake`, `GOTY` vs base); or the update names a platform the library does not hold | Skip, reason shown |
| No game | No equal match in the library, and the title is not ambiguous by the rules above | Eligible to move into a new game folder (see below) |

A fuzzy score never promotes an item to Unambiguous, and a close fuzzy match
makes an item Ambiguous rather than No game.

**New game folders.** A No game item moves into a new folder named after the
update's title, placed where the library's layout puts it: inside the letter
bucket (`_a` … `_z`, `_#`) for bucketed libraries, otherwise directly under the
scan root, using the same `new_game_root` rule as Place update. The plan shows
the new folder before anything moves; undo removes the folder again when it is
empty. The next scan registers the new root as a game. A game without a disk
folder, or whose folder is outside the scan root, makes the item ineligible.

### 3. Preflight (per item, read-only)

Each check must pass or the item is blocked with a reason:

- **Containment:** source and game root both resolve inside the library scan
  root and the configured allowed bases (`is_safe_path_strict`). No path
  component of source, game root or destination is a symlink. The source is
  not the game root, an ancestor of it, or inside it.
- **Writable:** the source's parent and the game root (or Updates folder) pass
  `os.access(W_OK | X_OK)`, and the mount is not read-only (`statvfs` read-only
  flag where available). A read-only library is reported once at plan level
  ("This library is mounted read-only"), not as many item failures. Scan-only
  `/storage:ro` mounts are always read-only by design.
- **Same filesystem:** source and destination parent share a device
  (`st_dev`); otherwise blocked as "different disk".
- **New folder:** for a No game item, the new game folder must not already
  exist (case-insensitive), and its name must survive `sanitize_fs_name`.
- **Collision:** the destination `<game>/<updates>/<basename>` does not exist,
  compared case-insensitively against the Updates folder listing. Two
  candidates targeting the same destination name are both blocked.
- **Freshness:** the source still exists with the size and modified time seen
  at planning; otherwise the item is re-planned.

### 4. Plan

A plan is stored per library run:

- `update_placement_plans`: id, library_uuid, created_by, created_at, status
  (`draft`, `running`, `done`, `cancelled`), counts.
- `update_placement_items`: id, plan_id, unmatched_folder_id, game_uuid, class,
  reason, source_relative, destination_relative, source_size, source_mtime,
  state (`planned`, `approved`, `skipped`, `moved`, `failed`, `undone`),
  error_code, moved_at, undone_at.

Paths are stored relative to the library scan root and never returned as
absolute paths. The admin page (Libraries & scans → **Organize updates**)
lists items grouped by class with the game, the destination and the reason,
and offers **Move selected** and **Move all unambiguous**. Ambiguous rows link
to Place update.

### 5. Execute

- One plan runs at a time per library, holding a library lock that also blocks
  a scan of that library while it runs.
- For each approved item: re-run preflight, set the item to `moving` and
  commit (write-ahead), create the Updates folder if needed, `os.rename`, set
  `moved`, delete the Unmatched row, refresh `GameUpdate` rows through
  `process_game_updates`, commit.
- A permission, read-only or disk-full error stops the whole run (it will
  repeat for every item). Other errors fail only that item.
- If the database commit fails after the rename, the rename is reversed, as
  Place update does today.
- Runs in the background job runner with progress in Activity; a cap (for
  example 200 items) bounds one run.

### 6. Audit and recovery

- The items table is the audit log: who planned, who approved, what moved
  where and when. Each run also writes one Activity entry with the counts.
- **Undo** per item or per plan renames the destination back to the source
  path when the source path is free and the destination is unchanged, deletes
  the `GameUpdate` row, and restores the Unmatched row. Undo refuses rather
  than overwrites.
- **Crash recovery:** at startup, items left in `moving` are reconciled: if the
  destination exists and the source does not, mark `moved`; if the source
  still exists, mark `planned`; if neither, mark `failed` for review.

### 7. Automatic mode (last, opt-in)

A library setting **Organize updates after scan**: `off` (default),
`plan only` (build a draft plan after each scan), `move unambiguous` (plan and
execute Unambiguous and No game items without approval). The third mode is available only
after the library has completed at least one reviewed run, and is still fully
logged and undoable.

## Testing

- Unit tests on temporary folders: each class rule, sequel/edition tokens,
  duplicate names, case-insensitive collisions, symlinked components, source
  inside game root, read-only (`chmod` and a mocked `EROFS`), different device
  (mocked `EXDEV`), source changed after planning, failed commit reversal,
  undo refusal, and crash reconciliation of `moving` items.
- API tests for plan, approve, execute and undo envelopes, librarian/admin
  gating, and that no response contains an absolute path.
- A staging run against a copy of a real update folder layout before any
  production use.

## Production rollout

Moving game files on the NAS needs the owner's go-ahead in that session, a
fresh appdata backup and ops preflight. The first production run uses
`plan only`, then approved moves of a small batch, then the rest. Game files
have no separate backup, so every move must stay a reversible rename.

## Delivery phases

1. **Plan (read-only):** detection, classification, preflight, read API,
   Organize updates page showing the plan. *Implemented* in
   `oneirodex/utils/update_organize.py` and `GET /api/unmatched_folders/update_plan`
   (admin only). The plan is computed on each request and not stored; the plan
   tables and migration move to phase 2, where approval first needs them.
2. **Execute:** approve, run, audit, undo, crash reconciliation, and the
   freshness check. *Implemented* in `oneirodex/utils/services/update_moves.py`
   (admin only: `POST /api/unmatched_folders/update_plan/move`,
   `POST /api/unmatched_folders/update_moves/<id>/undo`,
   `GET /api/unmatched_folders/update_moves`). Differences from the sections
   above: one `update_moves` table is both the write-ahead record and the
   audit log (no separate plan table, since the plan is recomputed); the
   person approves by selecting items, and each item is re-planned before it
   moves and skipped if its destination or checks changed since they saw it;
   runs are synchronous with the 200-item cap rather than a background job;
   one run per library at a time is enforced in-process, and a running scan
   blocks a run (checked before each item) rather than holding a lock; the
   recovery runs in the periodic file-cleanup worker and leaves `moving` rows
   younger than 10 minutes alone.
3. **Automatic mode:** library setting and post-scan hook. *Implemented*:
   `libraries.organize_updates_mode` (`off` | `plan` | `move`, default `off`),
   read and set through `GET`/`POST /api/unmatched_folders/update_plan/mode`
   (admin only) from the Organize updates page, and
   `organize_after_scan` in `update_moves.py`, called at the end of a
   completed scan once the job is no longer running. `plan` writes the counts
   to Activity; `move` runs the phase 2 executor on every ready item (up to
   the 200-item cap) with no actor. The "reviewed run" gate is a `moved` or
   `undone` row in `update_moves` with a person as `created_by`; without one,
   `move` behaves as `plan` and says so in Activity. A failure never fails the
   scan.

## Decisions (owner, 2026-12-09)

- Automatic moves exist as an opt-in library setting, built in the last phase.
- An update with no matching game gets its own new game folder, placed in the
  library's folder layout.
