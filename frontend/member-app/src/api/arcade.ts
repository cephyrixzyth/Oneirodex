import { getJson } from './client'

export interface ArcadeGame {
  uuid: string
  name: string
  platform: string
  cover_url: string | null
}

export interface ArcadeGames {
  games: ArcadeGame[]
  total: number
  page: number
  pages: number
  /** False when the bundled browser player is missing or switched off. */
  player_ready: boolean
}

export type ArcadeKind = 'all' | 'arcade' | 'console'

export function fetchArcadeGames(
  query: { kind: ArcadeKind; q: string; page: number; perPage: number },
  { signal }: { signal?: AbortSignal } = {},
): Promise<ArcadeGames> {
  const params = new URLSearchParams({
    kind: query.kind,
    page: String(query.page),
    per_page: String(query.perPage),
  })
  if (query.q) params.set('q', query.q)
  return getJson(`/api/arcade/games?${params}`, { signal })
}
