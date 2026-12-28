/** Details history and locks, content warnings, games that may leave, and rules that act on their own. */
import { deleteJson, getJson, postJson, putJson } from './client'
import type { FilterNode } from './savedFilters'

type Fetch = { signal?: AbortSignal }

export interface FieldChange {
  id: number
  field: string
  label: string
  old: string | string[] | null
  new: string | string[] | null
  by: string
  at: string
}

export interface DetailsHistory {
  fields: { field: string; label: string; locked: boolean; from: string | null }[]
  changes: FieldChange[]
}

const historyPath = (uuid: string) => `/api/games/${encodeURIComponent(uuid)}/details-history`

export const fetchDetailsHistory = (
  uuid: string,
  { signal }: Fetch = {},
): Promise<DetailsHistory> => getJson(historyPath(uuid), { signal, label: 'Details history' })

export const lockField = (uuid: string, field: string, locked: boolean): Promise<DetailsHistory> =>
  putJson(historyPath(uuid), { field, locked })

export const undoChange = (uuid: string, id: number): Promise<DetailsHistory> =>
  postJson(historyPath(uuid), { undo: id })

export interface ContentWarnings {
  topics: { id: string; label: string }[]
  chosen: string[]
}

export const fetchContentWarnings = ({ signal }: Fetch = {}): Promise<ContentWarnings> =>
  getJson('/api/me/content-warnings', { signal, label: 'Content warnings' })

export const saveContentWarnings = (topics: string[]): Promise<ContentWarnings> =>
  putJson('/api/me/content-warnings', { topics })

export interface LeavingGame {
  uuid: string
  name: string
  size: number
  leaves_at: string
  ready: boolean
  last_played_at: string | null
}

export interface Leaving {
  games: LeavingGame[]
  kept: { uuid: string; name: string; until: string }[]
}

const keepPath = (uuid: string) => `/api/library-care/keep/${encodeURIComponent(uuid)}`

export const fetchLeaving = ({ signal }: Fetch = {}): Promise<Leaving> =>
  getJson('/api/library-care/leaving', { signal, label: 'Leaving soon' })

export const keepGame = (uuid: string) => putJson(keepPath(uuid), {})
export const stopKeeping = (uuid: string) => deleteJson(keepPath(uuid))

export interface CleanupDraft {
  name: string
  tree: FilterNode | null
  unplayed_months: number
  min_size_gb: number | null
  grace_days: number
  enabled: boolean
}

export interface CleanupRule extends CleanupDraft {
  id: number
  checked_at: string | null
}

const CLEANUP = '/api/library-care/cleanup'

export const fetchCleanupRules = async ({ signal }: Fetch = {}): Promise<CleanupRule[]> =>
  (await getJson(CLEANUP, { signal, label: 'Clean-up rules' })).rules

export const saveCleanupRule = (draft: CleanupDraft, id?: number) =>
  id ? putJson(`${CLEANUP}/${id}`, draft) : postJson(CLEANUP, draft)

export const deleteCleanupRule = (id: number) => deleteJson(`${CLEANUP}/${id}`)

export const previewCleanup = (draft: CleanupDraft): Promise<{ count: number; size: number }> =>
  postJson(`${CLEANUP}/preview`, draft)

export interface AutomationDraft {
  name: string
  trigger: string
  tree: FilterNode | null
  action: string
  collection_id: number | null
  enabled: boolean
}

export interface AutomationRule extends AutomationDraft {
  id: number
  problem: string | null
  done: number
}

export interface Automation {
  rules: AutomationRule[]
  triggers: { id: string; label: string }[]
  actions: { id: string; label: string; collection: boolean }[]
  collections: { id: number; name: string }[]
}

const AUTOMATION = '/api/library-care/automation'

export const fetchAutomation = ({ signal }: Fetch = {}): Promise<Automation> =>
  getJson(AUTOMATION, { signal, label: 'Rules' })

export const saveAutomationRule = (draft: AutomationDraft, id?: number) =>
  id ? putJson(`${AUTOMATION}/${id}`, draft) : postJson(AUTOMATION, draft)

export const deleteAutomationRule = (id: number) => deleteJson(`${AUTOMATION}/${id}`)
