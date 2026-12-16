import type { StoreActivity } from '../pages/gameDetails/detailsTypes'

const STORE_NAMES: Record<string, string> = {
  steam: 'Steam',
  psn: 'PlayStation',
  xbox: 'Xbox',
  gog: 'GOG',
  epic: 'Epic',
}

export function storeName(store: string): string {
  return STORE_NAMES[store] || store
}

export function formatMinutes(minutes: number | null | undefined): string {
  const value = Math.max(0, Math.round(Number(minutes) || 0))
  if (value < 60) return `${value} min`
  const hours = value / 60
  return `${hours >= 10 ? Math.round(hours) : hours.toFixed(1)} h`
}

/** "Steam 12 h · 31/40" style chip text. */
export function storeActivityText(entry: StoreActivity): string {
  const parts = [storeName(entry.store)]
  if (entry.playtime_minutes != null) {
    parts.push(entry.playtime_minutes > 0 ? formatMinutes(entry.playtime_minutes) : 'never played')
  }
  if (entry.achievements_total) {
    const got = entry.achievements_unlocked ?? 0
    parts.push(got >= entry.achievements_total ? '100%' : `${got}/${entry.achievements_total}`)
  }
  return parts.join(' · ')
}

export function storeActivityTitle(entry: StoreActivity): string {
  const lines = [`From your ${storeName(entry.store)} account`]
  if (entry.playtime_recent_minutes) {
    lines.push(`${formatMinutes(entry.playtime_recent_minutes)} in the last two weeks`)
  }
  if (entry.last_played_at) {
    const when = new Date(entry.last_played_at)
    if (!Number.isNaN(when.getTime())) lines.push(`Last played ${when.toLocaleDateString()}`)
  }
  if (entry.achievements_total) {
    lines.push(
      `${entry.achievements_unlocked ?? 0} of ${entry.achievements_total} achievements unlocked`,
    )
  }
  return lines.join('\n')
}
