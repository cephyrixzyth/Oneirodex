/**
 * Publish installed games to Apollo or Sunshine as Moonlight apps (INSP-10).
 *
 * On a PC that streams with Apollo (virtual display per client) or Sunshine,
 * the native side writes each installed game into the host's `apps.json` as
 * an app that runs this companion's `oneirodex://launch/<game>` link. Other
 * apps on the host are never touched.
 */
import { invoke } from '@tauri-apps/api/core'

export interface StreamHost {
  kind: string
  path: string
  apps: number
  oneirodex_apps: number
}

export interface StreamSyncReport {
  path: string
  added: number
  updated: number
  removed: number
  kept_other: number
}

export interface StreamGameInput {
  uuid: string
  name: string
}

export function listStreamHosts(): Promise<StreamHost[]> {
  return invoke<StreamHost[]>('stream_hosts')
}

export function syncStreamApps(
  games: StreamGameInput[],
  prune: boolean,
): Promise<StreamSyncReport[]> {
  return invoke<StreamSyncReport[]>('stream_sync_apps', {
    games: games.map((game) => ({ game_uuid: game.uuid, name: game.name })),
    prune,
  })
}

export function streamSyncSummary(reports: StreamSyncReport[]): string {
  if (!reports.length) return 'No streaming host was changed.'
  const total = (key: 'added' | 'updated' | 'removed') =>
    reports.reduce((sum, report) => sum + report[key], 0)
  const parts = [`${total('added')} added`, `${total('updated')} refreshed`]
  if (total('removed')) parts.push(`${total('removed')} removed`)
  const hosts = reports.length
  return `Moonlight apps: ${parts.join(', ')} on ${hosts} host${hosts === 1 ? '' : 's'}. Restart Apollo or Sunshine to see them.`
}

export function hostSummary(hosts: StreamHost[]): string {
  if (!hosts.length) return 'Apollo or Sunshine was not found on this computer.'
  return hosts
    .map(
      (host) =>
        `${host.kind === 'apollo' ? 'Apollo' : host.kind === 'sunshine' ? 'Sunshine' : 'Host'}: ${host.oneirodex_apps} Oneirodex app${host.oneirodex_apps === 1 ? '' : 's'} of ${host.apps}`,
    )
    .join(' · ')
}

/** The "Stream to Moonlight" panel. */
export function bindStreamAppsPanel(
  root: HTMLElement,
  deps: { installedGames: () => StreamGameInput[] },
): void {
  const button = root.querySelector<HTMLButtonElement>('#stream-sync-btn')
  const prune = root.querySelector<HTMLInputElement>('#stream-sync-prune')
  const status = root.querySelector<HTMLElement>('#stream-sync-status')
  const hostsEl = root.querySelector<HTMLElement>('#stream-hosts')
  if (!button || !status) return
  const show = (message: string, tone: 'info' | 'error' | 'success') => {
    status.textContent = message
    status.dataset.tone = tone
  }
  const refreshHosts = () =>
    listStreamHosts()
      .then((hosts) => {
        if (hostsEl) hostsEl.textContent = hostSummary(hosts)
      })
      .catch(() => {
        if (hostsEl) hostsEl.textContent = ''
      })
  void refreshHosts()
  button.addEventListener('click', () => {
    const games = deps.installedGames()
    if (!games.length) {
      show('No installed games to publish yet. Install a game here first.', 'info')
      return
    }
    button.disabled = true
    show(`Publishing ${games.length} game${games.length === 1 ? '' : 's'}…`, 'info')
    void syncStreamApps(games, prune ? prune.checked : true)
      .then((reports) => {
        show(streamSyncSummary(reports), 'success')
        void refreshHosts()
      })
      .catch((error) => show(error instanceof Error ? error.message : String(error), 'error'))
      .finally(() => {
        button.disabled = false
      })
  })
}
