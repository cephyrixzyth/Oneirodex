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

  return {
    wake,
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
