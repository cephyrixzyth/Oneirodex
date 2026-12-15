/**
 * Native ports in the companion (RECOMP-01 phase 2).
 *
 * A recompiled port (for example an N64Recomp build) is a separate program
 * that plays a ROM game natively. The server operator places the port's
 * release archive in a `Ports/<slug>/` folder beside the ROM library; the
 * server lists it on the game as a package and serves it through the normal
 * download path (`kind=port`, `version_uuid=<slug>:<os>`).
 *
 * The companion downloads that archive, unpacks it beside the game in its own
 * install folder (`installs/<game>-port-<slug>`), and launches it under the
 * game's id so playtime still counts for the game. The ROM hand-off is a
 * picker: the port asks for the ROM the first time it starts, and the
 * companion shows where the game's ROM is on this device.
 */
import { invoke } from '@tauri-apps/api/core'

import type { OneirodexClient } from './api.js'
import type { AuthStore } from './auth.js'
import { isTauriRuntime } from './config-store.js'
import { downloadGameArchive, type DownloadProgressCallback } from './download.js'
import { extractInstallArchive } from './install.js'
import type { GameInstallRecord } from './install-store.js'
import { assertValidGameUuid } from './paths.js'

export type PortOs = 'windows' | 'linux' | 'macos'

export interface PortPackage {
  os: PortOs
  filename: string
  size: number
}

export interface PortOffer {
  slug: string
  name: string
  projectUrl: string
  requires: string | null
  romStatus: 'verified' | 'mismatch' | 'unverified'
  packages: PortPackage[]
}

export interface PortInstall {
  slug: string
  name: string
  os: PortOs
  archivePath: string
  extractPath: string
  exePath: string | null
}

export const PORT_INSTALLS_STORAGE_KEY = 'od-port-installs'
const PORT_OSES: readonly PortOs[] = ['windows', 'linux', 'macos']
const SLUG_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/

/** The system this companion runs on, from the webview's user agent. */
export function currentPortOs(userAgent = globalThis.navigator?.userAgent ?? ''): PortOs | null {
  if (/Windows/i.test(userAgent)) return 'windows'
  if (/Mac OS X|Macintosh/i.test(userAgent)) return 'macos'
  if (/Linux|X11/i.test(userAgent)) return 'linux'
  return null
}

/** Install-folder suffix for a port: a plain path segment, never the raw slug. */
export function portGeneration(slug: string): string {
  return `port-${slug.replace(/[^A-Za-z0-9_-]+/g, '-')}`.slice(0, 80)
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null
}

/** Read `native_ports` from a game details payload; malformed rows are skipped. */
export function parsePortOffers(details: unknown): PortOffer[] {
  const raw = (details as { native_ports?: unknown } | null)?.native_ports
  if (!Array.isArray(raw)) return []
  const offers: PortOffer[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const slug = asString(row.slug)
    const projectUrl = asString(row.project_url)
    if (!slug || !SLUG_PATTERN.test(slug) || !projectUrl?.startsWith('https://')) continue
    const packages: PortPackage[] = []
    for (const pkg of Array.isArray(row.packages) ? row.packages : []) {
      const entry = pkg as Record<string, unknown> | null
      const os = entry?.os
      const filename = asString(entry?.filename)
      if (!filename || !PORT_OSES.includes(os as PortOs)) continue
      packages.push({
        os: os as PortOs,
        filename,
        size: typeof entry?.size === 'number' && entry.size >= 0 ? entry.size : 0,
      })
    }
    const status = row.rom_status
    offers.push({
      slug,
      name: asString(row.name) ?? slug,
      projectUrl,
      requires: asString(row.requires),
      romStatus: status === 'verified' || status === 'mismatch' ? status : 'unverified',
      packages,
    })
  }
  return offers
}

/** The first port with a build for this system, with that build. */
export function installablePort(
  offers: PortOffer[],
  os: PortOs | null,
): { offer: PortOffer; pkg: PortPackage } | null {
  if (!os) return null
  for (const offer of offers) {
    const pkg = offer.packages.find((item) => item.os === os)
    if (pkg) return { offer, pkg }
  }
  return null
}

/** Games in `uuids` that have a port on the server (one browse call). */
export async function fetchPortGameUuids(
  api: OneirodexClient,
  uuids: Iterable<string>,
): Promise<Set<string>> {
  const wanted = new Set(uuids)
  if (wanted.size === 0) return new Set()
  const response = await api.request<{ games?: Array<{ uuid?: unknown }> }>(
    '/browse_games?play_mode=port&per_page=100',
  )
  const found = new Set<string>()
  for (const game of response?.games ?? []) {
    if (typeof game?.uuid === 'string' && wanted.has(game.uuid)) found.add(game.uuid)
  }
  return found
}

export async function fetchPortOffers(
  api: OneirodexClient,
  gameUuid: string,
): Promise<PortOffer[]> {
  return parsePortOffers(await api.game.details(gameUuid))
}

export function loadPortInstalls(
  storage: Pick<Storage, 'getItem'> = localStorage,
): Record<string, PortInstall> {
  try {
    const parsed = JSON.parse(storage.getItem(PORT_INSTALLS_STORAGE_KEY) || '{}') as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, PortInstall> = {}
    for (const [uuid, value] of Object.entries(parsed as Record<string, unknown>)) {
      const row = value as Partial<PortInstall> | null
      if (
        row &&
        typeof row.slug === 'string' &&
        typeof row.extractPath === 'string' &&
        row.extractPath &&
        PORT_OSES.includes(row.os as PortOs)
      ) {
        out[uuid] = {
          slug: row.slug,
          name: typeof row.name === 'string' && row.name ? row.name : row.slug,
          os: row.os as PortOs,
          archivePath: typeof row.archivePath === 'string' ? row.archivePath : '',
          extractPath: row.extractPath,
          exePath: typeof row.exePath === 'string' && row.exePath ? row.exePath : null,
        }
      }
    }
    return out
  } catch {
    return {}
  }
}

function savePortInstalls(
  installs: Record<string, PortInstall>,
  storage: Pick<Storage, 'setItem'> = localStorage,
): void {
  storage.setItem(PORT_INSTALLS_STORAGE_KEY, JSON.stringify(installs))
}

/** Download the port's build for this system and unpack it beside the game. */
export async function installPort(
  api: OneirodexClient,
  auth: AuthStore,
  gameUuid: string,
  offer: PortOffer,
  os: PortOs,
  options: { onProgress?: DownloadProgressCallback; storage?: Storage } = {},
): Promise<PortInstall> {
  assertValidGameUuid(gameUuid)
  if (!offer.packages.some((pkg) => pkg.os === os)) {
    throw new Error(`The server has no ${offer.name} build for this system.`)
  }
  const generation = portGeneration(offer.slug)
  const downloaded = await downloadGameArchive(api, auth, gameUuid, {
    kind: 'port',
    versionUuid: `${offer.slug}:${os}`,
    generation,
    onProgress: options.onProgress,
  })
  const extracted = await extractInstallArchive(gameUuid, downloaded, { persist: false })
  const install: PortInstall = {
    slug: offer.slug,
    name: offer.name,
    os,
    archivePath: downloaded.archivePath,
    extractPath: extracted.extractPath,
    exePath: extracted.exePath ?? null,
  }
  const storage = options.storage ?? localStorage
  const installs = loadPortInstalls(storage)
  installs[gameUuid] = install
  savePortInstalls(installs, storage)
  if (isTauriRuntime() && install.archivePath) {
    // The unpacked folder is what runs; the archive is only a transfer copy.
    await invoke('remove_path', { path: install.archivePath }).catch(() => undefined)
  }
  return install
}

/** The record `kickoffLaunch` runs for a port instead of the game's own. */
export function portLaunchRecord(install: PortInstall): GameInstallRecord {
  return { archivePath: '', extractPath: install.extractPath, exePath: install.exePath }
}

/** Delete the port's folder. The game and its ROM are not touched. */
export async function removePort(gameUuid: string, storage: Storage = localStorage): Promise<void> {
  assertValidGameUuid(gameUuid)
  const installs = loadPortInstalls(storage)
  const install = installs[gameUuid]
  if (!install) return
  if (isTauriRuntime()) await invoke('remove_path', { path: install.extractPath })
  delete installs[gameUuid]
  savePortInstalls(installs, storage)
}

/** Text for the ROM hand-off: where the port should be pointed on first start. */
export function romHandoffHint(gameInstallPath: string | null | undefined): string {
  return gameInstallPath
    ? `When the port asks for the game's ROM, pick it from ${gameInstallPath}.`
    : 'The port asks for the ROM the first time it starts. Install the game too, so the ROM is on this device.'
}
