/**
 * Sound settings of this device (member app): the tick of a menu, and a game's
 * own soundtrack on its page. Kept in the browser and not on the account,
 * because a TV and an office laptop want different answers. All off by default.
 */
const KEY = 'od.sound'

export const SOUND_SETS = ['theme', 'soft', 'glass', 'arcade', 'wood'] as const
export type SoundSet = (typeof SOUND_SETS)[number]

export interface SoundSettings {
  menu: 'off' | SoundSet
  gameMusic: boolean
  /** Say the names of games and menu entries aloud in Big Picture. */
  speak: boolean
  /** 0 to 1, for both. */
  volume: number
}

const QUIET: SoundSettings = { menu: 'off', gameMusic: false, speak: false, volume: 0.4 }
const listeners = new Set<() => void>()
let kept: { raw: string | null; settings: SoundSettings } | null = null

export function soundSettings(): SoundSettings {
  let raw: string | null = null
  try {
    raw = window.localStorage.getItem(KEY)
  } catch {
    return QUIET
  }
  // The same object until something changes, as useSyncExternalStore wants.
  if (kept && kept.raw === raw) return kept.settings
  let settings = QUIET
  try {
    const found = JSON.parse(raw || '{}')
    const volume = Number(found.volume)
    settings = {
      menu: SOUND_SETS.includes(found.menu) ? found.menu : 'off',
      gameMusic: found.gameMusic === true,
      speak: found.speak === true,
      volume: found.volume != null && volume >= 0 && volume <= 1 ? volume : QUIET.volume,
    }
  } catch {
    /* Not ours, or half written: quiet. */
  }
  kept = { raw, settings }
  return settings
}

export function setSoundSettings(change: Partial<SoundSettings>): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...soundSettings(), ...change }))
  } catch {
    /* Private mode or a full store: it stays quiet. */
  }
  listeners.forEach((listener) => listener())
}

export function onSoundSettings(listener: () => void): () => void {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

let sample: (() => void) | null = null

/** The member app makes the sounds, and lends Preferences one to try. */
export function registerSoundSample(play: () => void): () => void {
  sample = play
  return () => {
    if (sample === play) sample = null
  }
}

/** Plays a menu sound, or null where nothing makes sounds (the admin app). */
export const soundSample = (): (() => void) | null => sample
