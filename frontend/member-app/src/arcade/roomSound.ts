import type { Noise } from './games/types'
import type { ArcadeSettings } from './settings'

/**
 * The sound of the room: a low hum, machines far away, footsteps and coins.
 * All of it is made here; only a room's own music is a file.
 */
export function createRoomSound(first: ArcadeSettings) {
  let settings = first
  let context: AudioContext | null = null
  let master: GainNode | null = null
  let noise: AudioBuffer | null = null
  let music: HTMLAudioElement | null = null
  let musicUrl = ''
  let nextBlip = 0
  let walked = 0
  let foot = 1
  let quiet = false

  /** Browsers allow sound only after a click or a key, so this is called from one. */
  function wake() {
    if (typeof AudioContext === 'undefined') return
    if (!context) {
      context = new AudioContext()
      master = context.createGain()
      master.connect(context.destination)
      noise = context.createBuffer(1, context.sampleRate * 4, context.sampleRate)
      const data = noise.getChannelData(0)
      let low = 0
      for (let i = 0; i < data.length; i++) {
        low = (low + 0.02 * (Math.random() * 2 - 1)) / 1.02
        data[i] = low * 3.5
      }
      const hum = context.createBufferSource()
      hum.buffer = noise
      hum.loop = true
      const filter = context.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 320
      const gain = context.createGain()
      gain.gain.value = 0.35
      hum.connect(filter).connect(gain).connect(master)
      hum.start()
      level()
    }
    if (context.state === 'suspended' && !quiet) void context.resume()
    if (music?.paused && !quiet && settings.music > 0) void music.play().catch(() => {})
  }
  function level() {
    if (context && master)
      master.gain.setTargetAtTime(settings.ambience * 0.6, context.currentTime, 0.1)
    if (music) music.volume = settings.music
  }
  function tone(
    frequency: number,
    length: number,
    volume: number,
    at = 0,
    kind: OscillatorType = 'square',
  ) {
    if (!context || !master) return
    const start = context.currentTime + at
    const wave = context.createOscillator()
    const gain = context.createGain()
    wave.type = kind
    wave.frequency.value = frequency
    gain.gain.setValueAtTime(volume, start)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length)
    const side = context.createStereoPanner()
    side.pan.value = kind === 'square' ? Math.random() * 1.6 - 0.8 : 0
    wave.connect(gain).connect(side).connect(master)
    wave.start(start)
    wave.stop(start + length)
  }

  /** A burst of the room's noise, for shots and rolling balls. */
  function hiss(frequency: number, length: number, volume: number, kind: BiquadFilterType) {
    if (!context || !master || !noise) return
    const source = context.createBufferSource()
    source.buffer = noise
    const filter = context.createBiquadFilter()
    filter.type = kind
    filter.frequency.value = frequency
    const gain = context.createGain()
    gain.gain.setValueAtTime(volume, context.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + length)
    source.connect(filter).connect(gain).connect(master)
    source.start(0, Math.random() * (3.9 - length), length)
  }

  return {
    wake,
    /** Guns and the games of the game room. */
    noise(kind: Noise | 'shot' | 'click', loud = 1) {
      if (kind === 'shot') {
        hiss(900, 0.16, 5 * loud, 'highpass')
        tone(140, 0.12, 0.4 * loud, 0, 'triangle')
      } else if (kind === 'click') tone(1800, 0.03, 0.12 * loud, 0, 'triangle')
      else if (kind === 'roll') hiss(240, 1.6, 2.2 * loud, 'bandpass')
      else if (kind === 'swish') hiss(2600, 0.22, 9 * loud, 'bandpass')
      else if (kind === 'knock') {
        tone(210 + Math.random() * 60, 0.08, 0.35 * loud, 0, 'triangle')
        hiss(700, 0.05, 2 * loud, 'bandpass')
      } else if (kind === 'pin')
        for (let i = 0; i < 6; i++)
          tone(
            480 + Math.random() * 500,
            0.09,
            0.3 * loud,
            i * 0.035 * Math.random() * 3,
            'triangle',
          )
      else if (kind === 'bad') {
        tone(220, 0.16, 0.12 * loud, 0, 'triangle')
        tone(165, 0.24, 0.12 * loud, 0.12, 'triangle')
      } else
        (kind === 'good' ? [660, 880] : [523, 659, 784, 1047]).forEach((pitch, i) =>
          tone(pitch, 0.22, 0.2 * loud, i * 0.09, 'triangle'),
        )
    },
    apply(next: ArcadeSettings) {
      settings = next
      level()
      if (music && settings.music === 0) music.pause()
    },
    /** The music of the room somebody is in; empty for none. */
    setMusic(url: string) {
      if (url === musicUrl) return
      musicUrl = url
      music?.pause()
      music = null
      if (!url) return
      music = new Audio(url)
      music.loop = true
      music.volume = settings.music
      if (context && !quiet && settings.music > 0) void music.play().catch(() => {})
    },
    /** A short sound of somebody's own, once. */
    play(url: string) {
      if (quiet || settings.ambience === 0) return
      const once = new Audio(url)
      once.volume = Math.min(1, settings.ambience * 1.6)
      void once.play().catch(() => {})
    },
    coin() {
      tone(1320, 0.12, 0.25, 0, 'triangle')
      tone(1980, 0.35, 0.2, 0.07, 'triangle')
    },
    walked(metres: number) {
      walked += metres
      if (walked < 0.72 || !context || !master || !noise) return
      walked = 0
      foot = -foot
      const step = context.createBufferSource()
      step.buffer = noise
      const filter = context.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.value = 170 + Math.random() * 60
      const gain = context.createGain()
      gain.gain.setValueAtTime(1.3, context.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.12)
      const side = context.createStereoPanner()
      side.pan.value = foot * 0.2
      step.connect(filter).connect(gain).connect(side).connect(master)
      step.start(0, Math.random() * 3, 0.14)
    },
    /** Something lands, or a cartridge goes in. */
    thud(loud: number) {
      tone(95 + Math.random() * 40, 0.12, 0.35 * loud, 0, 'triangle')
      tone(48, 0.16, 0.3 * loud)
    },
    /** Machines somewhere in the hall make themselves heard now and then. */
    tick(time: number, playing: boolean) {
      if (time < nextBlip) return
      nextBlip = time + 1400 + Math.random() * 4200
      if (playing || !context || settings.ambience === 0) return
      const scale = [0, 3, 5, 7, 10, 12]
      const base = 330 * 2 ** (Math.floor(Math.random() * 3) / 2)
      for (let i = 0; i < 3 + Math.random() * 4; i++)
        tone(base * 2 ** (scale[Math.floor(Math.random() * 6)] / 12), 0.09, 0.012, i * 0.1)
    },
    pause(value: boolean) {
      quiet = value
      if (value) {
        music?.pause()
        void context?.suspend()
      } else if (context) wake()
    },
    dispose() {
      music?.pause()
      music = null
      void context?.close().catch(() => {})
      context = null
    },
  }
}
export type RoomSound = ReturnType<typeof createRoomSound>
