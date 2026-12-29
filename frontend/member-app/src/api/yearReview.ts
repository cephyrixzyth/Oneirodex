import { getJson } from './client'

export interface ReviewGame {
  uuid: string
  name: string
  cover_url: string | null
  seconds?: number
  sessions?: number
  date?: string
  rating?: number
}

export interface YearReview {
  year: number
  years: number[]
  total_seconds: number
  sessions: number
  games_played: number
  active_days: number
  longest_streak: number
  top_games: ReviewGame[]
  months: Array<{ month: string; seconds: number }>
  busiest_month: string | null
  favorite_weekday: string | null
  busiest_day: { date: string; seconds: number } | null
  longest_session: ReviewGame | null
  first_game: ReviewGame | null
  platforms: Array<{ platform: string; seconds: number }>
  finished: ReviewGame[]
  top_rated: ReviewGame | null
}

/** Minutes ahead of UTC, so a late-night session counts on the evening it was played. */
export function utcOffsetMinutes(): number {
  return -new Date().getTimezoneOffset()
}

export async function fetchYearReview(
  year: number | null,
  { signal }: { signal?: AbortSignal } = {},
): Promise<YearReview> {
  const params = new URLSearchParams({ offset: String(utcOffsetMinutes()) })
  if (year) params.set('year', String(year))
  return getJson(`/api/me/year-review?${params}`, { signal })
}

/** The picture of a year, or of one month (1 to 12) of it. */
export function yearReviewCardUrl(year: number, month?: number): string {
  const only = month ? `&month=${month}` : ''
  return `/api/me/year-review/${year}.svg?offset=${utcOffsetMinutes()}${only}`
}
