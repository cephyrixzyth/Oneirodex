import { apiFetch } from './apiFetch.js'
import { csrfHeaders } from './csrf.js'
import { errorFromResponse } from './envelopeError.js'

/** A game whose device save and library save differ and nobody has chosen yet. */
export interface WaitingSave {
  game_uuid: string
  game_name: string
  path: string
}

export interface RetroarchStatus {
  /** False when the administrator turned save sync off. */
  enabled: boolean
  /** Path of the WebDAV address on this server. */
  path: string
  username: string
  files: number
  games: number
  bytes: number
  last_sync: string | null
  waiting: WaitingSave[]
}

export interface CardSave {
  index: number
  name: string
  title: string
  code: string | null
  size_bytes: number
  modified: string | null
  game: { uuid: string; name: string } | null
}

export interface MemoryCard {
  id: number
  path: string
  device: string | null
  system: 'ps1' | 'ps2'
  updated_at: string | null
  saves: CardSave[]
}

async function getJson<T>(url: string, what: string, signal?: AbortSignal): Promise<T> {
  const response = await apiFetch(url, { credentials: 'same-origin', signal })
  if (!response.ok) throw await errorFromResponse(response, what)
  return response.json() as Promise<T>
}

export function getRetroarchStatus(signal?: AbortSignal): Promise<RetroarchStatus> {
  return getJson('/api/me/retroarch', 'Save sync', signal)
}

export async function getMemoryCards(signal?: AbortSignal): Promise<MemoryCard[]> {
  const data = await getJson<{ cards: MemoryCard[] }>(
    '/api/me/memory-cards',
    'Memory cards',
    signal,
  )
  return data.cards ?? []
}

export function cardSaveHref(card: MemoryCard, save: CardSave): string {
  return `/api/me/memory-cards/${card.id}/${save.index}`
}

/** Make a password for one device. The server never shows it again. */
export async function createDevicePassword(
  name: string,
): Promise<{ username: string; password: string }> {
  const response = await apiFetch('/api/me/retroarch', {
    method: 'POST',
    credentials: 'same-origin',
    headers: csrfHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ name }),
  })
  if (!response.ok) throw await errorFromResponse(response, 'Device password')
  return response.json() as Promise<{ username: string; password: string }>
}
