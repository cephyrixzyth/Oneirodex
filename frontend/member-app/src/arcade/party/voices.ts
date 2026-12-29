/** Where something is in the arcade, and which way it looks. */
export interface Placed {
  x: number
  y: number
  z: number
}
interface Voice {
  track: MediaStreamTrack
  /** Chrome only lets a sound from afar through while an element holds it. */
  holder: HTMLAudioElement
  source: MediaStreamAudioSourceNode
  gain: GainNode
  panner: PannerNode
  meter: AnalyserNode
}

/** Voices and game sounds that come from where people and machines stand. */
export function createVoices(first: { voices: number; volume: number }) {
  let levels = first
  let context: AudioContext | null = null
  const sounding = new Map<string, Voice>()
  const samples = new Float32Array(256)

  function wake() {
    if (typeof AudioContext === 'undefined') return
    context ||= new AudioContext()
    if (context.state === 'suspended') void context.resume()
    for (const { holder } of sounding.values())
      if (holder.paused) void holder.play().catch(() => {})
  }
  function drop(key: string) {
    const voice = sounding.get(key)
    if (!voice) return
    sounding.delete(key)
    voice.source.disconnect()
    voice.gain.disconnect()
    voice.panner.disconnect()
    voice.holder.srcObject = null
  }
  return {
    wake,
    apply(next: { voices: number; volume: number }) {
      levels = next
    },
    /** `key` is a seat with what it sends, such as "12 voice". */
    set(key: string, track: MediaStreamTrack | null) {
      if (sounding.get(key)?.track === track) return
      drop(key)
      if (!track) return
      wake()
      if (!context) return
      const stream = new MediaStream([track])
      const holder = new Audio()
      holder.muted = true
      holder.srcObject = stream
      void holder.play().catch(() => {})
      const source = context.createMediaStreamSource(stream)
      const gain = context.createGain()
      gain.gain.value = 0
      const panner = context.createPanner()
      panner.panningModel = 'HRTF'
      panner.distanceModel = 'inverse'
      panner.refDistance = 1.4
      panner.rolloffFactor = 1.1
      const meter = context.createAnalyser()
      meter.fftSize = 256
      source.connect(meter)
      source.connect(gain).connect(panner).connect(context.destination)
      sounding.set(key, { track, holder, source, gain, panner, meter })
    },
    /**
     * Puts a sound somewhere, as loud as `loud`. Without a place it is heard
     * softly from all around: that person is in another part of the building.
     */
    place(key: string, at: Placed | null, loud: number, ears: Placed) {
      const voice = sounding.get(key)
      if (!voice || !context) return
      const level = key.endsWith('voice') ? levels.voices : levels.volume
      voice.gain.gain.setTargetAtTime(loud * level * (at ? 1 : 0.25), context.currentTime, 0.05)
      const { x, y, z } = at || ears
      voice.panner.positionX.value = x
      voice.panner.positionY.value = y
      voice.panner.positionZ.value = z
    },
    listen({ x, y, z }: Placed, ahead: Placed) {
      if (!context) return
      const { listener } = context
      if (listener.positionX) {
        listener.positionX.value = x
        listener.positionY.value = y
        listener.positionZ.value = z
        listener.forwardX.value = ahead.x
        listener.forwardY.value = ahead.y
        listener.forwardZ.value = ahead.z
      } else {
        // Firefox has only the old way.
        listener.setPosition(x, y, z)
        listener.setOrientation(ahead.x, ahead.y, ahead.z, 0, 1, 0)
      }
    },
    /** From 0 to 1, how loud somebody talks right now. */
    level(key: string) {
      const voice = sounding.get(key)
      if (!voice) return 0
      voice.meter.getFloatTimeDomainData(samples)
      let sum = 0
      for (const value of samples) sum += value * value
      return Math.min(1, Math.sqrt(sum / samples.length) * 8)
    },
    dispose() {
      for (const key of [...sounding.keys()]) drop(key)
      void context?.close().catch(() => {})
      context = null
    },
  }
}
export type Voices = ReturnType<typeof createVoices>
