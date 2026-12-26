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

export interface PlayedGame {
  uuid: string
  name: string
}

export interface PlayInsights {
  /** Seconds played in each hour of the day, midnight first. */
  hours: number[]
  longest_day: { date: string; seconds: number; top_game: PlayedGame } | null
  longest_sitting: (PlayedGame & { seconds: number; date: string }) | null
  usual_sitting: number | null
  most_returned: (PlayedGame & { sessions: number }) | null
  eras: { decade: number; seconds: number }[]
}

export async function fetchPlayInsights({
  signal,
}: { signal?: AbortSignal } = {}): Promise<PlayInsights> {
  const offset = -new Date().getTimezoneOffset()
  return getJson(`/api/playtime/insights?offset=${offset}`, { signal })
}

export interface RarestUnlock {
  title: string
  description: string
  /** Part of the set's players who have it, 0 to 1. */
  share: number
  badge_url: string
  game: PlayedGame
}

export async function fetchRarestUnlock({
  signal,
}: { signal?: AbortSignal } = {}): Promise<RarestUnlock | null> {
  return (await getJson('/api/playtime/rarest-unlock', { signal }))?.unlock ?? null
}

export type TimeToPlay = 'short' | 'evening' | 'long'

export interface PlayNextGame extends PlayedGame {
  cover_url: string | null
  reason: string
}

export async function fetchPlayNext(
  time: TimeToPlay,
  { exclude = [], signal }: { exclude?: string[]; signal?: AbortSignal } = {},
): Promise<PlayNextGame[]> {
  const params = new URLSearchParams({ time })
  if (exclude.length) params.set('exclude', exclude.join(','))
  const data = await getJson(`/api/me/play-next?${params}`, { signal })
  return Array.isArray(data?.games) ? data.games : []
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
