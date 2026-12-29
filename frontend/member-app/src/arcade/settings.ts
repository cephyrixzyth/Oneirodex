import type { RoomQuality } from '../pages/roomPost'

/** How the arcade moves, sounds and looks. Kept on this device: a headset and a PC differ. */
export interface ArcadeSettings {
  move: 'walk' | 'teleport'
  turn: 'snap' | 'smooth'
  /** Degrees for each snap turn. */
  snapAngle: number
  /** Degrees a second for smooth turning. */
  turnSpeed: number
  /** Metres a second. */
  walkSpeed: number
  /** Metres added to the eyes. */
  height: number
  /** Size of the player: below 1 the arcade looks bigger. */
  scale: number
  /** Raises a seated player to standing eye height. */
  seated: boolean
  quality: RoomQuality
  volume: number
  /** Carry on where you left a game, with its high scores. */
  keepPlace: boolean
}

export const DEFAULTS: ArcadeSettings = {
  move: 'walk',
  turn: 'snap',
  snapAngle: 45,
  turnSpeed: 120,
  walkSpeed: 2,
  height: 0,
  scale: 1,
  seated: false,
  quality: 'standard',
  volume: 0.6,
  keepPlace: true,
}

export const RANGES = {
  snapAngle: { min: 15, max: 90, step: 15 },
  turnSpeed: { min: 45, max: 240, step: 15 },
  walkSpeed: { min: 1, max: 4, step: 0.5 },
  height: { min: -0.5, max: 0.5, step: 0.05 },
  scale: { min: 0.5, max: 1.5, step: 0.1 },
  volume: { min: 0, max: 1, step: 0.05 },
} as const

const KEY = 'od-arcade-settings'

export function cleanSettings(raw: unknown): ArcadeSettings {
  const given = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const result = { ...DEFAULTS }
  if (given.move === 'teleport') result.move = 'teleport'
  if (given.turn === 'smooth') result.turn = 'smooth'
  if (given.quality === 'low' || given.quality === 'high') result.quality = given.quality
  if (given.seated === true) result.seated = true
  if (given.keepPlace === false) result.keepPlace = false
  for (const [key, range] of Object.entries(RANGES) as [
    keyof typeof RANGES,
    { min: number; max: number },
  ][]) {
    const value = given[key]
    if (typeof value === 'number' && Number.isFinite(value))
      result[key] = Math.min(range.max, Math.max(range.min, value))
  }
  return result
}

export function loadSettings(): ArcadeSettings {
  try {
    return cleanSettings(JSON.parse(localStorage.getItem(KEY) || 'null'))
  } catch {
    return { ...DEFAULTS }
  }
}

export function saveSettings(settings: ArcadeSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // Private browsing: the settings last for this visit.
  }
}
