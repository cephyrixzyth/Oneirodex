/** Types shared by GameDetailsPage and the sections extracted from it (H-D.2). */

/** A nested payload object the page only ever reads field-by-field. */
export type DetailsRecord = Record<string, unknown>

export interface TranslationPatch {
  uuid: string
  label: string
  patch_format?: string | null
  target_language?: string | null
  source_url?: string | null
}

/**
 * The `/api/games/<uuid>/details` payload as the page actually reads it.
 *
 * Built from every `game.<field>` the page and its sections touch, typed to
 * the shape the server writes (`build_game_details_payload`). Fields the
 * server may omit are optional; the index signature keeps the payload's long
 * tail reachable without widening every access to `any`.
 */
export type AnticheatStatus = 'supported' | 'running' | 'planned' | 'broken' | 'denied' | 'unknown'

export interface AnticheatReport {
  status: AnticheatStatus | string
  anticheats?: string[] | null
  reports?: number | null
  source_url?: string | null
  updated?: string | null
}

export interface DetailsGame {
  uuid: string
  name: string
  full_disk_path?: string | null
  summary?: string | null
  storyline?: string | null
  developer?: string | null
  publisher?: string | null
  category?: string | null
  status_label?: string | null
  /** 'auto' when Oneirodex set the status from play activity. */
  status_source?: string | null
  /** Playtime and achievements a store reports for this game (Steam today). */
  store_activity?: StoreActivity[] | null
  /** The member's own rating, 1-10 (half stars out of five). */
  my_rating?: number | null
  lifecycle_state?: string | null
  first_release_date?: string | null
  rating?: number | null
  rating_count?: number | null
  hltb_main_story?: number | null
  playtime?: { total_seconds?: number | null; session_count?: number | null } | null
  times_downloaded?: number | null
  size?: number | string | null
  cover_url?: string | null
  backdrop_url?: string | null
  url?: string | null
  url_igdb?: string | null
  steam_url?: string | null
  steam_app_id?: number | string | null
  /** Strictest minimum age across rating boards (INSP-17), and the board labels. */
  age_rating_years?: number | null
  age_ratings?: string[] | null
  /** What it contains; `warn` when this member asked to hear about it. */
  content_topics?: { id: string; label: string; warn: boolean }[] | null
  access_features?: string[] | null
  play_url?: string | null
  play_blocker?: string | null
  cheat_surface?: string | null
  companion_hint?: string | null
  library_platform?: string | null
  local_version?: string | null
  remote_version_summary?: string | null
  freshness_status?: string | null
  freshness_confidence?: number | null
  rom_region?: string | null
  rom_languages?: string[] | string | null
  preferred_game_locale?: string | null
  emulator_core?: string | null
  emulator_cores?: string[] | null
  screenshots?: string[] | null
  genres?: DetailsRecord[] | null
  themes?: DetailsRecord[] | null
  game_modes?: DetailsRecord[] | null
  player_perspectives?: DetailsRecord[] | null
  platforms?: DetailsRecord[] | null
  urls?: DetailsRecord[] | null
  translation_patches?: TranslationPatch[] | null
  vr_compat?: 'native_vr' | 'injector_profile' | 'flat' | null
  /** INSP-40 — headset records behind the VR line; deep links only. */
  vr_profiles?: {
    kind: 'native' | 'injector' | 'flat'
    runtime: 'openxr' | 'openvr' | null
    profile_url: string | null
    notes: string
    source: 'librarian' | 'community'
  }[]
  /** RECOMP-01 — recompiled native ports for this ROM; project links only. */
  native_ports?: NativePort[] | null
  /** HEROIC-LAUNCH-01: this member's companions that report the game installed. */
  installed_on?: InstalledDevice[] | null
  /** INSP-30 — open-in-launcher links from the game's Steam id and this member's own store records. */
  launcher_links?: LauncherLink[] | null
  /** INSP-1 — where the saves live; templated paths the companion expands. null = manifest silent. */
  save_paths?: SavePath[] | null
  /** INSP-35 — community anti-cheat reports; null when the list is silent. */
  anticheat?: AnticheatReport | null
  store_specs?: DetailsRecord | null
  is_admin?: boolean
  library_uuid?: string | null
  is_favorite?: boolean
  can_edit?: boolean
  can_cleanup_versions?: boolean
  can_play_in_browser?: boolean
  client_connected?: boolean
  has_english?: boolean
  needs_translation?: boolean
  show_translations_block?: boolean
  patch_catalog_enabled?: boolean
  rom_patch_apply_enabled?: boolean
  rom_ai_translate?: {
    show_panel?: boolean
    note?: string | null
    target_lang?: string | null
    service_url_hint?: string | null
  } | null
  preferred_locale_matches?: boolean
  [key: string]: unknown
}

/** One admin path row from `adminPathRows(game)`. */
export interface SavePath {
  path: string
  os: 'windows' | 'linux' | 'mac' | string | null
  store: string | null
}

export interface PathRow {
  label: string
  path: string
}

/** What the Open-path dialog needs; a `PathRow` satisfies it. */
export interface PathModalRequest {
  label?: string
  path: string
}

/** One hit from the translation-patch catalogue search. */
export interface CatalogHit {
  id: string | number
  title?: string | null
  provider?: string | null
  patch_format?: string | null
  target_language?: string | null
  notes?: string | null
  source_url?: string | null
  [key: string]: unknown
}

/** `extrasPanelModel(game, versions)` — the Extras & DLC rows plus where they came from. */
export interface ExtrasModel {
  rows: DetailsRecord[]
  source: string
  loading?: boolean
}

/** One row of `/api/games/<uuid>/versions`. */
export interface VersionRow {
  kind: string
  uuid?: string | null
  label?: string | null
  [key: string]: unknown
}

/** The download / cleanup state and handlers `useVersionActions` owns. */
export interface VersionActions {
  busyVersionKey: string | null
  setBusyVersionKey: (key: string | null) => void
  versionActionStatus: string | null
  setVersionActionStatus: (status: string | null) => void
  cleanupBusy: boolean
  handleVersionDownload: (args: {
    kind?: string
    versionUuid?: string | null
    label?: string
  }) => Promise<void>
  handleCleanupOrphans: () => Promise<void>
}

export interface NativePort {
  slug: string
  name: string
  project_url: string
  license: string | null
  requires: string | null
  os: string[]
  /** verified: this dump is the one the port accepts; mismatch: it is not; unverified: unknown. */
  rom_status: 'verified' | 'mismatch' | 'unverified'
  /** Builds the server keeps in a Ports/<slug>/ folder; the companion installs these. */
  packages?: Array<{ os: 'windows' | 'linux' | 'macos'; filename: string; size: number }>
}

export type InstalledDevice = { device_id: string; device_name?: string | null }

export interface LauncherLink {
  store: string
  label: string
  url: string
  kind: 'launch' | 'open'
}

export interface StoreActivity {
  store: string
  playtime_minutes?: number | null
  playtime_recent_minutes?: number | null
  last_played_at?: string | null
  achievements_unlocked?: number | null
  achievements_total?: number | null
}
