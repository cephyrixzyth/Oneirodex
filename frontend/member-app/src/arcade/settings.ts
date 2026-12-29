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
  /** 'auto' starts in the middle and steps down when the picture stutters. */
  quality: RoomQuality | 'auto'
  volume: number
  /** The hum of the room, footsteps, coins. */
  ambience: number
  /** A room's own music. */
  music: number
  /** Cabinets play their clips and sounds while nobody is at them. */
  attract: boolean
  attractSound: boolean
  /** Carry on where you left a game, with its high scores. */
  keepPlace: boolean
  /** A dot where a light gun points. */
  gunDot: boolean
  /** How far a gun jumps when it fires, and how strongly controllers shake. */
  gunKick: number
  vibration: number
  /** Degrees added to where a gun points: up is above zero. */
  gunAim: number
  gunHands: 'right' | 'left' | 'both'
  /** How loud friends are. */
  voices: number
  /** Friends may be player two without asking. */
  freeSeat: boolean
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
  quality: 'auto',
  volume: 0.6,
  ambience: 0.4,
  music: 0.3,
  attract: true,
  attractSound: false,
  keepPlace: true,
  gunDot: true,
  gunKick: 0.6,
  vibration: 0.7,
  gunAim: 0,
  gunHands: 'right',
  voices: 1,
  freeSeat: true,
}

export const RANGES = {
  snapAngle: { min: 15, max: 90, step: 15 },
  turnSpeed: { min: 45, max: 240, step: 15 },
  walkSpeed: { min: 1, max: 4, step: 0.5 },
  height: { min: -0.5, max: 0.5, step: 0.05 },
  scale: { min: 0.5, max: 1.5, step: 0.1 },
  volume: { min: 0, max: 1, step: 0.05 },
  ambience: { min: 0, max: 1, step: 0.05 },
  music: { min: 0, max: 1, step: 0.05 },
  gunKick: { min: 0, max: 1, step: 0.1 },
  vibration: { min: 0, max: 1, step: 0.1 },
  voices: { min: 0, max: 1.5, step: 0.1 },
  gunAim: { min: -45, max: 45, step: 1 },
} as const

const KEY = 'od-arcade-settings'

export function cleanSettings(raw: unknown): ArcadeSettings {
  const given = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const result = { ...DEFAULTS }
  if (given.move === 'teleport') result.move = 'teleport'
  if (given.turn === 'smooth') result.turn = 'smooth'
  if (given.quality === 'low' || given.quality === 'standard' || given.quality === 'high')
    result.quality = given.quality
  if (given.attract === false) result.attract = false
  if (given.attractSound === true) result.attractSound = true
  if (given.seated === true) result.seated = true
  if (given.keepPlace === false) result.keepPlace = false
  if (given.gunDot === false) result.gunDot = false
  if (given.freeSeat === false) result.freeSeat = false
  if (given.gunHands === 'left' || given.gunHands === 'both') result.gunHands = given.gunHands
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
