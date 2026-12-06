# Admin navigation

> **Doc status:** Active

The admin shell has a left rail (LHN) and a thin top bar (THN). The rule: the
rail says *where you are*, the top bar says *what else is here*.

## Left rail

Seven sections, each with an icon: Dashboard, Libraries & scans, Settings, Content,
Users, Integrations, System. Sections with several pages fold open (caret on the
heading; the fold state is remembered). Every sub-link carries an icon, as in the
member app. The **Member** group (Library, Log out) sits at the bottom.

**Settings** and **Integrations** unfold into four sub-sections each. A
sub-section is one rail row; the pages inside it are *not* in the rail.

| Section | Sub-sections (pages) |
|---|---|
| Settings | **Library & matching** (Server settings, Scan / match policy, ROM reference sets, Quality profiles, Storage) · **Play & emulation** (Emulators, Remote play) · **Presentation** (Themes, Cover Art Studio, Detail layout, Attract mode) · **Extend** (AI assist, Plugins & exports) |
| Integrations | **Metadata & art** (IGDB, Artwork & secondary, including the RetroAchievements connection) · **Stores & ownership** (Store connections, Meta / Quest) · **Messaging & identity** (SMTP, OIDC / SSO, Community chat, Chat emoji, LiveKit voice) · **Acquisition** (Arr module, Indexers) |

Each page has one home. The Support inbox is under Users; ES-DE / Pegasus export
is part of Plugins & exports.

The **System** rail section holds Ops glance, Statistics, Downloads admin, Danger
zone. **Admin help** is available in the Dashboard section of the rail and opens the
operator guide at `/admin/help`. The guide includes a quick start, library and scan
instructions, access management, SMTP setup, and maintenance. Use the topic links
to open and jump to a section. Member help is available at `/help`.
Statistics is read-only and summarizes library totals,
download activity, invitations, and favourites. Downloads admin lists queued zip
requests; deleting a request requires confirmation and removes the request record.

The Oneirodex logo at the top of both rails opens Discover by default. The mascot
opens its eyes when focused and opens its mouth when hovered or pressed. To change
the link, open **Look**, find **Interface**, enter a local path or an HTTP(S) URL in
**Rail logo destination**, then save. Use **Reset to Discovery** and save to restore
the default. Members see the new link the next time they load the app.

## Top bar

On Settings pages and Integration destinations, the top bar shows that
sub-section's pages as icon buttons (the current page is highlighted) plus a way
back to the section's overview (**All settings** / **Overview**). The
`/admin/settings` and `/admin/integrations` overview pages list each group as
rows; Integrations keeps its artwork tab controls in one place to avoid
duplicating them in the top bar. Automatic scan, Manual scan, and Scan jobs share
one top-bar page switcher under Libraries & scans.

## Page layout

Every page uses the same shell (`Page`: title, one-line lede, content) and the
same panel class. Ops (full-bleed board) and Art studio (its own header) are the
documented exceptions. Page-level actions go in the top bar; Save / Apply buttons
stay with their form.

## Dashboard and Ops boards

Widgets can be moved, resized, pinned, hidden and added — see
[ops-summary.md](ops-summary.md).

## For maintainers

Navigation lives in `frontend/admin-app/src/components/navConfig.ts`:
`SETTINGS_GROUPS` and `INTEGRATION_SECTIONS` define the sub-sections, their icons
and pages; the rail, the top bar (`SectionTopNav`), both overview pages, the
command palette (⌘K / Ctrl+K) and section highlighting all read from them, so a
page added there appears everywhere. Glyphs come from the shared
`frontend/shared/src/railIcons.tsx`; `SectionTopNav.test.tsx` fails if a page is
listed twice or names a glyph that does not exist.
