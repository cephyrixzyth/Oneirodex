import {
  createSavesApi,
  type GameSave,
  type GameSaveGeneration,
  type SaveChoice,
  type SaveChoiceSide,
  type SavePlaythrough,
  type SaveTimelineEntry,
} from '@oneirodex/api-client'

import { memberResource, withMemberError } from './client'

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

export function slotLabel(slot: string): string {
  if (slot === AUTO_STATE_SLOT) return 'Where you left off'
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
