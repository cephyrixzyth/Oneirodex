# Settings & modules

> **Doc status:** Active

Admin settings use **grouped rows** at `/admin/settings` (one sheet, section headings, whole row → destination; `?section=` redirects). In the rail, Settings unfolds into four icon sub-sections whose pages are buttons in the top bar — see [navigation.md](navigation.md). Chrome is the React admin top bar (`frontend/admin-app`); settings pages use the shared React shell and guarded APIs. Live React bodies include Dashboard, Libraries/Scans hubs, Themes, Plugins, Announcements, **Support inbox**, and the **Integrations hub** (the same grouped rows as Settings: Metadata & art · Stores & ownership · Messaging & identity · Acquisition, with deep links into service settings). The `/admin/integrations` route serves the React overview; FastAPI serves the route, session and compatibility APIs.

**Integrations inventory API:** `GET /api/admin/integrations/inventory` (admin) returns `{integrations[{id,name,category,status,configured,enabled,admin_href,settings_href,notes}], count, hub_href}` covering IGDB, SteamGridDB, Giant Bomb, HLTB, RetroAchievements, Meta/Quest, SMTP, OIDC, Support, community chat, LiveKit, Arr connectors, and ownership register links — so the hub is not IGDB-only. The React Integrations page renders a **Provider inventory** grouped by category (with status + notes) under the grouped rows. RetroAchievements connects under **Integrations → Metadata & art → Artwork & secondary**; the inventory deep-link uses the supported `#artwork` tab. The React overview preserves the owned `#artwork`, `#meta_quest`, `#community`, and `#indexers` fragment destinations; React fragment links route to the matching integration panel, including provider inventory, ownership, community, email and IGDB settings.

**Community chat:** The legacy community settings form accepts text fields only and caps the complete form body at 16 KiB; file parts are rejected. Oversized forms receive HTTP 413.

**Fresh-install setup:** The progress indicator highlights the current step of the six-step wizard. The wizard creates the admin, optionally configures SMTP and feature preferences, optionally collects IGDB plus Steam Web API, SteamGridDB, Giant Bomb, MobyGames, and TheGamesDB credentials, and can save OIDC issuer/client details without enabling SSO. It then offers to create a first library and queue its initial scan. Provider credentials are saved only when that provider's configure checkbox is selected and a nonblank key is entered; unchecked values are ignored, blank values preserve existing credentials, and secrets are never rendered back into the form. HowLongToBeat can be toggled without a key. OIDC remains disabled during setup so the new admin can verify its issuer and callback before enabling an authentication provider. Keyless catalogue sources continue to work without setup. Integrations that require container environment values (for example LiveKit and *arr endpoints) remain visible in the Integrations inventory and require deployment configuration. Every step can be skipped; setup can finish without a library.

If a non-admin session is active while first-run setup is unfinished, the app signs that session out and returns to the admin sign-in page. This avoids sending the member back through setup and login in a redirect loop. If a setup form was opened before another request advanced the wizard, submitting it returns to the active step; routes with a legacy stale-step warning retain that guidance. If two first-admin submissions race, the app creates one admin account and sends the losing submission to sign-in with a setup-completed notice.

**Emulator release watch:** In Admin → Play → Emulators, choose **Stable** or **Prerelease**, then **Check releases**. The watch queries the public release listings of RetroArch, EmulatorJS, Ruffle, PCSX2, PPSSPP, Cemu, melonDS, mGBA, Flycast, xemu, Vita3K and ScummVM and reports when upstream is unavailable or rate limited. A failed check preserves the last successful observation in the current server process. The prerelease check scans the ten most recent upstream releases. The watch leaves installed versions unknown and never downloads or installs packages.

The flow follows the optional, ordered setup used by Plex and Jellyfin: establish the administrator first, let the operator skip optional services, and offer initial library creation before entering normal use. See [Plex Basic Setup Wizard](https://support.plex.tv/articles/200288896-basic-setup-wizard/) and [Jellyfin Setup Wizard Walkthrough](https://jellyfin.org/docs/general/post-install/setup-wizard/).

**Newsletter:** `/admin/newsletter` stays available when SMTP or the newsletter feature is off. The page explains which prerequisite is missing and keeps sent history readable; sending is disabled until both the feature and a working SMTP sender are configured.

**OIDC / SSO:** The legacy `/admin/integrations/oidc` URL redirects to the React OIDC panel at `/admin/integrations#oidc`. It saves issuer, client, callback, scopes and role mapping through the admin settings API. The API returns only whether a client secret is configured; submitting a blank secret preserves the stored value. Saving settings does not contact an identity provider. The `/admin/integrations#oidc` fragment opens the OIDC panel; other integration settings remain on the same React page or their dedicated React routes. See [OIDC / SSO](../runbooks/oidc-sso.md) before enabling sign-in.

**IGDB credentials:** Admin → Integrations → Metadata & art → **IGDB metadata** accepts a client ID and secret of at least 20 characters. Leave an already-saved secret blank to retain it. **Test connection** uses the saved credentials, even when the form has unsaved edits; it contacts IGDB. The settings form preserves the legacy save contract, while the separate JSON settings API keeps its stricter request validation. Legacy IGDB and SMTP JSON save requests are capped at 64 KiB before parsing.

**SMTP settings:** The form preserves the legacy save rules: enabling SMTP requires its connection fields, while disabled settings remain editable; a blank password keeps an existing saved password. Port 465 uses implicit TLS and requires TLS to stay enabled; other TLS-enabled ports use STARTTLS. **Test Settings** always checks the saved SMTP settings, even when edits are pending or SMTP is disabled in the form. It checks connection/authentication and does not send a message.

**Download requests:** `/admin/manage-downloads` lists each member's zip job and only the ZIP basename; the API does not return the stored full path. Deleting a request record requires a confirmation and does not delete a ZIP file. The React page uses the guarded admin API.

**Browser play engine (BP-0 / BP-1):** `GET`/`PUT /api/browser-player-settings` stores admin defaults under `GlobalSettings.settings.browser_player`. The only selectable default today is `webretro`; `emulatorjs` is reserved until that shell ships. Optional bool `nostalgist_nes_pilot` (default off) points **NES only** at `/static/vendor/nostalgist/play.html` (vendored Nostalgist + WebRetro `nestopia` WASM). Toggle it on **Admin → Emulators**. Browse payloads include `browser_player` / `browser_players_available` / `nostalgist_nes_pilot`. See [browser-play.md](../user/browser-play.md) and [browser-play-engines.md](../dev/browser-play-engines.md).

**Export packs:** Admin → Settings → Extend → **Plugins & exports** (and member Systems secondary section) download ES-DE `gamelist.xml` (`/api/export/esde`) and Pegasus metadata (`/api/export/pegasus`). Paths are portable under library roots — NAS/home mounts are not leaked.

**Server logs:** Admin → Ops → Full log (`/admin/ops?open=full-log`). Legacy `/admin/server_logs` redirects.

**Worker caps (scan/turbo):** New installs default scan threads **1**, turbo threads **4**, turbo batch **100**; runtime hard-caps via `ONEIRODEX_SCAN_THREAD_CAP` / `ONEIRODEX_IMAGE_DOWNLOAD_THREAD_CAP` / `ONEIRODEX_IMAGE_DOWNLOAD_BATCH_CAP` — not Compose `SCAN_*` env vars. See [libraries-and-scans.md](libraries-and-scans.md) · [unraid-deploy.md](../runbooks/unraid-deploy.md#cpu--scan-load-unraid-safe-defaults).

## Scan / match policy (W20-4)

- **Done (uncommitted):** Admin → Settings → **Scan / match policy** (`/admin/scan_match`) — React `ScanMatchSettingsPage` (shared React shell) + Settings hub card · admin vitest **7/7** claimed · BE `GET`/`PUT` `/api/admin/scan-match/config` live (scoring / dupe / peel wired · pytest claimed **13+21**).
- **Persist:** `GlobalSettings` (`settings.scan_match` JSON + `propose_only_scan`). Unset keys use defaults below.
- **Defaults:** `match_high_threshold` **0.92** · `match_ambiguous_gap` **0.08** · `dupe_title_threshold` **0.85** · `peel_profile` `conservative` · Stage C safe variant toggles **on** (`enable_year_drop_variant` · `enable_pack_peel_variant` · `enable_edition_peel_variant` · `enable_sequel_numeral_variant`).
- **Honesty:** propose-only never auto-imports (even high-confidence). API refuses mega-library / depth-3 family walk keys. `scanThreadCount` stays on Server Settings / worker caps.
- Propose-only also remains on **Server Settings** (`proposeOnlyScan` / `propose_only_scan`) with a link to this page.
- **Post-ship:** Reset Themes **not** required for this API (UI shell already shipped). Details: [libraries-and-scans.md](libraries-and-scans.md#scan--match-policy-w20-4).

## Default language

**Admin → Server → Default language** is the language for everybody who has not picked their own, and for the sign-in page. **Match each browser** uses the browser's language when Oneirodex has it, and American English when it does not. Each person can choose another language under **Preferences → Language**.

## Hub badges

Settings hub shows On/Off (and Storage “Apply off”) as pills beside the module title so you can see state without opening each page. Badge CSS ships in `admin-app.css` — Reset Themes is not required for the hub look; an **admin SPA rebuild** is.

## Feature defaults

Product modules default **on**. Disable during **setup → Features**, under **Admin → Features**, or via `.env` / Compose.

**Member chrome (Server Settings):** `showHelpButton` and `showTrailers` default **on**. They are baked into every member SPA shell on load (`data-show-help` / `data-show-trailers`), including Systems / Chat / Collections — not only Discover and Favorites. A missing JSON key must not hide those More destinations.

**Stays off by default:** `OIDC_ENABLED` (SSO/auth).
**Safety locks (also off):** `ENABLE_AI_AUTO_APPLY`, `ALLOW_HARDLINK_APPLY`.
**Patch catalog:** operator YAML/JSON at `PATCH_CATALOG_PATH` — Oneirodex does not scrape romhacking.net or similar sites.

| Env / module | Default | Notes |
|---|---|---|
| Most `ENABLE_*` product flags | on | See `.env.example` |
| `ENABLE_MALWARE_SCAN` | on | ClamAV when reachable + heuristics; blocks/skips on match; Admin → Features |
| `MALWARE_SCAN_BLOCK_ON_HIT` | on | Skip library adds on heuristic warn or ClamAV hit |
| `CLAMAV_*` | host `127.0.0.1:3310` (native) / `clamav:3310` (Compose profile) | Optional `docker compose --profile clamav up -d` |
| `ENABLE_LIVEKIT` | on | Needs `LIVEKIT_*` + compose profile for actual SFU |
| `ENABLE_VR_BROWSE` | on | `/vr` catalogue |
| `ENABLE_PCDOS_BROWSER` | on | Needs vendored dosbox WASM |
| `ENABLE_FREE_GAMES` | on | News free-games poller + API |
| `NOTIFY_APPRISE_URLS` / `NOTIFY_NTFY_URL` | unset | **Notification bus (INSP-6):** Apprise API notify URL(s) and/or an ntfy topic. Every admin alert that passes its `admin_notify_*` flag is also POSTed there (one event per alert); `NOTIFY_SOCIAL_TO_BUS=true` adds the social kinds (friend requests, mentions, DMs, free games), still gated by each member's own in-app preference. Test with `POST /api/admin/notify-bus/test`. Nothing bundled; a dead endpoint is logged once and never breaks the in-app notice. A per-member topic is sized in H-I |
| `ENABLE_GAME_ASSISTS` | on | Assist packs, and since INSP-45 the companion **overlay links**: `PUT /api/games/<uuid>/assists` takes `overlay_links: [{label, url, kind}]` (`map` / `guide` / `clip` / `wiki` / `other`; **http(s) pages only** — a `file:` URL is 422) and every PC title also gets a PCGamingWiki deep link with no pack at all. The stay-open Friends window shows them for the game on screen (`/social-companion?game=<uuid>`, the desktop companion passes the last launched title). Links beside the game — no memory access, no injection, nothing read from a running process |
| `ENABLE_SAVE_PATHS` | on | **Save location** row on PC details pages (INSP-1): one keyless fetch a day of the community save-location manifest, indexed into `static/library/save_paths/` (`SAVE_PATHS_MANIFEST_URL`, `SAVE_PATHS_CACHE_DIR`). Downloads are streamed with a 64 MiB decoded-body limit. Paths keep their `<winAppData>`-style placeholders; the desktop companion expands them for its own PC when asked to *Open save folder*, and refuses when a placeholder is unknown there. Nothing is synced or copied — the multi-device save story is sized in H-I |
| `ENABLE_MOD_CATALOG` | on | *Browse catalogue* in a game's Mods panel: Thunderstore and Modrinth, read-only, keyless. A hit is a name, version, loader and registry page — never a file. Integrations lists both plus CurseForge as *declined* |
| `ENABLE_MOD_CATALOG` | on | *Browse catalogue* in a game's Mods panel: Thunderstore, Modrinth and GameBanana (keyless) plus Nexus Mods behind `NEXUS_API_KEY`, all read-only. A hit is a name, version, loader and registry page — never a file. Integrations lists the four plus CurseForge as *declined* |
| `NEXUS_API_KEY` | unset | Personal key from your Nexus account page; turns on the Nexus tab (trending + latest for the game). Browse only — Nexus's terms forbid third-party download automation, and nothing here downloads |
| `ENABLE_ANTICHEAT_COMPAT` | on | Community anti-cheat compatibility list, one keyless fetch a day into `static/library/anticheat/`; downloads are streamed with a 16 MiB decoded-body and 100,000-row limit. Details show the status as *community reports*. `ANTICHEAT_FEED_URL` / `ANTICHEAT_CACHE_PATH` override the source and the file. Integrations lists it as **Anti-cheat reports**, configured once the first fetch has landed |
| `ENABLE_LINUX_COMPAT` | on | Linux / Deck fact on game details for Steam titles: the ProtonDB community tier with its report count and Valve's Steam Deck rating, looked up when a member opens the game and cached for three days (a miss for one day) under `static/library/linux_compat/`. `LINUX_COMPAT_CACHE_DIR` moves the cache |
| `ENABLE_EMAIL_DIGEST` | on | Scheduler on; members still opt in |
| `ENABLE_LOGIN_RATE_LIMIT` | on | In-process login and password-reset rate limits; reset email requests are limited by source IP and by an HMAC-keyed recipient bucket |
| `OIDC_ENABLED` | **off** | Also requires Admin → Integrations toggle |
| `BIOS_IMPORT_SOURCE` | unset | Folder of dumps you already own. Boot copies missing names (never overwrites). Admin → Emulators **Scan collection** uses the same path. [emulator-bios.md](../runbooks/emulator-bios.md) |

## Arr

- Env: `ENABLE_ARR_MODULE`, `ENABLE_ARR_HARDLINK_PIPELINE`, plus optional Prowlarr/Jackett/qBittorrent URLs in `.env`.
- Admin toggle via Arr settings / `PUT /api/arr/module` (env **or** DB enable).
- On by default; disable under Features if you are not using Acquire.
- **Native indexers:** Admin → Arr registry stores Torznab/Newznab entries in `GlobalSettings.arr_settings.indexers` (add one, JSON/CSV bulk, curated presets with empty API keys). Search merges enabled native endpoints **and** configured Prowlarr **and** Jackett.
- **Admin UI:** Arr page shows indexer table (ready/enabled/source, toggle, delete), add-one form, bulk JSON/CSV import, preset multi-select + Enable selected, hub URL fields, and `indexer_warnings` from status/search.
- APIs: `GET/POST /api/arr/indexers`, `POST /api/arr/indexers/bulk`, `POST /api/arr/indexers/enable-presets`, `PUT|PATCH|DELETE /api/arr/indexers/<id>`.
- Native indexer URLs use public HTTPS only so their API keys are never sent in plaintext; existing saved HTTP indexers fail closed until changed to HTTPS. Native indexers also use outbound SSRF checks (no LAN); hub URLs still respect `ALLOW_PRIVATE_LAN_URLS`. Hub URLs (Prowlarr, Jackett, qBittorrent, Transmission, SABnzbd, NZBGet) are re-checked every time they are called, and every redirect hop is re-checked too, not only when you save them. Connector failures are logged by exception type and host/path only — never the `?apikey=` query string — and the Acquire / Arr download and search routes answer with fixed wording ("Could not reach the download service", "The download service did not respond in time", "…returned an error (401)"), never the exception text, because that text holds the request URL (SABnzbd and AllDebrid send the key in the query string) and the address the host name resolved to; the details are in the server log. Outbound requests dial the address the host name resolved to (unless a proxy applies, see [Outbound proxies and URL forms](#outbound-proxies-and-url-forms)), so a host name this server cannot resolve is refused when it is used (`URL host could not be resolved`) even though it can still be saved while DNS is down; use an IP address or fix DNS/`extra_hosts`. A connector URL that carries credentials (`http://user:pw@proxy.lan`) keeps them across same-origin redirects, and `http://host` redirecting to `https://host` on the default ports keeps its credentials and API-key header the way `requests` does; any other origin change drops them, and the log says which headers were dropped (names only).
- Preset pack: `oneirodex/data/indexer_presets.json` (no secrets; admin-only display names).
- **Remote path mapping (`ARR_REMOTE_PATH_MAP`)** — set this whenever your download client runs in a **different container** than Oneirodex, which is the normal Unraid/Compose layout. qBittorrent reports paths from *its* mounts (`/downloads/…`), Oneirodex sees the same bytes somewhere else (`/storage/downloads/…`), and without a mapping the hardlink pipeline stats a path that does not exist here. The preview then says *"no source file found"* — true, but baffling when the file is plainly on disk.
  - Format: `remote=>local` pairs joined by `|`. `=>` because Windows paths contain colons; `|` because paths can contain commas.
  - Example: `ARR_REMOTE_PATH_MAP=/downloads=>/storage/downloads|/data/torrents=>/mnt/user/torrents`
  - Longest remote prefix wins, so a specific mapping beats a general one. A prefix only matches at a path separator, so `/downloads` never matches `/downloads-old`.
  - Leave empty when client and app share a filesystem view — unmapped paths pass through untouched.
  - When no mapping is set and a lookup fails, the preview reason now names the path it tried and points at this setting instead of just saying "not found".
- **Quality / release profiles (P1-12):** `GlobalSettings.quality_profiles` (multi-profile JSON). Admin → **Quality profiles** SPA at `/admin/quality_profiles` (`QualityProfilesPage`: list · set active · new · delete · edit · score probe; the server returns the shared React shell). APIs: `GET/POST /api/quality-profiles`, `PUT /api/quality-profiles/active`, `GET/PUT/DELETE /api/quality-profiles/<id>`. Active profile scores Arr search and extends scan name-clean with blocked/excluded terms.
  Select **New**, enter a profile name, and choose **Create profile**. If creation fails, the dialog keeps the name and shows the error.

## AI

- Env: `ENABLE_AI_ASSIST`, `ENABLE_AI_AUTO_APPLY`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`.
- Admin AI page (`/admin/ai`): React page; enable + Ollama URL/model (`PUT /api/ai/config`), explicit local connection test, match suggestions and doctor notes. Applying a title to an existing game requires explicit confirmation and is disabled unless `ENABLE_AI_AUTO_APPLY=true`; suggestions never change titles by themselves.
- Ollama-only by default; never required for core library use.

## Arr module

`/admin/arr` now has a native React page in the optional admin pilot, with indexer add/toggle/delete, bulk import, presets, connector settings, search results, and hardlink preview. Saved connector keys and passwords stay write-only; blank secret fields preserve existing values. Search is explicit, and sending a result to qBittorrent requires confirmation. Hardlink preview is read-only; Apply stays disabled unless the pipeline, helper, and apply environment gates are enabled, and applying previewed rows requires a second confirmation. The server returns the shared React page.

## Storage / hardlinks

- `ENABLE_HARDLINK_HELPERS` and `ALLOW_HARDLINK_APPLY` are **env-only** safety gates (no DB toggle). `ALLOW_HARDLINK_APPLY` stays **off** by product default.
- Admin page: **Settings → Storage** (`/admin/storage`) — React `StoragePage` (shared React shell).
- If status cannot be read, helpers and mount readiness remain unknown; Preview and Apply stay disabled until **Retry storage status** succeeds. A rejected preview preserves the source and destination draft.
- Status API: `GET /api/storage/status` — `helpers_enabled` · `allow_apply` · `games_path` · `games_exists` / `games_readable` / `games_writable` · `degrade_reason` (RO / apply-off honesty).
- Preview / apply: `POST /api/storage/hardlink/preview` · `POST /api/storage/hardlink/apply` (apply gated by helpers **and** `ALLOW_HARDLINK_APPLY`). Preview surfaces readable reasons, including **destination parent not writable (read-only mount?)**.
- Hardlink and proposal-cleanup failures return fixed wording; raw OS exceptions and local filesystem paths stay in server logs as exception classes only.
- Hub / page banners explain why Apply is disabled when helpers/apply are off or the games mount is RO.

## Noctiflux

Optional bridge to a Noctiflux file-processing server: compress disc images to CHD or RVZ, repack 7z/rar as zip, and unpack finished downloads into a library. Page: **Connections → Downloads → Noctiflux** (`/admin/noctiflux`). Setup, checks and API: [noctiflux.md](noctiflux.md).

## LiveKit voice

- Env: `ENABLE_LIVEKIT`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.
- Compose: `docker compose --profile livekit up -d` — [livekit-unraid.md](../runbooks/livekit-unraid.md).
- Plugin registry: `rtc.livekit` (configured when env is complete).

## Remote play (Moonlight / BYO host)

- Env: `ENABLE_REMOTE_PLAY` (**off** by default), optional `SUNSHINE_BASE_URL` / `WOLF_BASE_URL`, hint vars — see `.env.example`.
- Admin: **Settings → Remote play** (`/admin/remote_play`) or `PUT /api/admin/remote-play/config`. The form loads saved settings before enabling Save; failed loading offers Retry and prevents saving defaults. Save errors retain the draft and display the server message.
- Members: `GET /api/remote-play/status`; game details **Play via Moonlight** copies host + hints.
- **No Wolf/GOW in Oneirodex image** — operator runs Sunshine/Wolf on a GPU host; LAN URLs need `ALLOW_PRIVATE_LAN_URLS=true`.
- Plugin registry: `remote_play.moonlight`.

## Loading icons (admin lock / rotate)

Themes and the theme authoring guide use independently collapsible cards.
Folding a settings card keeps its current selections and any chosen upload.

- DB: `GlobalSettings.loading_icon_mode` (`rotate` \| `lock`, default **rotate**), `loading_icon_id` (catalogue id or null).
- Public bootstrap: `GET /api/loading-icon` (no admin auth — member/admin loading UIs).
- Admin: `GET`/`PUT /api/admin/loading-icon/config` — lock requires a catalogue id; rotate clears id.
- Catalogue ids: `ring`, `orbit`, `pulse`, `blocks`, `scan`, `arcade` — visuals are SPA/theme-owned.

## Malware scan

- Env: `ENABLE_MALWARE_SCAN`, `MALWARE_SCAN_BLOCK_ON_HIT`, `CLAMAV_HOST`, `CLAMAV_PORT`, `CLAMAV_SOCKET`.
- Compose: `docker compose --profile clamav up -d` — [docker-compose-deploy.md](../runbooks/docker-compose-deploy.md).
- Library scans **skip/block** adds on heuristic filename match or ClamAV hit when `MALWARE_SCAN_BLOCK_ON_HIT=true` (default).
- Admin status: `GET /api/admin/malware-scan/status` or Admin → Features.

## Challenge solver (BYO sidecar)

- Env: `ENABLE_CHALLENGE_SOLVER` (**off** by default), `CHALLENGE_SOLVER_URL`, `CHALLENGE_SOLVER_PROVIDER`, `CHALLENGE_SOLVER_TIMEOUT_MS`, `CHALLENGE_SOLVER_MAX_TIER` (default **5**; admin may raise).
- Reserved token API fields (`CHALLENGE_TOKEN_API_URL`, `CHALLENGE_TOKEN_API_KEY`, `provider=token_api`) are not a working integration: `TokenCaptchaClient` has no production call site, and Test solver supports the FlareSolverr-compatible path only. Do not expect these settings to solve challenges. Any future activation needs safe outbound transport and bounded responses.
- Compose: `docker compose --profile challenge up -d` (Ops) — FlareSolverr-compatible TRAWL sidecar on LAN only.
- Admin → Features: enable, solver URL, provider, max tier, **Test solver**; status `GET /api/admin/challenge-solver/status?probe=1`.
- Opt-in only — not bulk-enabled with OIDC/AI apply locks. Solver URL validated via `validate_connector_http_url` + `ALLOW_PRIVATE_LAN_URLS`.
- Acquire (*arr search / debrid HTTP) retries **once** through the solver when a challenge page is detected and the module is on.
- Solver failure diagnostics retain only the exception class; request URLs, query parameters, and raw exception text stay out of logs and status responses.
- Artwork application and search failures use fixed wording; upstream exception text, URLs and credentials are not included in API responses.

## Ambient lighting (Hyperion.ng / Home Assistant / WLED / OpenRGB)

- Env: `ENABLE_AMBIENT_LIGHTING` (**off** by default), `LIGHTING_PROVIDER` (`off` \| `hyperion` \| `homeassistant` \| `wled` \| `openrgb`).
- Hyperion: `HYPERION_URL`, optional `HYPERION_TOKEN`, `HYPERION_PRIORITY` (default 50), `AMBIENT_ACCENT_COLOR`.
- Home Assistant: `HA_URL`, `HA_TOKEN`, `HA_LIGHT_ENTITIES`, optional `HA_PLAY_SCENE` / `HA_STOP_SCENE`.
- WLED: `WLED_URL`; in the panel, optional presets for playing and stopped. Without a play preset the strip shows the accent color; without a stop preset it turns off.
- OpenRGB: `OPENRGB_HOST` (`host` or `host:port`, default 6742) with the SDK server on in OpenRGB 0.6 or later. The panel names a saved OpenRGB profile to load while playing and an optional one for when play stops.
- Play session start/stop hooks fire-and-forget — never block play launch. Child accounts never trigger lighting.
- Configure in the native **Admin → Features → Ambient lighting** panel or through the environment settings above. The panel stores provider settings through the admin-only config API and never returns saved tokens; blank token inputs preserve the saved credentials. **Test connection** asks for confirmation because it may briefly turn on lights or a Home Assistant scene, and the test does not restore the previous scene. Status: `GET /api/admin/ambient-lighting/status`; `probe=1` contacts the configured connector. The server returns the shared React page.
- URLs validated via `validate_connector_http_url` + `ALLOW_PRIVATE_LAN_URLS`.

## Support → GitHub

- Env: `SUPPORT_GITHUB_TOKEN`, `SUPPORT_GITHUB_REPO` — [support-inbox.md](support-inbox.md).
- No Discord webhooks; library events notify admins in-app (`admin_notify_*`).

## Art studio (cover placeholders)

Use the card headings to fold the Cover editor, Library default covers,
Backup & stock, and System marks in Art Studio, or Single title, Image queue,
and Missing covers in the Images tools. Folding the editor preserves its draft
and generated preview.

- **Admin → Settings → Art studio** or `/admin/art_studio` (React; admin/ops only). Tabs: **Studio** · **Backup & stock** (`#stock`) · **System marks** (`#marks`) · **Pick & queue** (`#images`).
- Local Pillow renderer — aurora tokens (`--od-*`), no paid cloud AI. Preview/generate use **artistic** compositions by default (`artistic: true` on `POST /admin/api/art-studio/preview`; optional `artistic: false` for legacy flat A/B). Idle **title scale is 1.3×** (floor 0.85×); the slider always posts `title_scale`.
- **Title-first studio:** large live preview stage; typing a title debounces preview. System / platform selector + preview size toggles (200×300 · 400×600 · 960×540 wide). Soft-fails preview lag with toast.
- **Actions:** Preview · Generate pack · Download ZIP · Set as fallback · Apply to game UUID.
- **Backup & stock** (`#stock`): thumbnail grid of platform packs + stock motifs from `GET /admin/api/art-studio/stock`; ungenerated packs auto-call `POST …/stock/generate` on apply. Select → preview → **Use as library default** / **Set fallback** via `POST /admin/api/art-studio/apply` (`mode=fallback|library`). Soft empty state if catalog 404. The library create/edit React form links here.
- **Library default covers** panel shows current `default_cover.jpg` / `default_library.jpg` with **Regenerate defaults** CTA.
- **Batch placeholders** (collapsed) for no-cover titles via `POST /admin/api/art-studio/batch-generate` (alias: `apply-batch`) first, then `POST /admin/api/covers/batch/apply` (`generate_only`) fallback.
- **Auto-pick (ImagesPage):** `POST /admin/api/covers/batch/apply` with `policy=sgdb_then_igdb_then_generate` (library / platform / service filters). Mass search: `POST /admin/api/covers/batch/search`.
- **Single-title picker:** `POST /admin/api/covers/search` + `POST /admin/api/covers/apply`. Identify chips from `GET /api/search_metadata/sources` (Meta Quest / Epic / itch / Giant Bomb / MobyGames / TheGamesDB) search via `GET /api/search_metadata?source=`. Optional `MOBYGAMES_API_KEY` / `THEGAMESDB_API_KEY` — empty results when unset.
- Remote artwork downloads are streamed and capped at **25 MiB**; a larger provider response is refused before it is written to the library.
- Queue rows show `failure_reason` (and `last_error` fallback); list responses surface `image_save_path.error` when the images volume is not writable.
- API: `POST /admin/api/art-studio/preview|generate|apply|apply-batch`, `GET /admin/api/art-studio/download/<pack_id>`, `POST /admin/api/art-studio/batch-generate`, `GET /admin/api/art-studio/stock`, `POST /admin/api/art-studio/stock/generate`, `GET /admin/api/art-studio/system-marks`, `GET /admin/api/art-studio/system-marks/lab`, `POST /admin/api/art-studio/system-marks/generate`; covers mass tools under `/admin/api/covers/*`.
- **Systems hub marks** (AI): Art Studio tab **System marks** (`#marks`) lists per-theme progress and can generate missing / force-redo via `GET/POST /admin/api/art-studio/system-marks`. The **Lab** on that tab generates **one** theme×platform pair (editable prompt, preview, attempt log) via `GET …/system-marks/lab` and `POST …/generate` with `platforms` + optional `prompt`. Square WebPs land under `static/library/system-marks/<theme>/<platform>.webp`. Existing art in retired theme folders remains available as a compatibility fallback and is included in progress; the member Systems page tries canonical art, compatible legacy art, then the per-system SVG glyph. Generating new art still requires `ENABLE_AI_ARTWORK` + `AI_ARTWORK_URL`; no automatic generation occurs when a mark is missing. CLI: `python scripts/generate_system_marks.py --all`. Full batch regen is ops-gated (quality hold).
- **System templates:** generated covers use per-system palette + glyph (NES/SNES/PS1/Switch/PC/…) so 200×300 tiles stay readable — not a generic subtitle-only placeholder.
- **Meta Quest Store:** identify `GET /api/search_metadata?source=meta_quest|meta|quest` · ownership CSV `POST /api/ownership/meta_quest/csv` · `META_QUEST_API_MODE` / `META_QUEST_UNOFFICIAL_GRAPHQL` (off by default) (local strategy notes). Public title search and product lookups identify requests with the running Oneirodex version.
- **Store connections (admin):** `/admin/ownership` (Integrations → Ownership registers) lists each member's store links with one state per store (Linked, Syncing, Partly synced, Reconnect needed, Sync failed, …), the last sync's redacted reason ("Admin can fix" marks operator-side causes such as a refused household token or a missing server key), record counts and which sign-in a sync uses (member / household / **unknown** — a GOG, Amazon or Xbox sign-in saved before LIB-04 on a server that has a household token for that store; older versions stored the household token on member accounts unmarked, so ask those members to reconnect after upgrading). It never shows tokens, store account IDs or title lists. **Retry sync** runs a member's sync with their own saved sign-in (not offered when only the member can fix it); **Stop sync** is offered only for GOG / Epic / Amazon, which stop between pages. Household configuration appears as presence flags. API: `GET /api/admin/ownership/connections`, `POST …/<user_id>/<store>/sync|cancel`.
- **Ownership register:** members link Steam / GOG / Epic / Amazon under **More → Ownership**. Steam Web API, unofficial GOG Galaxy refresh token, unofficial Epic device auth, unofficial Amazon Nile/Heroic token — IDs and names only; the register itself never downloads. Household env: `STEAM_WEB_API_KEY`, `GOG_REFRESH_TOKEN`, `EPIC_DEVICE_AUTH`, `AMAZON_REFRESH_TOKEN` / `AMAZON_DEVICE_SERIAL` / `AMAZON_NILE_JSON`. **Xbox and PlayStation (INSP-42) are register-only, unofficial and opt-in:** CSV imports work without provider APIs; the 100,000-title per-account cap applies across stores. Live sync runs only when `ENABLE_UNOFFICIAL_STORE_SYNC` names the store (`xbox,psn` or `all`; unset = off, decision G5) *and* the client is installed (`psnawp` ships in the Docker image; `python-xbox` is in `requirements-optional.txt`) *and* a member saved a token on the Ownership page (`python-xbox` tokens JSON; PSN `npsso`). For the PSN token, sign in at playstation.com, open `https://ca.account.sony.com/api/v1/ssocookie` in the same browser and paste what it shows: the whole `{"npsso":"..."}` answer or just the value. It lasts about two months. Without any of the three the sync button says which is missing in one sentence; the Integrations rows and plugins `store.xbox` / `store.psn` read *disabled* until opted in, *available* until the client exists. Household fallbacks `XBOX_TOKENS_JSON`, `XBOX_CLIENT_ID` / `XBOX_CLIENT_SECRET`, `PSN_NPSSO`. For Xbox, install the optional `python-xbox[cli]` extra if you need to create a new token file with `xbox-authenticate`. Existing token JSON can be reused. A simpler Xbox path needs no package: a member pastes their **OpenXBL key** (sign in at xbl.io with the Microsoft account, copy the API key), or the household sets `OPENXBL_API_KEY`; it still needs `xbox` in `ENABLE_UNOFFICIAL_STORE_SYNC`. A 401 fails closed; nothing is ever downloaded. Nintendo stays CSV.
- **Play activity from stores:** Steam sync (official Web API) also keeps playtime, last played and achievement counts for played games. PlayStation sync adds playtime and trophy counts; Xbox through OpenXBL adds Gamerscore achievements and playtime (one request per recently played title, 40 a sync). Each later sync's playtime increase lands on the member's Playtime calendar on the day it was played, and play status sets itself (Unplayed, Playing, Completed at 100 %) without overriding a status the member picked.
- **Credential storage:** linked store credentials and reusable admin integration secrets use authenticated, versioned encryption with an operator-managed key ring. Configure `ONEIRODEX_REUSABLE_SECRET_KEYRING_FILE` (the existing `ONEIRODEX_STORE_CREDENTIAL_KEYRING_FILE` remains a compatibility alias) and keep the key ring outside database/library backups, with an independent protected backup. `GET /api/admin/integrations/inventory` reports `credential_storage.available` and a recovery message without exposing the key path or key IDs. If the key is missing, unreadable, or does not include an envelope's key ID, keep the ciphertext and restore the matching key-ring backup; do not reset the key or edit ciphertext. If no backup is available, reconnect affected integrations. API projections omit or mask secret values. After upgrading the schema, stop old-version writers and run `python scripts/migrate_reusable_secrets.py` to encrypt GlobalSettings connector, provider, OIDC, SMTP, and *arr/debrid/indexer credentials; run `python scripts/migrate_store_credentials.py` for linked-store credentials. Both commands require the explicitly configured key ring, do not load `.env` or fall back to `TEST_DATABASE_URL`, verify ciphertext before clearing legacy values, commit one row at a time, and can be rerun. External databases also require process-level `DATABASE_URL`; embedded mode resolves the database from `ONEIRODEX_CONFIG_DIR` (default `/config`). Pre-conversion database backups may contain plaintext credentials and must remain protected.
- Disk failures (read-only `IMAGE_SAVE_PATH` / generated-pack folder, out of space) surface as a JSON `error` and show in the red alert banner instead of a bare 500 — check the message for the exact path/permission problem. If applying a pack to a game fails partway (DB error after the file was written), the orphaned file is cleaned up automatically.
- Artwork picker: [steamgriddb-artwork.md](../runbooks/steamgriddb-artwork.md) · [libraries-and-scans.md](libraries-and-scans.md#image-queue-and-per-game-artwork).

## Generated cover art

Optional, **off by default**, and self-hosted only. This is the one feature that
talks to an endpoint outside the process, so it stays opt-in.

| Flag | Effect |
|---|---|
| `ENABLE_AI_ARTWORK` | Master switch — default **false** |
| `AI_ARTWORK_URL` | Your endpoint, e.g. `http://sdnext:7860`. No default; generation refuses without it |
| `AI_ARTWORK_ENGINE` | `a1111` (default) — the A1111 REST API, which **AUTOMATIC1111**, **SD.Next** and **Forge** all implement |

- Calls `POST /sdapi/v1/txt2img` on your endpoint. Nothing leaves your network;
  there is no hosted provider and no API key to buy.
- The JSON response is streamed and capped at **25 MiB** before it is parsed;
  oversized or interrupted responses fail without replacing the existing art.
- `AI_ARTWORK_ENGINE=comfyui` is recognised but **not implemented** — it raises
  a clear error naming the missing workflow rather than silently producing
  nothing. Use `a1111` for now.
- Generated rows are marked `is_generated` with `generated_by`. Regenerating
  replaces only the previous *generated* image, so hand-picked or scraped art is
  never clobbered.
- Filesystem failures while saving generated art return a generic error; the API
  does not include the configured image directory in the response.
- Routes: `POST /admin/api/artwork/generate` (one game) ·
  `POST /admin/api/artwork/generate/batch` (fill missing covers).
- Compose ships an SD.Next sidecar under the `artwork` profile
  (`docker compose --profile artwork up -d`) — see `docker-compose.yml`. That
  service overrides the image's CMD: `saladtechnologies/sdnext:latest` still
  passes `--skip-tests`, which its pinned SD.Next checkout does not define, so
  the stock command dies at argparse with *unrecognized arguments* before the
  server ever binds. Its volumes mount at `/webui/data/models` and
  `/webui/outputs` — the image has no `/app`. Its healthcheck probes with
  `wget`, because the image ships no `curl`: a `curl` probe fails with
  "executable file not found" and the container sits unhealthy forever while
  serving fine.
- **GPU is opt-in and never assumed.** The sidecar runs on CPU by default —
  extremely slow, but it runs. `docker-compose.yml` requests no GPU at all,
  because an NVIDIA reservation on a host without a loaded driver fails
  container create (`nvml error: driver not loaded`) and takes the whole stack
  update with it. If the *Docker host* has the driver and the NVIDIA Container
  Toolkit, opt in with `COMPOSE_FILE=docker-compose.yml:docker-compose.gpu.yml`.
- **GPU on a different machine?** Do not start the profile. On a Windows GPU
  box use [`docker-compose.artwork-local.yml`](../../docker-compose.artwork-local.yml)
  ([artwork-gpu-workstation.md](../runbooks/artwork-gpu-workstation.md)) and set
  `AI_ARTWORK_URL=http://<host>:7860` — the backend only makes an HTTP call.
  Making that turnkey (pairing, health, queueing) is backlog **GPU-N**.

Prefer to supply your own art instead? See
[theme-fonts-and-images.md](theme-fonts-and-images.md#batch-artwork-upload).

## Scan freshness checks

| Flag | Effect |
|---|---|
| `SCAN_CHECK_FRESHNESS` | Check version / updates / DLC after a library scan — default **false** |
| `SCAN_FRESHNESS_LIMIT` | Titles checked per run; default **50** |

Off by default deliberately: each check is outbound store HTTP traffic, so a
routine scan must not start doing it without being asked. The cap keeps a large
first scan from turning into thousands of requests.

## Theme fonts

| Flag | Effect |
|---|---|
| `FONT_PATH` | Where uploaded/dropped-in fonts live. Empty = `static/library/fonts` |
| `FONT_MAX_BYTES` | Per-file upload cap; default `8388608` (8MB) |

Font *files* are operator-supplied — the registry ships the faces, not the
binaries. Full guide: [theme-fonts-and-images.md](theme-fonts-and-images.md).

## Other env toggles

| Flag | Effect |
|---|---|
| `ENABLE_VR_BROWSE` | Member VR catalogue |
| `DAT_HASH_INNER_ARCHIVE` | Open zip/7z/rar and hash the inner dump when the outer archive hash misses (default on) |
| `ENABLE_FREE_GAMES` | News free-games poller + API (default on) |
| `ENABLE_MOD_CATALOG` | Read-only mod registry browse (Thunderstore, Modrinth, GameBanana, Nexus) in the Mods panel (default on) |
| `NEXUS_API_KEY` | Personal Nexus Mods key; browse only (unset = the Nexus tab says it needs a key) |
| `ENABLE_ANTICHEAT_COMPAT` | Community anti-cheat list, daily fetch + details fact (default on) |
| `ANTICHEAT_FEED_URL` | Where the list is fetched from (default: the public games.json) |
| `ANTICHEAT_CACHE_PATH` | Where the fetched file lives (default `static/library/anticheat/games.json`) |
| `ENABLE_LINUX_COMPAT` | ProtonDB + Steam Deck fact on Steam game details (default on) |
| `LINUX_COMPAT_CACHE_DIR` | Where those answers are cached (default `static/library/linux_compat/`) |
| `ITAD_API_KEY` | IsThereAnyDeal key: adds ITAD deals and lowest-price flags to Discover's deep-discount row (CheapShark stays on without it) |
| `ITAD_COUNTRY` | Price region for ITAD deals (default `US`) |
| `LAUNCHBOX_METADATA_PATH` | LaunchBox Games DB dump (`Metadata.zip` or `Metadata.xml`) used as an offline metadata source, matched by exact title and platform |
| `LAUNCHBOX_METADATA_DOWNLOAD` | `true` fetches that dump monthly instead (default off) |
| `SCREENSCRAPER_DEV_ID`, `SCREENSCRAPER_DEV_PASSWORD` | ScreenScraper app credentials. With them, a console ROM no IGDB search, reference DAT or hash service knows is identified by checksum or disc serial (only when ScreenScraper lists a dump with that checksum or serial), with box art, synopsis, developer, publisher and genres |
| `SCREENSCRAPER_USER`, `SCREENSCRAPER_PASSWORD` | Optional ScreenScraper member account (higher daily quota) |
| `ENABLE_SCREENSCRAPER` | `false` turns ScreenScraper off without removing the credentials |
| `ENABLE_PLAYMATCH` | `true` turns on Playmatch, the keyless community lookup from a ROM's checksums to its IGDB id (default off). It is asked when the IGDB title search, reference DATs and hash service miss, and needs IGDB set up for the title. The request carries the checksums, file name and size |
| `PLAYMATCH_API_URL` | Another Playmatch instance (default `https://playmatch.retrorealm.dev/api/v2`) |
| `LANCACHE_LOG_DIR` | Folder in the container with a LanCache's access log, mounted read-only (default `/lancache-logs`) — [home-assistant-and-lan-cache.md](home-assistant-and-lan-cache.md) |
| `CAPTURES_DIR` | Folder in the container with screenshots and clips, (default `/captures`); read-only is enough unless members keep browser clips there — [captures.md](captures.md) |
| `MEDIA_SHELF_DIR` | Empty folder in the container for the shelf Jellyfin, Emby or Kodi reads (default `/media-shelf`) — [wake-and-media-shelf.md](wake-and-media-shelf.md) |
| `ENABLE_SUBSCRIPTION_CHECK` | `true` marks wishes that Game Pass or EA Play includes (default off). Reads Microsoft's public lists once a day; `SUBSCRIPTION_MARKET` is the two-letter country, `US` when empty |
| `ENABLE_GOG_COPIES` | `true` lets an admin keep copies of their own GOG installers (default off) — [gog-copies.md](gog-copies.md) |
| `GOG_COPIES_DIR` | Folder in the container for those copies (default `/gog-copies`) |
| `ENABLE_PLUGIN_INSTALL` | `true` lets an admin install event-hook plugins from the Plugins page (default off; needs `ENABLE_PLUGIN_HOOKS`) |
| `GAME_SERVER_DOCKER_HOST` | Docker endpoint (`tcp://socket-proxy:2375` or `unix:///var/run/docker.sock`) for Start, Stop and Restart on the Game servers page; unset shows status only |
| `GAME_SERVER_PANEL_URL`, `GAME_SERVER_PANEL_KEY` | Address and client API key of a game server panel (Pterodactyl or Pelican). On the Game servers page, write `panel:` and the server's short id where the Docker container goes, and Start, Stop and Restart go through the panel |
| `ENABLE_SPEEDRUN_RECORDS` | `true` shows the world's fastest times on a game's Scores tab (default off). Sends the game's name to speedrun.com and keeps the answer for a day; the times are theirs, shared under CC BY-NC 4.0 |
| `LAUNCHBOX_CACHE_DIR` | Where the dump and its search index live (default `static/library/launchbox/`) |
| `FREE_GAMES_POLL_HOURS` | Free-games refresh interval (default 3) |
| `ENABLE_EMAIL_DIGEST` | Batched digest scheduler (default on; members still opt in) |
| `EMAIL_DIGEST_INTERVAL_HOURS` | Digest poll interval (default 24; clamp 1–168) |
| `ENABLE_PCDOS_BROWSER` | Allow PC DOS browser play when dosbox WASM is vendored (default on; still needs WASM on disk) |
| `ENABLE_LOGIN_RATE_LIMIT` | In-process login / password-reset rate limit (default on) |
| `LOGIN_RATE_LIMIT_ATTEMPTS` | Max failures per window (default 10) |
| `LOGIN_RATE_LIMIT_WINDOW_SECONDS` | Window seconds (default 300) |
| `OIDC_ENABLED` + Admin Integrations | SSO (also see OIDC runbooks) |
| Custom chat emoji | Admin → Integrations → Community → **Manage custom chat emoji** (max 20) |
| `ALLOW_PRIVATE_LAN_URLS` | Allow admin *arr/Ollama/ambient-lighting/game-server-health **connector** URLs on RFC1918 and the Tailscale/CGNAT range `100.64.0.0/10` (user/indexer fetches stay blocked; cloud metadata endpoints — `169.254.169.254`, `100.100.100.200` (Alibaba), `168.63.129.16` (Azure wire server), `192.0.0.192` (Oracle), `fd00:ec2::254` and `fd00:ec2::23` (AWS IPv6) — are never reachable, by address or by a name that resolves to one, and not when the IPv4 address is wrapped in IPv6: IPv4-mapped, NAT64 `64:ff9b::/96` and `64:ff9b:1::/48`, 6to4, Teredo, IPv4-compatible and SIIT forms are unwrapped and checked too). The check runs on every request and every redirect hop. An Ollama URL from `OLLAMA_BASE_URL` (or the built-in `127.0.0.1` default) is the operator's own choice and stays reachable with the flag off; one saved in Admin is held to the flag |
| `CHEAT_STORAGE_MAX_BYTES` | Total `.cht` storage across every game (default 0 = 256 MB). Each game is also capped at 200 files of 1 MB; a new file past either bound is refused with 409 `conflict`, and the count-then-write check holds a lock file in the cheats folder, so simultaneous uploads cannot exceed it even from several worker processes. A value that is not a whole number of bytes (`256MB`) is ignored with a warning in the log, as it is for `EMULATOR_BIOS_MAX_BYTES` |
| `OIDC_LOCK_ROLES` | Don’t overwrite roles on every SSO login |
| `ENABLE_CHALLENGE_SOLVER` | **off** — BYO FlareSolverr/TRAWL sidecar for challenged acquire fetches |
| `CHALLENGE_SOLVER_MAX_TIER` | Default **5** (admin may increase) |

### Outbound proxies and URL forms

Server-side fetches (connectors, indexers, metadata and artwork providers, notification webhooks) follow the standard proxy variables the way `requests` does: `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY` and `NO_PROXY` (host names, `.suffix` entries, IP addresses, CIDR ranges, or `*`).

- **No proxy applies** (variable unset, or the host matches `NO_PROXY`): Oneirodex connects to the address it just checked and keeps the host name on `Host` / TLS, so a name that changes its answer between the check and the connection cannot steer the call (DNS-rebinding protection).
- **A proxy applies:** the host name is checked as usual (loopback, private, link-local and cloud-metadata addresses stay refused), then the *name* goes to the proxy, which resolves it and connects. HTTPS uses `CONNECT host:443` with normal SNI, so name-based proxy rules and virtual hosts work. Oneirodex cannot pin a connection the proxy makes, so **DNS-rebinding protection then rests with the proxy**, on every redirect hop too. Configure the proxy to refuse loopback, private (RFC 1918 / ULA), link-local and cloud-metadata destinations, or list your LAN hosts in `NO_PROXY` and let everything else go out. IPv6 addresses that embed IPv4 are checked for the well-known NAT64, 6to4, Teredo and mapped forms only; a site-specific NAT64 prefix is not recognised. A name this server cannot resolve is passed on for the proxy to decide; without a proxy it is refused (`URL host could not be resolved`).
- The proxy decision uses the **host name in the URL**, not the address it resolves to. A LAN connector configured by name (`http://nas.lan:8989`) needs `nas.lan` (or `.lan`) in `NO_PROXY`, otherwise its API key goes to the proxy; one configured by IP address matches `NO_PROXY` entries for that IP or its CIDR range.
- **`Invalid URL`:** a URL is refused when Python and `requests` would read a different host out of it, or when its host part holds characters RFC 3986 does not allow (a backslash, a space, `^`, `|`, braces) or an impossible port. `http://127.0.0.1\@example.com/` is `example.com` to one parser and `127.0.0.1` to the other. Percent-encode special characters in credentials embedded in a connector URL (`@` becomes `%40`), or use the separate username/password fields.

## Mods & household game servers

- **`ENABLE_MOD_TRACKING`** (default on) — per-game mod registry at `/api/games/<uuid>/mods` (librarian/admin CRUD; members read; child read-only). Summary: `GET /api/mods/summary`. Each row carries `id`, `name`, `version`, `source_url`, `notes`, `enabled`, `load_order` and — since INSP-36 — **`loader`**: the mod loader it needs (`bepinex`, `melonloader`, `smapi`, `lovely`, `forge`, `fabric`, `quilt`, `neoforge`, `manual`, `none` are the suggested words, any slug is kept). The pack has a `default_loader` rows inherit (`PATCH /api/games/<uuid>/mods/pack`, or `default_loader` on the bulk `PUT`). Bodies are validated (`422` on unknown fields). The companion only *reads* the loader — its apply result says *Needs BepInEx installed — not managed here*; nothing installs a loader. The details page has a **Mods** panel: everyone sees the tracked list; a librarian gets the default loader, an add form and **Browse catalogue** — `GET /api/games/<uuid>/mods/catalog?source=thunderstore|modrinth|gamebanana|nexus&q=` (librarian). The answer says `status: ok` with hits, or `status: unavailable` with `hits: null` and a note when the registry had no data — never a silent empty list. *Add to list* files the hit through the ordinary `POST` with the registry page as `source_url`. The shared link check allows absolute HTTP(S) URLs only; unsafe registry links are shown as unavailable and cannot be added or marked updated. **Profiles (INSP-37):** a pack can hold up to 32 named sets of mod ids (`GET|POST /api/games/<uuid>/mods/profiles`, `DELETE …/profiles/<id>`); `POST …/profiles/<id>/activate` is the one-click enable set — the profile's rows on, every other row off, `active_profile` remembered — which is exactly what the companion's next *Apply mods* stages. `GET …/profiles/<id>/export` returns an `od-mod:` code (base64url JSON: name, default loader, and each mod's name / version / loader / source page — never a file); `POST …/profiles/import {code}` creates the profile on *this* game from what it already tracks (matched by id, then by `source_url`) and returns the rest as `missing` — nothing is invented. Members can read and copy codes; writes are librarian. **Compat and freshness (INSP-38/39):** a row may list `requires` (ids of rows that must be staged first; unknown ids are pruned on read) and `latest_seen_version`. `GET …/mods` also returns `loader_conflicts` — enabled rows whose `loader` disagrees with the pack `default_loader` (both set, neither `manual`/`none`); the panel says so and the **companion refuses to apply** that set until the rows or the default agree. The catalogue drawer marks hits the pack already tracks (`tracked_id`, by source URL) and, when the registry's version differs, `update_available`; *Mark updated to vX* is an ordinary row write. Thunderstore hits carry `dependencies` (package names) and *Add with N needed* files them first, then the hit pointing at them. The companion refuses an empty or short download (`Content-Length` mismatch) before writing it, and re-stages from `source_url` on the next apply — that is the integrity repair.
- **Game servers** — admin CRUD at `/api/game-servers`; members/children read join info only. Bearer clients need `read:social` for list, detail, status, and ACL reads; browser sessions retain their existing access. Ops summary `services.game_servers` includes TCP/HTTP health chips; per-server status: `GET /api/game-servers/<uuid>/status`.

Related: [libraries-and-scans.md](libraries-and-scans.md) · [docker-compose-deploy.md](../runbooks/docker-compose-deploy.md) · [oidc-sso.md](../runbooks/oidc-sso.md) · [troubleshooting.md](troubleshooting.md)

## Personal API tokens (companion / thin)

- **API:** `GET/POST /api/tokens`, `DELETE /api/tokens/{id}` — any logged-in member.
- **Presets:** `POST` body `"preset": "companion"` (`read:library` + `write:download` + `write:presence`) or `"preset": "thin"` (`read:library` + `read:social` + `write:presence`; **no** download). List response includes `scope_presets`.
- **Member data reads:** Bearer tokens need `read:library` to access `/browse_games`, game search/details/editions/versions/freshness/images/VR, Discover feeds and pins, member library filters/platforms, ES-DE/Pegasus exports, game-health detail, favorites and game status, collections, store-ownership status/title review, the updates inbox/search/wanted list, playtime history/share cards, saved filters, wishlist requests, account preferences, mod state/catalog/profiles, related media, RetroAchievements handles/progress, trailer filters/random picks, assist packs, and the user's download list/status. A social-only token cannot read those member library/account payloads. Browser sessions retain their existing access. Shared taxonomy and provider capability metadata remain available without this scope.
- **Library writes:** Bearer tokens need `write:library` to change favorites or play status, save Discover pins or filters, create or cancel wishlist requests, manage wanted-update entries, update member preferences or detail layouts, edit personal collections, start/update playtime sessions, run on-demand freshness checks or bounded update scans, manage store ownership links/imports/syncs, import launcher libraries, match owned titles, or start a free-game ownership assist. The companion and thin presets do not include this scope; API clients that need these writes must create a custom token through `POST /api/tokens` with `scopes: ["read:library", "write:library"]`. `read:library` alone remains read-only for these routes; browser sessions keep their existing CSRF-protected behavior. Bearer requests to `GET /api/acquire/search` also require `read:library` so social-only tokens cannot trigger configured indexer searches.
- **Admin user writes:** `PUT /admin/api/user/0` creates a user; `PUT` and `DELETE /admin/api/user/{user_id}` update or delete one. These accept Bearer tokens with the `admin` scope. Read-only tokens are denied; browser sessions continue to require CSRF protection.
- **Thin protocol:** heartbeat accepts `device_kind` (`companion` | `thin` | `browser`); `GET /api/client/capabilities` advertises allows/denies. Install/update command queue delivers only to `companion` + download/lifecycle scopes.
- **Request limits:** companion heartbeat JSON is capped at 16 KiB; command enqueue and acknowledgement JSON is capped at 64 KiB. Larger writes return HTTP 413 before presence or command state changes.
- **UI:** member SPA **Account → API tokens** (`/tokens`) — create with companion/thin presets, copy one-time secret, revoke. API / `@oneirodex/api-client` / OpenAPI still work. See [desktop-companion.md](../user/desktop-companion.md) · [thin-client.md](../user/thin-client.md).

## Newsletter

`/admin/newsletter` uses the shared React page, and numeric `/admin/newsletter/<id>` links open message history details directly. Sending requires both `enableNewsletterFeature` in Server Settings and an enabled SMTP server with a sender. History remains readable while either prerequisite is off. Recipients are existing member email addresses; send requests are confirmed, validate recipients and content, persist a pending record before delivery, and record a truthful sent or failed result. Message content is displayed as escaped plain text. Delivery errors in historical detail are summarized without exposing raw transport text. The validated legacy POST contract is kept for compatibility.

## React admin page behavior

These behaviors are available through the React admin pages. FastAPI serves the routes and sessions; Jinja templates have been retired.

### SMTP

The React admin page provides the SMTP form at the existing URL. Its direct page GET is served by the React shell; the legacy POST at the same URL remains a settings compatibility handler. Saved passwords are never returned to the browser; leave Password blank to keep the stored credential. Port 465 uses implicit TLS; other TLS-enabled ports use STARTTLS. Save settings before using **Test Settings**. That action checks the saved server connection and authentication without sending email; success does not establish delivery. A failed load disables saving and offers Retry; a failed save preserves the draft. The served ASGI route owns session, validation and compatibility behavior.

### Scan / match policy recovery

The React admin page serves the existing Scan / match policy page. Numeric controls require a value within their displayed bounds. Loading and saving prevent concurrent edits; a failed save retains the draft. If policy loading fails or fields are unavailable, Retry loading settings requests fresh state. Saving policy does not start a library scan.

### Settings hub and plugin registry

The React admin page now serves Settings and Plugins at their existing URLs. Settings sections support arrow keys, Home and End while retaining the existing destination links. The registry table supports sorting and a named keyboard scroll region; a failed registry load offers Retry without retaining the loading indicator. Event-hook plugins can be installed from this page once you allow it, see below.

#### Event hooks

Plugins › Event hooks runs your own scripts when something happens. Set `ENABLE_PLUGIN_HOOKS=true` and put one folder per hook under `PLUGIN_HOOKS_DIR` (default `config/hooks`, mount it as a volume in Docker). Each folder holds a `plugin.json`:

```json
{"name": "Scan ping", "events": ["scan", "notify"], "command": ["python3", "ping.py"], "timeout_s": 20}
```

Events are `scan`, `download`, `activity` (play sessions starting and ending), `notify` (every admin or household notification) and `test`, or `*` for all. The command is a list with no shell; a program beside `plugin.json` is found there. It runs in the hook's folder with the event JSON on stdin, `ONEIRODEX_EVENT` set, and only `PATH`, `HOME`, `LANG` and `TZ` from the server's environment, so database URLs, API keys and other secrets never reach it. Runs happen one at a time with a timeout (default 30 s, at most 300 s); per-user events are skipped. The panel lists each hook, why a broken one was not loaded, a Test button and the last 50 runs with their output.

A hook can call a web address instead of a program. Replace `command` with a `webhook`:

```json
{"name": "Automation", "events": ["download"], "webhook": {"url": "https://automation.example/hook", "secret": "at-least-16-characters"}}
```

The event is sent as a JSON `POST` with `X-Oneirodex-Event` and `X-Oneirodex-Timestamp` headers. With a `secret`, `X-Oneirodex-Signature` holds `sha256=` followed by the HMAC-SHA256 of the timestamp, a full stop and the exact body. To check a delivery, compute the same value, compare the two, and refuse a timestamp more than five minutes old. Any answer below 300 counts as delivered; there is no retry, redirects are not followed, and the wait is at most 8 seconds. Addresses on your own network work unless `ALLOW_PRIVATE_LAN_URLS` is `false`. The panel shows only the host name, never the full address or the secret.

#### Installing plugins from the page

Set `ENABLE_PLUGIN_INSTALL=true` besides `ENABLE_PLUGIN_HOOKS=true` and the panel offers **Install a plugin**, from a zip file or an https link. A plugin is code that runs on your server with the server's own rights, so install only from people you trust. The checks below stop a broken package from doing harm while it is unpacked; they do not judge what its code does.

1. **Look inside** shows the name, the events it wakes on, the command or web address, every file and the SHA-256 of the package. Nothing is installed yet.
2. **Install** puts exactly that package in the hooks folder. If the link serves something else by then, it is refused.
3. The plugin stays off until you press **Turn on**. An update is off again as well, because its code changed.

The zip holds `plugin.json` and its files, at the top or in one folder. `"id"` in `plugin.json` names its folder. At most 20 MB, 64 MB unpacked and 500 files; links, absolute paths and passwords are refused. A folder called `data` inside the plugin is kept when it is updated. **Remove** deletes a plugin installed here. One you put in the folder by hand can be switched on and off, and is never replaced or deleted. API tokens cannot install, switch or remove plugins, and each change is written to the system log.

### Detail layout and emulator preferences

The React admin page serves both pages at their existing URLs. Detail layout rows wrap on narrow screens and visibility controls are named for their section. Layout Save and Reset defaults prevent concurrent edits; failed saves keep the draft. Preferred emulator cores use shared controls and preserve the selected values when saving fails. Browser player, Achievements and Firmware panels remain available through the existing keyboard-accessible tabs.

The React admin page also serves Store connections at `/admin/ownership`. Its loading state uses the shared page shell and its table has a named scroll region. Repair controls remain busy until their follow-up diagnostics reload finishes.

### Additional static admin pages

The React admin page now serves Dashboard (including `/admin`), Ops, Art Studio, Art & images and Danger zone at their existing URLs. Art Studio sections support arrow keys, Home and End with tab/panel associations. Artwork pages share the common Page layout. Image target query parameters and Art Studio section fragments remain supported. Existing preview/confirmation gates on Danger zone remain required.

### Attract mode

General settings, Autoplay, and Trailer filters fold independently. Save stays
visible, and an invalid field's group opens so you can correct it.

Attract mode shows playback settings alongside trailer filters on wider screens and stacks them on narrow screens. Genres and themes sit side by side, as do the release-year fields. The current status and **Save settings** sit below both groups.

All controls are available while Attract mode is disabled. Save validates numeric bounds and year ordering. If loading fails, use **Retry loading settings**. A failed save keeps the draft. Members can still set their own trailer filters and autoplay preferences.

### IGDB metadata

The React admin page preserves the IGDB settings URL. Its direct page GET is served by the React shell before same-path legacy POST handlers are considered. Saved secrets are never returned; a blank secret field keeps the stored value. Show entered secret reveals only a new draft and resets after a successful save. Test connection requires saved credentials and no unsaved changes, then contacts IGDB explicitly. Failed loading offers Retry and blocks saving; failed saving keeps the draft. Provider setup instructions link to the official developer console.

### Household chat emoji

The upload and installed-emoji cards fold independently. Collapsing the upload
card keeps the current draft and selected image ready to submit.

The React admin page preserves the custom emoji URL and upload constraints. Each emoji image file is limited to 256 KiB and 4 megapixels. Installed emoji appear in a sortable, filterable table with image previews. Deletion requires confirmation; cancelling preserves the emoji. Failed loading offers Retry and prevents upload. Invalid uploads retain entered values.

### Features

Process settings and Malware scanner can be folded independently.

The React admin page preserves seven household preferences and reports process flags as read-only. Authentication, automatic AI apply, hardlink apply and other opt-in process settings cannot be enabled by this form. Challenge solver settings save separately; saving no longer automatically probes the connection. Test solver explicitly checks the saved enabled connection and is blocked while the draft differs from it. Failed saves keep the draft and failed loading offers Retry. Scanner status retains readiness diagnostics, with generic connection errors and no local socket path in browser state.

### Shared page identity

Admin React pages retain a compact visible heading. Settings and Integration section strips bring the active destination into view on entry or resize without moving keyboard focus or scrolling the page vertically. Features and Chat Emoji use their Integration navigation context.

## Server Settings

`/admin/new_server_settings` uses a shared React form with all 28 server, scanning, local metadata and interface controls. Save submits only edited fields through `GET`/`PUT /api/admin/server-settings`, preserving unrelated settings. The API returns only this form's public values and scrubs historical URL credentials.

Updates and extras folders may use relative nested paths; absolute paths and parent traversal are rejected. The metadata filename remains a single `.json` filename. Configured scan/image limits remain subject to runtime worker caps. Saving preferences does not start scans, contact metadata providers, write metadata files or delete game files. Failed saves preserve the draft; failed loads offer Retry. The form POST compatibility handler is kept.

### Onei scene direction

Give Onei a recurring place and a job. In the first chapter, Onei maintains a lantern route through the night city. A missing lamp changes the route, and a restored lamp remains lit in later scenes. Build a small set of legible locations first. Keep the character silhouettes, props, and city geography consistent across scenes.

The target is about 3,000 authored scene records. A planning budget of 12 neighborhoods, 10 story chapters, and 25 beats per neighborhood and chapter reaches that scale. Each beat needs a visible action or a change in the world. Lighting and weather variations are separate from that count. Use the same illustrated environments for matching cover backdrops where they fit.

References include the [original Johnny Castaway feature](https://www.sierragamers.com/wp-content/uploads/2019/12/015_InterAction_Volume_5_Number_3_Fall_1992.pdf#page=17) for recurring routines and rare milestones, [Neko Atsume](https://www.nekoatsume.com/en/support.html) for visits paced by a clock, and the [Electric Sheep artist statement](https://history.siggraph.org/wp-content/uploads/2022/05/2004-Art-and-Animation-Catalog-reduced.pdf#page=97) for variation across a long-running display.
