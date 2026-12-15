import { getJson } from './client'

/** One entry on a game's timeline. `mine` marks the member's own activity. */
export interface HistoryEvent {
  kind: string
  at: string
  title: string
  detail: string | null
  mine: boolean
}

export async function fetchGameHistory(gameUuid: string): Promise<HistoryEvent[]> {
  const data = await getJson(`/api/games/${encodeURIComponent(gameUuid)}/history`)
  return Array.isArray(data?.events) ? (data.events as HistoryEvent[]) : []
}
