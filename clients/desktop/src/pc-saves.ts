/**
 * Cross-device PC save sync (INSP-1).
 *
 * The community save manifest names a game's save folders as templates that
 * are true on every PC (`<winDocuments>/My Games/Title`). The native side packs
 * the folders that exist here into one deterministic zip, keyed by template,
 * and the server keeps revisions of it. A sync compares three things: this
 * PC's saves now, what this PC last synced, and the server's newest revision.
 * When both this PC and another device changed the saves, nothing is merged:
 * the member picks which side to keep.
 */
import { invoke } from '@tauri-apps/api/core'
import { formatBearerAuthorization } from '@oneirodex/api-client'

import { expandSavePath, type PlaceholderResolvers } from './save-paths.js'

export interface SaveFolderInput {
  template: string
  path: string
}

export interface SaveRevision {
  revision: number
  parent_revision: number | null
  device_name: string
  content_sha256: string
  size_bytes: number
  created_at: string | null
}

export interface SyncedState {
  revision: number
  sha: string
}

export type SyncDecision = 'nothing' | 'up_to_date' | 'upload' | 'download' | 'conflict'

const STORE_KEY = 'od-pc-save-sync'
const NO_SAVES = 'no_saves'
const MAX_FOLDERS = 32

/** Folder part of a manifest entry: wildcards end the path at their parent. */
export function saveTemplates(savePaths: unknown): string[] {
  if (!Array.isArray(savePaths)) return []
  const found: string[] = []
  for (const entry of savePaths) {
    const raw =
      typeof entry === 'string'
        ? entry
        : entry &&
            typeof entry === 'object' &&
            typeof (entry as { path?: unknown }).path === 'string'
          ? (entry as { path: string }).path
          : ''
    const parts: string[] = []
    let ok = Boolean(raw)
    for (const part of raw.split(/[/\\]+/)) {
      if (part === '..') {
        ok = false
        break
      }
      if (/[*?[\]]/.test(part)) break
      if (part || parts.length === 0) parts.push(part)
    }
    // A template must start with a placeholder; a bare `<base>` is the whole
    // game folder and too broad to sync.
    if (!ok || parts.length < 2 || !/^<[A-Za-z]+>$/.test(parts[0] ?? '')) continue
    found.push(parts.join('/'))
  }
  const unique = Array.from(new Set(found)).sort((a, b) => a.length - b.length)
  return unique
    .filter(
      (path, index) => !unique.slice(0, index).some((parent) => path.startsWith(`${parent}/`)),
    )
    .slice(0, MAX_FOLDERS)
}

/** Expand templates for this PC; ones this PC cannot fill are skipped. */
export async function expandSaveFolders(
  templates: string[],
  resolvers: PlaceholderResolvers,
): Promise<SaveFolderInput[]> {
  const folders: SaveFolderInput[] = []
  for (const template of templates) {
    const expanded = await expandSavePath(template, resolvers)
    if (expanded.ok) folders.push({ template, path: expanded.path })
  }
  return folders
}

/**
 * What a sync should do. `localSha` is null when no save files exist here,
 * `last` is what this PC last synced, `head` is the server's newest revision.
 */
export function decideSync(
  localSha: string | null,
  last: SyncedState | null,
  head: SaveRevision | null,
): SyncDecision {
  if (localSha === null) return head ? 'download' : 'nothing'
  if (!head) return 'upload'
  if (localSha === head.content_sha256) return 'up_to_date'
  if (last && last.revision === head.revision) return 'upload'
  if (last && localSha === last.sha && head.revision > last.revision) return 'download'
  return 'conflict'
}

function readStore(): Record<string, SyncedState> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORE_KEY) || '{}')
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, SyncedState>) : {}
  } catch {
    return {}
  }
}

export function lastSynced(gameUuid: string): SyncedState | null {
  const state = readStore()[gameUuid]
  return state && typeof state.revision === 'number' && typeof state.sha === 'string' ? state : null
}

export function recordSynced(gameUuid: string, state: SyncedState): void {
  const store = readStore()
  store[gameUuid] = state
  localStorage.setItem(STORE_KEY, JSON.stringify(store))
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Zip of this PC's saves, or null when none of the folders hold files. */
export async function packSaves(folders: SaveFolderInput[]): Promise<Uint8Array | null> {
  try {
    const bytes = await invoke<ArrayBuffer>('pc_save_pack', { folders })
    return new Uint8Array(bytes)
  } catch (error) {
    if (String(error).includes(NO_SAVES)) return null
    throw error
  }
}

export interface RestoreReport {
  files: number
  backups: string[]
}

export function restoreSaves(
  archive: Uint8Array,
  folders: SaveFolderInput[],
  backupDir: string,
): Promise<RestoreReport> {
  return invoke<RestoreReport>('pc_save_restore', archive, {
    headers: { 'x-oneirodex-restore': JSON.stringify({ folders, backup_dir: backupDir }) },
  })
}

export interface SaveServer {
  baseUrl: string
  token: string
  fetchImpl?: typeof fetch
}

function savesUrl(server: SaveServer, gameUuid: string, suffix = ''): string {
  return `${server.baseUrl.replace(/\/$/, '')}/api/games/${encodeURIComponent(gameUuid)}/pc_saves${suffix}`
}

async function failure(response: Response): Promise<Error> {
  try {
    const body = (await response.json()) as { error?: unknown; message?: unknown }
    const message =
      typeof body.error === 'string'
        ? body.error
        : typeof body.message === 'string'
          ? body.message
          : ''
    return new Error(message || `Save sync failed (${response.status})`)
  } catch {
    return new Error(`Save sync failed (${response.status})`)
  }
}

export async function fetchSaveHead(
  server: SaveServer,
  gameUuid: string,
): Promise<SaveRevision | null> {
  const response = await (server.fetchImpl ?? fetch)(savesUrl(server, gameUuid), {
    redirect: 'error',
    headers: { Authorization: formatBearerAuthorization(server.token) },
  })
  if (!response.ok) throw await failure(response)
  const body = (await response.json()) as { head?: SaveRevision | null }
  return body.head ?? null
}

export type UploadResult =
  { ok: true; snapshot: SaveRevision } | { ok: false; conflict: SaveRevision }

export async function uploadSaves(
  server: SaveServer,
  gameUuid: string,
  archive: Uint8Array,
  options: { parent: number | null; deviceName: string; force?: boolean },
): Promise<UploadResult> {
  const headers: Record<string, string> = {
    Authorization: formatBearerAuthorization(server.token),
    'Content-Type': 'application/zip',
    'X-Device-Name': options.deviceName.slice(0, 100),
  }
  if (options.parent !== null) headers['X-Parent-Revision'] = String(options.parent)
  if (options.force) headers['X-Force'] = '1'
  const response = await (server.fetchImpl ?? fetch)(savesUrl(server, gameUuid), {
    method: 'POST',
    redirect: 'error',
    headers,
    body: new Uint8Array(archive),
  })
  if (response.status === 409) {
    const body = (await response.json()) as { detail?: { head?: SaveRevision } }
    if (body.detail?.head) return { ok: false, conflict: body.detail.head }
  }
  if (!response.ok) throw await failure(response)
  const body = (await response.json()) as { snapshot: SaveRevision }
  return { ok: true, snapshot: body.snapshot }
}

export async function downloadSaves(
  server: SaveServer,
  gameUuid: string,
  revision: number,
): Promise<Uint8Array> {
  const response = await (server.fetchImpl ?? fetch)(
    savesUrl(server, gameUuid, `/${revision}/archive`),
    { redirect: 'error', headers: { Authorization: formatBearerAuthorization(server.token) } },
  )
  if (!response.ok) throw await failure(response)
  return new Uint8Array(await response.arrayBuffer())
}

export type SyncOutcome =
  | { kind: 'nothing' }
  | { kind: 'up_to_date'; revision: number }
  | { kind: 'uploaded'; revision: number }
  | { kind: 'downloaded'; revision: number; from: string; files: number; backups: number }
  | { kind: 'conflict'; head: SaveRevision }

export interface SyncContext {
  server: SaveServer
  gameUuid: string
  folders: SaveFolderInput[]
  backupDir: string
  deviceName: string
  /** Member's answer to an earlier conflict. */
  resolve?: 'keep_local' | 'use_server'
}

/** One sync of a game's saves; a conflict is returned, never guessed. */
export async function syncGameSaves(ctx: SyncContext): Promise<SyncOutcome> {
  const archive = await packSaves(ctx.folders)
  const localSha = archive ? await sha256Hex(archive) : null
  const head = await fetchSaveHead(ctx.server, ctx.gameUuid)
  const last = lastSynced(ctx.gameUuid)
  let decision = decideSync(localSha, last, head)
  if (decision === 'conflict' && ctx.resolve) {
    decision = ctx.resolve === 'keep_local' ? 'upload' : 'download'
  }
  if (decision === 'nothing') return { kind: 'nothing' }
  if (decision === 'up_to_date' && head && localSha) {
    recordSynced(ctx.gameUuid, { revision: head.revision, sha: localSha })
    return { kind: 'up_to_date', revision: head.revision }
  }
  if (decision === 'conflict' && head) return { kind: 'conflict', head }
  if (decision === 'upload' && archive && localSha) {
    const result = await uploadSaves(ctx.server, ctx.gameUuid, archive, {
      parent: head ? head.revision : null,
      deviceName: ctx.deviceName,
      force: ctx.resolve === 'keep_local',
    })
    if (!result.ok) return { kind: 'conflict', head: result.conflict }
    recordSynced(ctx.gameUuid, { revision: result.snapshot.revision, sha: localSha })
    return { kind: 'uploaded', revision: result.snapshot.revision }
  }
  if (decision === 'download' && head) {
    const bytes = await downloadSaves(ctx.server, ctx.gameUuid, head.revision)
    const report = await restoreSaves(bytes, ctx.folders, ctx.backupDir)
    const after = await packSaves(ctx.folders)
    recordSynced(ctx.gameUuid, {
      revision: head.revision,
      sha: after ? await sha256Hex(after) : head.content_sha256,
    })
    return {
      kind: 'downloaded',
      revision: head.revision,
      from: head.device_name,
      files: report.files,
      backups: report.backups.length,
    }
  }
  return { kind: 'nothing' }
}

export function describeSyncOutcome(outcome: SyncOutcome): string {
  switch (outcome.kind) {
    case 'nothing':
      return 'No saves found on this computer or the server yet.'
    case 'up_to_date':
      return 'Saves are already in sync.'
    case 'uploaded':
      return `Saves uploaded (revision ${outcome.revision}).`
    case 'downloaded':
      return `Restored ${outcome.files} save file${outcome.files === 1 ? '' : 's'} from ${outcome.from}${outcome.backups ? '. Your previous saves were backed up first.' : '.'}`
    case 'conflict':
      return `${outcome.head.device_name} saved this game since this computer last synced. Choose which saves to keep.`
  }
}
