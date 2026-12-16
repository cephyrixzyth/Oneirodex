import { deleteJson, getJson, putJson } from './client'

export type Tier = 'S' | 'A' | 'B' | 'C' | 'D'

export interface RatedGame {
  uuid: string
  name: string
  cover_url: string | null
  rating: number | null
  tier: Tier | null
}

export interface TierRow {
  tier: Tier
  min: number
  max: number
  games: RatedGame[]
}

export interface TierList {
  tiers: TierRow[]
  rated_count: number
  to_rate: RatedGame[]
}

export interface RatingResult {
  rating: number | null
  tier: Tier | null
}

export async function fetchTierList({ signal }: { signal?: AbortSignal } = {}): Promise<TierList> {
  return getJson('/api/me/tier-list', { signal })
}

/** Save a rating (1-10, half stars out of five), or move to a tier, or clear with null. */
export async function saveRating(
  gameUuid: string,
  change: { rating?: number | null; tier?: Tier },
): Promise<RatingResult> {
  const url = `/api/games/${encodeURIComponent(gameUuid)}/rating`
  if (change.tier == null && change.rating == null) {
    return deleteJson(url, undefined, { label: 'Clear rating' })
  }
  return putJson(url, change, { label: 'Save rating' })
}
