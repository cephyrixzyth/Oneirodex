/**
 * Add installed games to Steam as non-Steam shortcuts (INSP-9).
 *
 * The native side writes each Steam account's `shortcuts.vdf`; every shortcut
 * runs this companion with the game's `oneirodex://launch/<game>` link, so a
 * game started from Steam (or Steam Deck Game Mode) still goes through the
 * companion's own install records and launch confirmation. Cover and backdrop
 * art are copied into Steam's grid folder when the server has them.
 */
import { invoke } from '@tauri-apps/api/core'

export interface SteamGameInput {
  uuid: string
  name: string
}

export interface SteamUser {
  id: string
  shortcuts: number
}

export interface SteamSyncReport {
  user: string
  added: number
  updated: number
  removed: number
  kept_other: number
  app_ids: Record<string, number>
}

export interface GameArtwork {
  portrait?: Uint8Array | null
  hero?: Uint8Array | null
}

export interface SteamSyncResult {
  reports: SteamSyncReport[]
  artworkSaved: number
  artworkFailed: number
}

const MAX_ART_BYTES = 12 * 1024 * 1024

export function listSteamUsers(): Promise<SteamUser[]> {
  return invoke<SteamUser[]>('steam_users')
}

/**
 * Write `games` to every Steam account on this computer, then copy artwork.
 * With `prune`, Oneirodex shortcuts for games no longer installed are removed;
 * shortcuts other launchers made are never touched.
 */
export async function syncSteamShortcuts(
  games: SteamGameInput[],
  options: {
    prune: boolean
    loadArtwork?: (gameUuid: string) => Promise<GameArtwork | null>
  },
): Promise<SteamSyncResult> {
  const reports = await invoke<SteamSyncReport[]>('steam_sync_shortcuts', {
    games: games.map((game) => ({ game_uuid: game.uuid, name: game.name })),
    prune: options.prune,
    users: null,
  })
  let artworkSaved = 0
  let artworkFailed = 0
  if (options.loadArtwork && reports.length) {
    for (const game of games) {
      let art: GameArtwork | null = null
      try {
        art = await options.loadArtwork(game.uuid)
      } catch {
        art = null
      }
      if (!art) continue
      for (const report of reports) {
        const appId = report.app_ids[game.uuid.toLowerCase()]
        if (!appId) continue
        for (const kind of ['portrait', 'hero'] as const) {
          const bytes = art[kind]
          if (!bytes || !bytes.length) continue
          try {
            await invoke('steam_write_artwork', {
              user: report.user,
              appId,
              kind,
              bytes: Array.from(bytes),
            })
            artworkSaved += 1
          } catch {
            artworkFailed += 1
          }
        }
      }
    }
  }
  return { reports, artworkSaved, artworkFailed }
}

/** One plain sentence for the status line. */
export function steamSyncSummary(result: SteamSyncResult): string {
  if (!result.reports.length) return 'No Steam account was changed.'
  const total = (key: 'added' | 'updated' | 'removed') =>
    result.reports.reduce((sum, report) => sum + report[key], 0)
  const parts = [`${total('added')} added`, `${total('updated')} refreshed`]
  if (total('removed')) parts.push(`${total('removed')} removed`)
  const accounts = result.reports.length
  let text = `Steam shortcuts: ${parts.join(', ')} for ${accounts} Steam account${accounts === 1 ? '' : 's'}.`
  if (result.artworkSaved)
    text += ` ${result.artworkSaved} artwork file${result.artworkSaved === 1 ? '' : 's'} saved.`
  if (result.artworkFailed) text += ` ${result.artworkFailed} could not be saved.`
  return `${text} Restart Steam to see the changes.`
}

/**
 * Image bytes for a server-relative or same-origin art URL, or null. Art on
 * other hosts is skipped: the token is only ever sent to the server itself.
 */
export async function fetchServerImage(
  baseUrl: string,
  token: string | null,
  url: string | null | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<Uint8Array | null> {
  if (!url) return null
  let target: URL
  let base: URL
  try {
    base = new URL(baseUrl)
    target = new URL(url, base)
  } catch {
    return null
  }
  if (target.origin !== base.origin) return null
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  try {
    const response = await fetchImpl(target.toString(), { headers, redirect: 'error' })
    if (!response.ok) return null
    const type = response.headers.get('content-type') || ''
    if (!/^image\/(png|jpe?g)/i.test(type)) return null
    const bytes = new Uint8Array(await response.arrayBuffer())
    return bytes.length && bytes.length <= MAX_ART_BYTES ? bytes : null
  } catch {
    return null
  }
}

/** The "Steam library" panel: one button, a prune switch and a status line. */
export function bindSteamShortcutsPanel(
  root: HTMLElement,
  deps: {
    installedGames: () => SteamGameInput[]
    loadArtwork?: (gameUuid: string) => Promise<GameArtwork | null>
  },
): void {
  const button = root.querySelector<HTMLButtonElement>('#steam-sync-btn')
  const prune = root.querySelector<HTMLInputElement>('#steam-sync-prune')
  const status = root.querySelector<HTMLElement>('#steam-sync-status')
  if (!button || !status) return
  const show = (message: string, tone: 'info' | 'error' | 'success') => {
    status.textContent = message
    status.dataset.tone = tone
  }
  button.addEventListener('click', () => {
    const games = deps.installedGames()
    if (!games.length) {
      show('No installed games to add yet. Install a game here first.', 'info')
      return
    }
    button.disabled = true
    show(`Adding ${games.length} game${games.length === 1 ? '' : 's'} to Steam…`, 'info')
    void syncSteamShortcuts(games, {
      prune: prune ? prune.checked : true,
      loadArtwork: deps.loadArtwork,
    })
      .then((result) => show(steamSyncSummary(result), 'success'))
      .catch((error) => show(error instanceof Error ? error.message : String(error), 'error'))
      .finally(() => {
        button.disabled = false
      })
  })
}
