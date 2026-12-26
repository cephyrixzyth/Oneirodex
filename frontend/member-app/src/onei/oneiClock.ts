import { sceneAt, STORY_NIGHTS } from './chapters'
import type { OneiScene } from './story'

/**
 * Which scene to show. Phase 2: the night comes from the household on the
 * server (oneiWorld.ts), shared by every member and moved forward by
 * household milestones. Nights count across the whole story, so night 30
 * is the sixth night of chapter two. Until the server answers, or when it
 * cannot, the night is how many nights this browser has seen the city.
 * Either way the chapter only moves forward, so a relit lamp stays lit.
 */
export type OneiLight = 'dusk' | 'night' | 'predawn'
/** Phase 3: weather is a variation laid over any scene, never part of the record. */
export type OneiWeather = 'clear' | 'rain' | 'fog' | 'snow'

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
  return Math.min(STORY_NIGHTS - 1, today - first)
}

/** The part of the night: 0 at dusk, 1 in deep night, 2 before dawn. */
export type OneiSlot = 0 | 1 | 2

/**
 * Each chapter walks three places: the first at dusk, the second through the
 * night, the third before dawn (in chapter one: the harbor, the gate, the steps).
 */
export function slotAndLight(now: Date): { slot: OneiSlot; light: OneiLight } {
  const hour = now.getHours()
  if (hour >= 17 && hour < 21) return { slot: 0, light: 'dusk' }
  if (hour >= 21 || hour < 2) return { slot: 1, light: 'night' }
  if (hour < 7) return { slot: 2, light: 'predawn' }
  // Daytime: the city is asleep, so show the route in turn, at dusk.
  return { slot: (hour % 3) as OneiSlot, light: 'dusk' }
}

/** A stable 0..1 number for a local day, so every member sees the same sky tonight. */
function dayRoll(day: number): number {
  let x = (day * 2654435761) >>> 0
  x ^= x >>> 15
  x = Math.imul(x, 2246822519) >>> 0
  x ^= x >>> 13
  return (x >>> 0) / 4294967296
}

/**
 * Tonight's weather: mostly clear, sometimes rain or fog, snow only in the
 * winter months. A caption that names the weather wins, so the story and the
 * sky agree.
 */
export function weatherFor(now: Date, caption = ''): OneiWeather {
  const text = caption.toLowerCase()
  if (/\bfog\b|\bmist\b/.test(text)) return 'fog'
  if (/\brain\b/.test(text)) return 'rain'
  if (/\bsnow\b/.test(text)) return 'snow'
  const roll = dayRoll(localDay(now))
  const winter = [11, 0, 1].includes(now.getMonth())
  if (roll < 0.58) return 'clear'
  if (roll < 0.78) return 'rain'
  if (roll < 0.9) return 'fog'
  return winter ? 'snow' : 'rain'
}

/** The night to show: the household's when the server has answered, else this browser's own count. */
export function resolveNight(
  now: Date,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null,
  householdNight: number | null,
): number {
  return householdNight !== null && Number.isFinite(householdNight)
    ? Math.max(0, Math.min(STORY_NIGHTS - 1, Math.floor(householdNight)))
    : nightIndex(now, storage)
}

export function currentScene(
  now: Date = new Date(),
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null,
  householdNight: number | null = null,
): { scene: OneiScene; light: OneiLight; weather: OneiWeather } {
  const { slot, light } = slotAndLight(now)
  const night = resolveNight(now, storage, householdNight)
  const scene = sceneAt(night, slot)
  return { scene, light, weather: weatherFor(now, scene.caption) }
}
