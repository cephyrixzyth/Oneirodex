import {
  createSavesApi,
  type GameSave,
  type GameSaveGeneration,
  type SaveChoice,
  type SaveChoiceSide,
  type SavePlaythrough,
  type SaveTimelineEntry,
} from '@oneirodex/api-client'

import { getJson, memberResource, send, withMemberError } from './client'

export type {
  GameSave,
  GameSaveGeneration,
  SaveChoice,
  SaveChoiceSide,
  SavePlaythrough,
  SaveTimelineEntry,
}

const saves = memberResource(createSavesApi)

/** Slot vocabulary the play shell writes — mirrors utils/emulator_saves.py. */
export const AUTO_STATE_SLOT = 'auto'
export const CLOUD_STATE_SLOT = 'cloud-state'
export const QUICK_SAVE_PREFIX = 'qs-'

/** A state opens only in the player that made it; these two keep their own. */
const PLAYER_SLOTS: Record<string, string> = {
  'auto-emulatorjs': 'emulatorjs',
  'auto-nostalgist': 'nostalgist',
}
const PLAYER_PAGE = /^\/static\/vendor\/(webretro|emulatorjs|nostalgist)\/(webretro|play)\.html$/

/** Which browser player an address opens. */
export function browserPlayerOf(href?: string | null): string | null {
  if (!href) return null
  try {
    const url = new URL(href, window.location.origin)
    if (url.origin !== window.location.origin) return null
    return PLAYER_PAGE.exec(url.pathname)?.[1] ?? null
  } catch {
    return null
  }
}

/** Whether this state opens in the player behind `playHref`. */
export const opensIn = (slot: string, playHref?: string | null) =>
  (PLAYER_SLOTS[slot] ?? 'webretro') === browserPlayerOf(playHref)

/** What the screen showed when the state was saved. */
export const savePictureUrl = (gameUuid: string, slot: string, version: string | number | null) =>
  `/api/games/${encodeURIComponent(gameUuid)}/saves/${encodeURIComponent(slot)}/picture?v=${encodeURIComponent(version ?? '')}`

export interface ContinueGame {
  uuid: string
  name: string
  play_url: string
  state: { slot_name: string; updated_at: string | null; has_picture: boolean }
}

export const fetchContinueGames = ({ signal }: { signal?: AbortSignal } = {}): Promise<{
  games: ContinueGame[]
}> => getJson('/api/me/continue', { signal, label: 'Games to continue' })

export function slotLabel(slot: string): string {
  if (slot === AUTO_STATE_SLOT || slot in PLAYER_SLOTS) return 'Where you left off'
  if (slot === CLOUD_STATE_SLOT || slot === 'cloud1') return 'Synced state'
  if (slot === 'cloud-sram') return 'Battery save'
  if (slot.startsWith(QUICK_SAVE_PREFIX))
    return slot.slice(QUICK_SAVE_PREFIX.length).replace(/-/g, ' ')
  return slot
}

/** Only the resumable rows, newest first (the API already orders them). */
export async function fetchSavedStates(
  gameUuid: string,
  { signal }: { signal?: AbortSignal } = {},
) {
  const body = await withMemberError(saves.list(gameUuid, signal), 'saved states')
  return {
    enabled: Boolean(body.enabled),
    canWrite: Boolean(body.can_write_own_save),
    canDelete: Boolean(body.can_delete_own_save),
    states: (body.saves || []).filter((row) => row.is_state),
    batterySaves: (body.saves || []).filter((row) => !row.is_state),
  }
}

/** Earlier versions kept for one slot, newest first (25 per page). */
export async function fetchSaveHistory(
  gameUuid: string,
  slotName: string,
  { before, signal }: { before?: number | null; signal?: AbortSignal } = {},
) {
  const body = await withMemberError(
    saves.history(gameUuid, slotName, { before, signal }),
    'save history',
  )
  return { versions: body.generations || [], nextBefore: body.next_before ?? null }
}

/** Make an earlier version current; the replaced one stays in history. */
export async function restoreSaveVersion(
  gameUuid: string,
  slotName: string,
  versionId: number,
  expectedRevision: number,
) {
  return withMemberError(
    saves.restore(gameUuid, slotName, versionId, expectedRevision),
    'restore save',
  )
}

export async function deleteSavedState(gameUuid: string, slotName: string) {
  return withMemberError(saves.remove(gameUuid, slotName), 'delete saved state')
}

/** Copies one of this member's states to a friend's own saves. */
export async function giveSave(gameUuid: string, slotName: string, friendId: number) {
  return withMemberError(saves.give(gameUuid, slotName, friendId), 'give save')
}

/** Every save kept for a game, from every device, and the member's playthroughs. */
export async function fetchSaveOverview(
  gameUuid: string,
  { signal }: { signal?: AbortSignal } = {},
) {
  const [line, runs] = await withMemberError(
    Promise.all([saves.timeline(gameUuid, signal), saves.playthroughs(gameUuid, signal)]),
    'save timeline',
  )
  return {
    entries: line.entries || [],
    choices: line.choices || [],
    playthroughs: runs.playthroughs || [],
  }
}

export async function chooseSave(fileId: number, keep: 'device' | 'library' | 'both') {
  return withMemberError(saves.choose(fileId, keep), 'choose a save')
}

/** Put an earlier version from the timeline back; what it replaces is kept. */
export async function restoreFromTimeline(gameUuid: string, entry: SaveTimelineEntry) {
  if (entry.file_id && entry.version) {
    return withMemberError(saves.restoreFile(entry.file_id, entry.version), 'restore save')
  }
  if (entry.slot_name && entry.version_id && entry.revision !== undefined) {
    return restoreSaveVersion(gameUuid, entry.slot_name, entry.version_id, entry.revision)
  }
  throw new Error('That version cannot be restored.')
}

export async function startPlaythrough(gameUuid: string, name: string) {
  return withMemberError(saves.startPlaythrough(gameUuid, name), 'start a playthrough')
}

export async function updatePlaythrough(
  gameUuid: string,
  id: number,
  changes: { name?: string; pinned?: boolean; active?: true },
) {
  return withMemberError(saves.updatePlaythrough(gameUuid, id, changes), 'change a playthrough')
}

export async function removePlaythrough(gameUuid: string, id: number) {
  return withMemberError(saves.removePlaythrough(gameUuid, id), 'delete a playthrough')
}

export function supportsWebRetroSaves(href?: string | null): boolean {
  if (!href) return false
  try {
    const url = new URL(href, window.location.origin)
    return url.origin === window.location.origin && url.pathname.endsWith('/webretro/webretro.html')
  } catch {
    return false
  }
}

/** The play shell offers this slot first (it still asks before loading). */
export function resumeHref(playHref: string | null, slotName: string): string | null {
  if (!playHref) return null
  try {
    const url = new URL(playHref, window.location.origin)
    url.searchParams.set('resume', slotName)
    return `${url.pathname}${url.search}`
  } catch {
    return playHref
  }
}

/** One file a save can become. `native` ones can be the cloud save. */
export interface SaveForm {
  id: string
  label: string
  filename: string
  native: boolean
  /** The file itself, base64. */
  data: string
}

export interface ConvertedSave {
  /** What the source turned out to be. */
  found: string
  forms: SaveForm[]
}

/** Mirrors ENDINGS in utils/save_convert.py. */
const CONVERTIBLE: Record<string, string[]> = {
  N64: ['.srm', '.eep', '.sra', '.fla', '.mpk'],
  NDS: ['.sav', '.dsv'],
  GBA: ['.srm', '.sav'],
  GB: ['.srm', '.sav'],
  GBC: ['.srm', '.sav'],
  PSX: ['.srm', '.mcr', '.mcd', '.mc', '.gme', '.vgs', '.vmp', '.mcs'],
}

export const convertibleEndings = (platform: string | undefined): string[] | null =>
  CONVERTIBLE[platform ?? ''] ?? null

function postSave<T>(gameUuid: string, file: File | null, use?: string): Promise<T> {
  const query = new URLSearchParams()
  if (file) query.set('name', file.name)
  if (use) query.set('use', use)
  return send(`/api/games/${encodeURIComponent(gameUuid)}/save-convert?${query}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file ?? '',
    label: 'Save',
  })
}

/** Every form of the file, or of the cloud battery save when there is no file. */
export const convertSave = (gameUuid: string, file: File | null) =>
  postSave<ConvertedSave>(gameUuid, file)

/** Puts one form in the cloud battery save. The save it replaces stays in the history. */
export const keepConvertedSave = (gameUuid: string, file: File | null, formId: string) =>
  postSave<{ revision: number }>(gameUuid, file, formId)

export const saveFormHref = (form: SaveForm) => `data:application/octet-stream;base64,${form.data}`
