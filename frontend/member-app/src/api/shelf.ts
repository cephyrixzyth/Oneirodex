import type { GameCopy } from './copies'
import { deleteJson, getJson, postJson, putJson, send } from './client'

export interface Receipt {
  id: number
  file_name: string
  media_type: string
}

export interface Hardware {
  id: number
  name: string
  kind: string
  system: string | null
  serial: string | null
  condition: string | null
  price_paid: string | null
  value_now: string | null
  currency: string | null
  acquired_on: string | null
  location: string | null
  lent_to: string | null
  lent_on: string | null
  notes: string | null
  receipts: Receipt[]
}

export type HardwareFields = Partial<Omit<Hardware, 'id' | 'receipts'>>

export interface ShelfCopy extends GameCopy {
  game_name: string
  system: string | null
  cover_url?: string | null
  /** Only on the "missing parts" report. */
  missing?: string
}

export interface InsuranceRow {
  type: 'game' | 'hardware'
  name: string
  system: string | null
  serial: string | null
  condition: string | null
  acquired_on: string | null
  location: string | null
  currency: string | null
  worth: string | null
  worth_is: 'value' | 'price' | null
  receipts: number
}

export interface Shelf {
  copies: ShelfCopy[]
  hardware: Hardware[]
  duplicates: ShelfCopy[]
  missing: ShelfCopy[]
  insurance: {
    rows: InsuranceRow[]
    unvalued: number
    totals: { currency: string | null; amount: string }[]
  }
  /** One line per currency: what the copies were worth together. */
  worth_over_time: { currency: string | null; points: { on: string; value: string }[] }[]
}

export interface SpareKey {
  id: number
  title: string
  store: string
  note: string | null
  added_by: string | null
  added_at: string
  taken: boolean
  taken_by: string | null
  taken_at: string | null
  taken_by_me: boolean
  can_show: boolean
  can_remove: boolean
}

export interface SeriesSummary {
  id: number
  name: string
  have: number
  missing: number
  cover_url?: string | null
}

export interface SeriesGame {
  igdb_id: number
  name: string
  date: string | null
  state: 'have' | 'missing' | 'upcoming'
  uuid: string | null
  cover_url: string | null
}

type Fetch = { signal?: AbortSignal }

export const fetchShelf = ({ signal }: Fetch = {}): Promise<Shelf> =>
  getJson('/api/me/shelf', { signal, label: 'Shelf' })

export const shelfCsvHref = (report: string) => `/api/me/shelf/${report}.csv`

const HARDWARE = '/api/me/hardware'

export async function saveHardware(id: number | null, fields: HardwareFields): Promise<Hardware> {
  const data = id ? await putJson(`${HARDWARE}/${id}`, fields) : await postJson(HARDWARE, fields)
  return data.hardware
}

export const removeHardware = (id: number): Promise<void> => deleteJson(`${HARDWARE}/${id}`)

export const receiptHref = (id: number, receiptId: number) =>
  `${HARDWARE}/${id}/receipts/${receiptId}`

export const addReceipt = (id: number, file: File): Promise<void> =>
  send(`${HARDWARE}/${id}/receipts?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file,
    label: 'Receipt',
  })

export const removeReceipt = (id: number, receiptId: number): Promise<void> =>
  deleteJson(receiptHref(id, receiptId))

export const fetchKeys = ({ signal }: Fetch = {}): Promise<{
  keys: SpareKey[]
  stores: string[]
}> => getJson('/api/keys', { signal, label: 'Spare keys' })

export const addKey = (fields: {
  title: string
  store: string
  key: string
  note: string
}): Promise<void> => postJson('/api/keys', fields)

export const removeKey = (id: number): Promise<void> => deleteJson(`/api/keys/${id}`)

/** Take a key for yourself. The answer carries the key itself. */
export const takeKey = async (id: number): Promise<string> =>
  (await postJson(`/api/keys/${id}/take`)).key.key

export const showKey = async (id: number): Promise<string> =>
  (await postJson(`/api/keys/${id}/show`)).secret

export const returnKey = (id: number): Promise<void> => postJson(`/api/keys/${id}/return`)

export const fetchSeriesList = ({ signal }: Fetch = {}): Promise<{
  series: SeriesSummary[]
  waiting: number
}> => getJson('/api/series', { signal, label: 'Series' })

export const fetchSeries = async (
  id: string,
  { signal }: Fetch = {},
): Promise<SeriesSummary & { games: SeriesGame[] }> =>
  (await getJson(`/api/series/${encodeURIComponent(id)}`, { signal, label: 'Series' })).series

/** Look up the next few games' series. Call it until nothing is waiting. */
export const findSeries = (): Promise<{ looked_up: number; waiting: number }> =>
  postJson('/api/series/find')

export interface GameCollecting {
  series: SeriesSummary[]
  lan_cache: { bytes: number; last_used_at: string | null } | null
}

export const fetchGameCollecting = (
  gameUuid: string,
  { signal }: Fetch = {},
): Promise<GameCollecting> =>
  getJson(`/api/games/${encodeURIComponent(gameUuid)}/collecting`, { signal, label: 'Series' })

/** This member's own Steam titles the LAN download cache has seen, by app id. */
export const fetchLanCache = async ({ signal }: Fetch = {}): Promise<Record<string, unknown>> =>
  (await getJson('/api/me/lan-cache', { signal, label: 'Download cache' })).apps ?? {}
