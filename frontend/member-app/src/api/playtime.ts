import { createPlaytimeApi } from '@oneirodex/api-client'

import { deleteJson, getJson, memberResource, postJson, putJson, withMemberError } from './client'

const playtime = memberResource(createPlaytimeApi)

export async function fetchMyPlaytime({ signal }: { signal?: AbortSignal } = {}) {
  return withMemberError(playtime.me(signal), 'playtime/me')
}

/** INSP-19 — seconds played per local day, and streaks. */
export interface PlayHeatmap {
  start: string
  end: string
  days: Record<string, number>
  active_days: number
  current_streak: number
  longest_streak: number
  total_seconds: number
}

export interface RecentSession {
  id: number
  game_uuid: string
  game_name: string
  started_at: string | null
  duration_seconds: number
  note: string | null
  client?: string | null
}

export async function fetchPlayHeatmap({
  signal,
}: { signal?: AbortSignal } = {}): Promise<PlayHeatmap> {
  // getTimezoneOffset is minutes *behind* UTC; the server wants minutes ahead.
  const offset = -new Date().getTimezoneOffset()
  return getJson(`/api/playtime/heatmap?days=366&offset=${offset}`, { signal })
}

export async function fetchRecentSessions({ signal }: { signal?: AbortSignal } = {}): Promise<
  RecentSession[]
> {
  const data = await getJson('/api/playtime/recent?limit=20', { signal })
  return Array.isArray(data?.sessions) ? data.sessions : []
}

export async function saveSessionNote(sessionId: number, note: string): Promise<RecentSession> {
  return (await putJson(`/api/playtime/sessions/${sessionId}/note`, { note })).session
}

export interface PlayWeek {
  seconds: number
  games: number
  /** Null until there are two earlier weeks to compare with. */
  usual_seconds: number | null
  top_game: { uuid: string; name: string; seconds: number } | null
}

export async function fetchPlayWeek({ signal }: { signal?: AbortSignal } = {}): Promise<PlayWeek> {
  return getJson('/api/playtime/week', { signal })
}

/** Record play the server did not time. Without a start, it ended just now. */
export async function logPlay(
  gameUuid: string,
  { minutes, startedAt, note }: { minutes: number; startedAt?: string; note?: string },
): Promise<void> {
  await postJson('/api/playtime/log', {
    game_uuid: gameUuid,
    minutes,
    started_at: startedAt,
    note,
  })
}

export async function removeLoggedPlay(sessionId: number): Promise<void> {
  await deleteJson(`/api/playtime/log/${sessionId}`)
}
