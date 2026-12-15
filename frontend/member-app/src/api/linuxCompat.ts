import { getJson } from './client'

/** ProtonDB community summary for a Steam title (INSP-11). Reports, not a promise. */
export interface ProtonSummary {
  tier: string
  reports: number
  confidence?: string
  trending?: string
  url: string
}

/** Valve's Steam Deck review for a Steam title. */
export interface DeckSummary {
  status: 'verified' | 'playable' | 'unsupported'
  url: string
}

export interface LinuxCompat {
  app_id: string
  protondb: ProtonSummary | null
  deck: DeckSummary | null
  checked_at?: number | null
}

export async function fetchLinuxCompat(gameUuid: string): Promise<LinuxCompat | null> {
  const data = await getJson(`/api/games/${encodeURIComponent(gameUuid)}/linux_compat`)
  const compat = data?.linux_compat
  return compat && typeof compat === 'object' ? (compat as LinuxCompat) : null
}
