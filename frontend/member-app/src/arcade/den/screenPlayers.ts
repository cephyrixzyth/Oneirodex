import type { ArcadeChannel, ArcadeGame } from '../../api/arcade'
import type { CabinetPlayer, PlayerState } from '../cabinetPlayer'
import { PAD } from '../pads'

/** Lines of a film in the room: a TV is never larger than that to the eye, and friends get it too. */
const LINES = 720
const STATIC_MS = 450

/** Something that is not a game of the library, as the machines know games. */
export const ownContent = (id: string, name: string): ArcadeGame => ({
  uuid: `own:${id}`.slice(0, 36),
  name,
  platform: '',
  cover_url: null,
})

type Filmed = HTMLMediaElement & {
  captureStream?: () => MediaStream
  mozCaptureStream?: () => MediaStream
}
const streams = new WeakMap<HTMLMediaElement, MediaStream>()
/** The sound of a film or a song once more, to send it to friends. */
export function soundOf(media: Filmed): MediaStreamTrack | null {
  try {
    const stream = streams.get(media) || media.captureStream?.() || media.mozCaptureStream?.()
    if (!stream) return null
    streams.set(media, stream)
    // A copy, because whoever sends it also ends it.
    return (
      stream
        .getAudioTracks()
        .find((track) => track.readyState === 'live')
        ?.clone() || null
    )
  } catch {
    // Nothing has come from the server yet.
    return null
  }
}

/** What is on at this moment on a channel that never stops: which clip, and how far into it. */
export function onAir(lengths: number[], now: number): { index: number; at: number } | null {
  const all = lengths.reduce((sum, length) => sum + length, 0)
  if (!(all > 0)) return null
  let at = now % all
  for (let index = 0; index < lengths.length; index++) {
    if (at < lengths[index]) return { index, at }
    at -= lengths[index]
  }
  return { index: 0, at: 0 }
}

function noise(context: CanvasRenderingContext2D, now: number) {
  const { width, height } = context.canvas
  const size = 8
  let seed = Math.floor(now) % 99991
  for (let y = 0; y < height; y += size)
    for (let x = 0; x < width; x += size) {
      seed = (seed * 16807 + 7) % 2147483647
      const grey = seed % 190
      context.fillStyle = `rgb(${grey} ${grey} ${grey + 12})`
      context.fillRect(x, y, size, size)
    }
}
export const clock = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** A film element drawn into a canvas, with subtitles and a line of text over it. */
function createProjector() {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', { alpha: false })
  const video = document.createElement('video')
  video.playsInline = true
  video.preload = 'auto'
  // Silent until the room has said how far away the ears are.
  video.volume = 0
  let words: TextTrack | null = null
  let told = ''
  let toldUntil = 0
  return {
    canvas,
    context,
    video,
    say(text: string, now = performance.now()) {
      told = text
      toldUntil = now + 2600
    },
    subtitles(url: string | null) {
      video.replaceChildren()
      words = null
      if (!url) return
      const track = document.createElement('track')
      track.kind = 'subtitles'
      track.src = url
      video.append(track)
      // Hidden still loads them: the page draws them itself, into the picture.
      track.track.mode = 'hidden'
      words = track.track
    },
    get speaks() {
      return Boolean(words)
    },
    showWords(on: boolean) {
      if (words) words.mode = on ? 'hidden' : 'disabled'
    },
    draw(now: number, quiet: boolean) {
      if (!context) return
      if (!video.videoWidth) return
      const height = Math.min(LINES, video.videoHeight)
      const width = Math.round((video.videoWidth * height) / video.videoHeight)
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      if (quiet) noise(context, now)
      else context.drawImage(video, 0, 0, width, height)
      const lines = quiet
        ? []
        : [...(words?.activeCues || [])]
            .map((cue) => (cue as VTTCue).text.replace(/<[^>]*>/g, ''))
            .join('\n')
            .split('\n')
            .filter(Boolean)
      const size = Math.round(height / 17)
      context.textAlign = 'center'
      context.textBaseline = 'alphabetic'
      context.lineJoin = 'round'
      context.lineWidth = size / 5
      context.strokeStyle = '#000'
      context.fillStyle = '#fff'
      context.font = `600 ${size}px system-ui, sans-serif`
      lines.forEach((line, i) => {
        const y = height - size * (0.7 + (lines.length - 1 - i) * 1.2)
        context.strokeText(line, width / 2, y, width - 20)
        context.fillText(line, width / 2, y, width - 20)
      })
      if (now < toldUntil) {
        context.textAlign = 'left'
        context.font = `700 ${size}px ui-monospace, monospace`
        context.fillStyle = '#7dff8f'
        context.strokeText(told, size, size * 1.7, width - size * 2)
        context.fillText(told, size, size * 1.7, width - size * 2)
      }
    },
    close() {
      video.pause()
      video.removeAttribute('src')
      video.replaceChildren()
      video.load()
    },
  }
}

interface Base {
  game: ArcadeGame
  projector: ReturnType<typeof createProjector>
  state: () => PlayerState
  message: () => string
}
function player(
  { game, projector, state, message }: Base,
  more: Partial<CabinetPlayer>,
): CabinetPlayer {
  const { video, canvas } = projector
  let paused = false
  return {
    game,
    state,
    message,
    core: () => '',
    cores: () => [],
    pump: (now) => projector.draw(now, false),
    canvas: () => (canvas.width && video.videoWidth ? canvas : null),
    press: () => {},
    guns: 0,
    light: true,
    sound: () => soundOf(video),
    volume(value) {
      video.volume = Math.min(1, Math.max(0, value))
    },
    // Only when the page itself goes to sleep.
    pause(value) {
      if (value === paused) return
      paused = value
      if (value) video.pause()
      else void video.play().catch(() => {})
    },
    wake() {
      if (video.muted) video.muted = false
      if (!paused && video.paused && video.dataset.held !== '1') void video.play().catch(() => {})
    },
    async close() {
      projector.close()
    },
    ...more,
  }
}
/** Browsers refuse sound before the first click; the picture may start without it. */
function start(video: HTMLVideoElement) {
  void video.play().catch((error: Error) => {
    if (error.name !== 'NotAllowedError') return
    video.muted = true
    void video.play().catch(() => {})
  })
}

/** A tape: any clip of the member's, with subtitles. It stops where it was taken out. */
export function openFilm(film: {
  id: string
  title: string
  url: string
  words?: string
  keepPlace: boolean
}): CabinetPlayer {
  const projector = createProjector()
  const { video } = projector
  const key = `od-arcade-tape ${film.id}`
  let failed = false
  let showing = true
  video.src = film.url
  projector.subtitles(film.words || null)
  video.addEventListener('error', () => (failed = true))
  video.addEventListener(
    'loadedmetadata',
    () => {
      let at = 0
      try {
        at = film.keepPlace ? Number(localStorage.getItem(key)) || 0 : 0
      } catch {
        // Private browsing: it starts at the beginning.
      }
      if (at > 5 && at < video.duration - 10) video.currentTime = at
      projector.say(`PLAY ${clock(at)}`)
    },
    { once: true },
  )
  start(video)
  const keep = () => {
    if (!film.keepPlace || !video.duration) return
    try {
      const at = video.ended || video.currentTime > video.duration - 10 ? 0 : video.currentTime
      localStorage.setItem(key, String(Math.floor(at)))
    } catch {
      // The same: nothing is kept.
    }
  }
  const jump = (seconds: number) => {
    video.currentTime = Math.max(
      0,
      Math.min((video.duration || 0) - 0.2, video.currentTime + seconds),
    )
    projector.say(`${seconds < 0 ? '◀◀' : '▶▶'} ${clock(video.currentTime)}`)
  }
  const toggle = () => {
    if (video.paused) {
      delete video.dataset.held
      if (video.ended) video.currentTime = 0
      start(video)
      projector.say('PLAY')
    } else {
      video.dataset.held = '1'
      video.pause()
      projector.say(`PAUSE ${clock(video.currentTime)}`)
      keep()
    }
  }
  return player(
    {
      game: ownContent(`tape:${film.id}`, film.title),
      projector,
      state: () => (failed ? 'failed' : video.readyState >= 2 ? 'running' : 'loading'),
      message: () => (failed ? 'This browser cannot play that clip. MP4 with H.264 works.' : ''),
    },
    {
      title: () =>
        `${film.title}, ${clock(video.currentTime)} of ${clock(video.duration || 0)}${video.paused ? ', paused' : ''}`,
      skip: (step) => jump(step * 30),
      press(_player, button, value) {
        if (!value) return
        if (button === PAD.A || button === PAD.B || button === PAD.START) toggle()
        else if (button === PAD.LEFT) jump(-10)
        else if (button === PAD.RIGHT) jump(10)
        else if (button === PAD.L) jump(-60)
        else if (button === PAD.R) jump(60)
        else if ((button === PAD.X || button === PAD.Y) && projector.speaks) {
          showing = !showing
          projector.showWords(showing)
          projector.say(showing ? 'SUBTITLES ON' : 'SUBTITLES OFF')
        }
      },
      async close() {
        keep()
        projector.close()
      },
    },
  )
}

async function lengthOf(url: string) {
  return new Promise<number>((resolve) => {
    const probe = document.createElement('video')
    const done = (length: number) => {
      window.clearTimeout(timer)
      probe.removeAttribute('src')
      probe.load()
      resolve(length)
    }
    const timer = window.setTimeout(() => done(0), 8000)
    probe.preload = 'metadata'
    probe.muted = true
    probe.onloadedmetadata = () => done(Number.isFinite(probe.duration) ? probe.duration : 0)
    probe.onerror = () => done(0)
    probe.src = url
  })
}
const MOST_CLIPS = 24

/** A TV without a console: channels that go on by the clock, whether somebody watches or not. */
export function openChannels(
  channels: ArcadeChannel[],
  first: number,
  onChange: (channel: number) => void,
): CabinetPlayer {
  const projector = createProjector()
  const { video } = projector
  let index = 0
  let clips: ArcadeChannel['clips'] = []
  let lengths: number[] = []
  let playing = -1
  let until = 0
  let gone = false
  let broken = false
  let round = 0
  function show(offset: boolean) {
    const now = onAir(lengths, Date.now() / 1000)
    if (!now) {
      broken = true
      return
    }
    playing = now.index
    until = performance.now() + STATIC_MS
    video.src = clips[playing].url
    if (offset)
      video.addEventListener(
        'loadedmetadata',
        () => {
          // Closed again in the meantime, or a shorter clip than it said.
          if (now.at < (video.duration || 0) - 1) video.currentTime = now.at
        },
        { once: true },
      )
    start(video)
  }
  async function tune(to: number, tell: boolean) {
    index = ((to % channels.length) + channels.length) % channels.length
    const mine = ++round
    broken = false
    until = Infinity
    clips = channels[index].clips.slice(0, MOST_CLIPS)
    if (tell) onChange(index + 1)
    projector.say(`${String(index + 1).padStart(2, '0')} ${channels[index].name}`)
    const found = await Promise.all(clips.map(({ url }) => lengthOf(url)))
    if (gone || mine !== round) return
    lengths = found
    show(true)
  }
  video.addEventListener('ended', () => !gone && show(true))
  video.addEventListener('error', () => {
    if (gone || playing < 0 || !video.getAttribute('src')) return
    lengths[playing] = 0
    show(true)
  })
  void tune(first - 1, false)
  const game = ownContent('channel', 'TV')
  return player(
    {
      game,
      projector,
      state: () => (broken ? 'failed' : video.videoWidth ? 'running' : 'loading'),
      message: () => (broken ? 'Nothing on this channel can be shown.' : ''),
    },
    {
      pump: (now) => projector.draw(now, now < until || video.readyState < 2),
      title: () => `Channel ${index + 1}, ${channels[index].name}: ${clips[playing]?.title || ''}`,
      skip: (step) => void tune(index + step, true),
      press(_player, button, value) {
        if (!value) return
        if (button === PAD.UP || button === PAD.RIGHT || button === PAD.A)
          void tune(index + 1, true)
        else if (button === PAD.DOWN || button === PAD.LEFT || button === PAD.B)
          void tune(index - 1, true)
      },
      async close() {
        gone = true
        projector.close()
      },
    },
  )
}

/** A window or the whole screen of this PC, on a TV. */
export function openWindow(stream: MediaStream, onEnd: () => void): CabinetPlayer {
  const projector = createProjector()
  const { video } = projector
  video.srcObject = stream
  // It sounds on the PC already.
  video.muted = true
  void video.play().catch(() => {})
  const [picture] = stream.getVideoTracks()
  picture?.addEventListener('ended', onEnd)
  return player(
    {
      game: ownContent('window', 'A window of this PC'),
      projector,
      state: () => (video.videoWidth ? 'running' : 'loading'),
      message: () => '',
    },
    {
      wake() {},
      volume() {},
      sound: () => stream.getAudioTracks()[0]?.clone() || null,
      async close() {
        picture?.removeEventListener('ended', onEnd)
        stream.getTracks().forEach((track) => track.stop())
        video.srcObject = null
      },
    },
  )
}
