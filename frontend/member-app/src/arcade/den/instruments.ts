import type { CabinetPlayer } from '../cabinetPlayer'
import { PAD } from '../pads'
import { ownContent } from './screenPlayers'

export const CHORDS = [
  { name: 'C', notes: [48, 52, 55, 60, 64] },
  { name: 'G', notes: [43, 47, 50, 55, 59, 67] },
  { name: 'Am', notes: [45, 52, 57, 60, 64] },
  { name: 'F', notes: [41, 48, 53, 57, 60, 65] },
  { name: 'D', notes: [50, 57, 62, 66] },
  { name: 'Em', notes: [40, 47, 52, 55, 59, 64] },
] as const
export const DRUMS = ['Kick', 'Snare', 'Hat', 'Clap'] as const
export const STEPS = 16
export type Beat = [number, number, number, number]
export const FIRST_BEAT: Beat = [0b0000010100010001, 0b0001000000010000, 0b0101010101010101, 0]
export const hasStep = (notes: Beat, drum: number, step: number) =>
  Boolean((notes[drum] >> step) & 1)
export const withStep = (notes: Beat, drum: number, step: number): Beat =>
  notes.map((bits, i) => (i === drum ? bits ^ (1 << step) : bits)) as Beat

let context: AudioContext | null = null
function audio() {
  if (typeof AudioContext === 'undefined') return null
  context ||= new AudioContext()
  if (context.state === 'suspended') void context.resume()
  return context
}
const plucks = new Map<number, AudioBuffer>()
/** A plucked string: a burst of noise that goes round and round, and gets duller each time. */
function string(on: AudioContext, note: number) {
  let buffer = plucks.get(note)
  if (buffer) return buffer
  const rate = on.sampleRate
  const period = Math.round(rate / (440 * 2 ** ((note - 69) / 12)))
  buffer = on.createBuffer(1, Math.round(rate * 2.2), rate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < period; i++) data[i] = Math.random() * 1.4 - 0.7
  for (let i = period; i < data.length; i++)
    data[i] = 0.4975 * (data[i - period] + data[i - period + 1])
  plucks.set(note, buffer)
  return buffer
}

/** Its own way out: to the ears here, and once more for friends. */
function createOutlet() {
  let gain: GainNode | null = null
  let copy: MediaStreamAudioDestinationNode | null = null
  let volume = 0.6
  return {
    to() {
      const on = audio()
      if (on && !gain) {
        gain = on.createGain()
        gain.gain.value = volume
        gain.connect(on.destination)
      }
      return on && gain ? { on, gain, copy } : null
    },
    volume(value: number) {
      volume = value
      if (gain && context) gain.gain.setTargetAtTime(value, context.currentTime, 0.05)
    },
    sound() {
      const on = audio()
      if (!on) return null
      copy ||= on.createMediaStreamDestination()
      return copy.stream.getAudioTracks()[0]?.clone() || null
    },
    close() {
      gain?.disconnect()
      gain = null
      copy = null
    },
  }
}
type Outlet = ReturnType<typeof createOutlet>
function send(node: AudioNode, outlet: Outlet) {
  const way = outlet.to()
  if (!way) return
  node.connect(way.gain)
  if (way.copy) node.connect(way.copy)
}

function drum(outlet: Outlet, which: number, at: number, loud: number) {
  const on = outlet.to()?.on
  if (!on) return
  const gain = on.createGain()
  const start = Math.max(on.currentTime, at)
  const fade = (length: number, level = loud) => {
    gain.gain.setValueAtTime(level, start)
    gain.gain.exponentialRampToValueAtTime(0.001, start + length)
  }
  send(gain, outlet)
  if (which === 0) {
    const wave = on.createOscillator()
    wave.frequency.setValueAtTime(150, start)
    wave.frequency.exponentialRampToValueAtTime(42, start + 0.13)
    fade(0.32)
    wave.connect(gain)
    wave.start(start)
    wave.stop(start + 0.34)
    return
  }
  const burst = on.createBufferSource()
  const length = [0, 0.18, 0.05, 0.16][which]
  const buffer = on.createBuffer(1, Math.ceil(on.sampleRate * length), on.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  burst.buffer = buffer
  const filter = on.createBiquadFilter()
  filter.type = which === 2 ? 'highpass' : 'bandpass'
  filter.frequency.value = [0, 1800, 7500, 1200][which]
  filter.Q.value = which === 3 ? 1.6 : 0.6
  if (which === 3) {
    // A few hands, not quite together.
    for (let i = 0; i < 3; i++) {
      gain.gain.setValueAtTime(loud, start + i * 0.012)
      gain.gain.exponentialRampToValueAtTime(0.05, start + i * 0.012 + 0.01)
    }
    gain.gain.setValueAtTime(loud * 0.8, start + 0.036)
    gain.gain.exponentialRampToValueAtTime(0.001, start + length)
  } else fade(length, loud * (which === 2 ? 0.5 : 0.9))
  burst.connect(filter).connect(gain)
  burst.start(start)
}

function card(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return { canvas, pen: canvas.getContext('2d', { alpha: false }) }
}
const rest = {
  state: () => 'running' as const,
  message: () => '',
  core: () => '',
  cores: () => [],
  guns: 0,
  light: true,
  pause() {},
}

export interface Guitar extends CabinetPlayer {
  strum(down?: boolean, loud?: number): void
}
export function openGuitar(): Guitar {
  const outlet = createOutlet()
  const { canvas, pen } = card(320, 180)
  let chord = 0
  let drawn = -1
  function strum(down = true, loud = 0.8) {
    const on = outlet.to()?.on
    if (!on) return
    const notes: number[] = [...CHORDS[chord].notes]
    if (!down) notes.reverse()
    notes.forEach((note, i) => {
      const source = on.createBufferSource()
      const gain = on.createGain()
      gain.gain.value = loud * 0.5
      source.buffer = string(on, note)
      source.connect(gain)
      send(gain, outlet)
      source.start(on.currentTime + i * 0.022)
    })
  }
  const pick = (index: number) => {
    chord = (index + CHORDS.length) % CHORDS.length
  }
  const order: number[] = [PAD.B, PAD.A, PAD.Y, PAD.X, PAD.L, PAD.R]
  return {
    ...rest,
    game: ownContent('guitar', 'Guitar'),
    title: () => `Chord ${CHORDS[chord].name}`,
    strum,
    pump() {
      if (!pen || drawn === chord) return
      drawn = chord
      pen.fillStyle = '#241812'
      pen.fillRect(0, 0, 320, 180)
      pen.fillStyle = '#ffc97a'
      pen.textAlign = 'center'
      pen.font = '700 90px system-ui, sans-serif'
      pen.fillText(CHORDS[chord].name, 160, 120)
    },
    canvas: () => (drawn < 0 ? null : canvas),
    press(_player, button, value) {
      if (!value) return
      const picked = order.indexOf(button)
      if (picked >= 0) {
        pick(picked)
        strum()
      } else if (button === PAD.LEFT || button === PAD.RIGHT)
        pick(chord + (button === PAD.LEFT ? -1 : 1))
      else if (button === PAD.UP || button === PAD.DOWN) strum(button === PAD.DOWN)
      else if (button === PAD.START) strum()
    },
    skip: (step) => pick(chord + step),
    volume: outlet.volume,
    sound: outlet.sound,
    wake: () => void outlet.to(),
    async close() {
      outlet.close()
    },
  }
}

export interface DrumMachine extends CabinetPlayer {
  hit(drum: number, loud?: number): void
  /** The pattern goes round. */
  readonly rolling: boolean
  roll(on: boolean): void
}
export function openDrums(beat: () => { notes: Beat; tempo: number }): DrumMachine {
  const outlet = createOutlet()
  const { canvas, pen } = card(320, 96)
  let rolling = false
  let step = 0
  let due = 0
  let drawn = ''
  const lit = [0, 0, 0, 0]
  function hit(which: number, loud = 0.9) {
    lit[which] = performance.now() + 120
    drum(outlet, which, 0, loud)
  }
  function roll(on: boolean) {
    rolling = on
    step = 0
    due = (outlet.to()?.on.currentTime || 0) + 0.05
  }
  return {
    ...rest,
    game: ownContent('drums', 'Drum machine'),
    title: () => (rolling ? `${beat().tempo} beats a minute` : 'Stopped'),
    hit,
    get rolling() {
      return rolling
    },
    roll,
    pump(now) {
      const { notes, tempo } = beat()
      const on = rolling ? outlet.to()?.on : null
      // A little ahead, so a slow frame does not make it stumble.
      if (on) {
        if (due < on.currentTime - 0.3) due = on.currentTime
        while (due < on.currentTime + 0.12) {
          for (let which = 0; which < 4; which++)
            if (hasStep(notes, which, step)) {
              drum(outlet, which, due, step % 4 ? 0.65 : 0.85)
              lit[which] = now + 90
            }
          due += 60 / tempo / 4
          step = (step + 1) % STEPS
        }
      }
      const at = rolling ? (step + STEPS - 1) % STEPS : -1
      const key = `${notes} ${at} ${lit.map((until) => until > now)}`
      if (!pen || key === drawn) return
      drawn = key
      pen.fillStyle = '#0b1016'
      pen.fillRect(0, 0, 320, 96)
      for (let which = 0; which < 4; which++)
        for (let i = 0; i < STEPS; i++) {
          pen.fillStyle = hasStep(notes, which, i)
            ? lit[which] > now && i === at
              ? '#ffffff'
              : ['#ff6b5c', '#ffb545', '#5fe0b0', '#7c86ff'][which]
            : i === at
              ? '#46566b'
              : i % 4
                ? '#1b2530'
                : '#263442'
          pen.fillRect(8 + i * 19, 8 + which * 21, 16, 17)
        }
    },
    canvas: () => (drawn ? canvas : null),
    press(_player, button, value) {
      if (!value) return
      const which = ([PAD.B, PAD.A, PAD.Y, PAD.X] as number[]).indexOf(button)
      if (which >= 0) hit(which)
      else if (button === PAD.START) roll(!rolling)
    },
    volume: outlet.volume,
    sound: outlet.sound,
    wake: () => void outlet.to(),
    async close() {
      rolling = false
      outlet.close()
    },
  }
}
