import { registerSoundSample, soundSettings, type SoundSet } from '@oneirodex/ui'

/**
 * Menu sounds, made on the spot with Web Audio: no files to load, and nothing
 * is created until the person has asked for them in Preferences.
 */

export type MenuSound = 'move' | 'select' | 'back' | 'open'

interface Voice {
  wave: OscillatorType
  /** Hertz the notes are built on. */
  root: number
  /** Seconds a note rings. */
  ring: number
  level: number
}

const VOICES: Record<Exclude<SoundSet, 'theme'>, Voice> = {
  soft: { wave: 'sine', root: 330, ring: 0.09, level: 0.5 },
  glass: { wave: 'sine', root: 880, ring: 0.28, level: 0.3 },
  arcade: { wave: 'square', root: 440, ring: 0.06, level: 0.14 },
  wood: { wave: 'triangle', root: 196, ring: 0.05, level: 0.8 },
}

/** Steps from the root in semitones, one note after the other. */
const NOTES: Record<MenuSound, number[]> = {
  move: [0],
  select: [5, 12],
  back: [5, 0],
  open: [0, 5, 9],
}

const ARCADE = /^(era-|console-)|afterglow|arcade/
const GLASS = /beacon|blackout|deep-space|tideglass/
const WOOD = /hearth|signal|tape-deck|greenhouse/

/** The set that suits a theme, by its name. */
export function setForTheme(theme: string): Exclude<SoundSet, 'theme'> {
  if (ARCADE.test(theme)) return 'arcade'
  if (GLASS.test(theme)) return 'glass'
  return WOOD.test(theme) ? 'wood' : 'soft'
}

let context: AudioContext | null = null

export function playMenuSound(sound: MenuSound): void {
  const { menu, volume } = soundSettings()
  if (menu === 'off' || !volume || typeof AudioContext === 'undefined') return
  const voice =
    VOICES[menu === 'theme' ? setForTheme(document.documentElement.dataset.theme || '') : menu]
  try {
    context ??= new AudioContext()
    // Browsers keep it asleep until the first press.
    if (context.state === 'suspended') void context.resume()
    const start = context.currentTime
    NOTES[sound].forEach((step, i) => {
      const at = start + i * 0.055
      const note = context!.createOscillator()
      const gain = context!.createGain()
      note.type = voice.wave
      note.frequency.value = voice.root * 2 ** (step / 12)
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(voice.level * volume, at + 0.006)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.006 + voice.ring)
      note.connect(gain).connect(context!.destination)
      note.start(at)
      note.stop(at + voice.ring + 0.03)
    })
  } catch {
    /* No sound device: the menu works without. */
  }
}

/** One sound per press of anything that can be pressed, anywhere in the app. */
export function startMenuSounds(): () => void {
  const onClick = (event: MouseEvent) => {
    if (!(event.target instanceof Element)) return
    // A press made by a controller or a script has its own sound already.
    if (!event.isTrusted || event.target.closest('.od-bp')) return
    const pressed = event.target.closest(
      'a[href], button, [role="menuitem"], [role="tab"], summary, select, input[type="checkbox"], input[type="radio"]',
    )
    if (!pressed) return
    if (pressed.matches('[aria-expanded="true"], [aria-label^="Close"]')) playMenuSound('back')
    else if (pressed.matches('[aria-haspopup], [aria-expanded]')) playMenuSound('open')
    else playMenuSound('select')
  }
  document.addEventListener('click', onClick, { capture: true })
  const stopSample = registerSoundSample(() => playMenuSound('open'))
  return () => {
    document.removeEventListener('click', onClick, { capture: true })
    stopSample()
  }
}
