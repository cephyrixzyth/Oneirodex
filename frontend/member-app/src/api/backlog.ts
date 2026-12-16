import { getJson } from './client'

export interface BacklogGame {
  uuid: string
  name: string
  cover_url: string | null
  hltb_hours: number | null
  status_source?: string | null
  total_seconds?: number
  last_played_at?: string
}

export interface BacklogElsewhere {
  store: string
  name: string
  external_app_id: string
}

export interface Backlog {
  never_started: BacklogGame[]
  left_behind: BacklogGame[]
  owned_elsewhere: BacklogElsewhere[]
  owned_elsewhere_more: boolean
  totals: { never_started: number; hours_to_clear: number; hours_known_for: number }
}

export async function fetchBacklog({ signal }: { signal?: AbortSignal } = {}): Promise<Backlog> {
  return getJson('/api/me/backlog', { signal })
}
