import { CHAPTER_ONE_NIGHTS, sceneFor, type OneiPlace, type OneiScene } from './chapterOne'

/**
 * Which scene to show. Phase 2: the night comes from the household on the
 * server (oneiWorld.ts), shared by every member and moved forward by
 * household milestones. Until the server answers, or when it cannot, the
 * night is how many nights this browser has seen the city, as in phase 1.
 * Either way the chapter only moves forward, so a relit lamp stays lit.
 */
export type OneiLight = 'dusk' | 'night' | 'predawn'

const FIRST_NIGHT_KEY = 'od-onei-first-night'
const DAY_MS = 24 * 60 * 60 * 1000

function localDay(date: Date): number {
  return Math.floor((date.getTime() - date.getTimezoneOffset() * 60_000) / DAY_MS)
}

export function nightIndex(
  now: Date,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null,
): number {
  const today = localDay(now)
  let first = today
  try {
    const saved = Number(storage?.getItem(FIRST_NIGHT_KEY))
    if (Number.isFinite(saved) && saved > 0 && saved <= today) {
      first = saved
    } else {
      storage?.setItem(FIRST_NIGHT_KEY, String(today))
    }
  } catch {
    // Private mode or a full store: show the first night, never fail.
  }
  return Math.min(CHAPTER_ONE_NIGHTS - 1, today - first)
}

/** Evening at the harbor, the gate through the night, the steps before dawn. */
export function placeAndLight(now: Date): { place: OneiPlace; light: OneiLight } {
  const hour = now.getHours()
  if (hour >= 17 && hour < 21) return { place: 'harbor', light: 'dusk' }
  if (hour >= 21 || hour < 2) return { place: 'gate', light: 'night' }
  if (hour < 7) return { place: 'archive', light: 'predawn' }
  // Daytime: the city is asleep, so show the route in turn, at dusk.
  const places: OneiPlace[] = ['harbor', 'gate', 'archive']
  return { place: places[hour % 3], light: 'dusk' }
}

export function currentScene(
  now: Date = new Date(),
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null,
  householdNight: number | null = null,
): { scene: OneiScene; light: OneiLight } {
  const { place, light } = placeAndLight(now)
  const night =
    householdNight !== null && Number.isFinite(householdNight)
      ? Math.max(0, Math.min(CHAPTER_ONE_NIGHTS - 1, Math.floor(householdNight)))
      : nightIndex(now, storage)
  return { scene: sceneFor(night, place), light }
}
