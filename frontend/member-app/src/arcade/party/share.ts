import type { CabinetPlayer } from '../cabinetPlayer'

/** Lines of the picture friends get: sharp enough for old games, and light. */
const LINES = 480
const FRAME_MS = 1000 / 30

interface Generator extends MediaStreamTrack {
  writable: WritableStream<VideoFrame>
}
type GeneratorClass = new (options: { kind: 'video' }) => Generator

/**
 * The picture and the sound of the game that runs here, for the others.
 *
 * In a headset the browser stops drawing the page, and with it the usual way
 * to film a canvas. Where the browser can take single frames, it gets those.
 */
export function createShare() {
  let player: CabinetPlayer | null = null
  let sound: MediaStreamTrack | null = null
  let track: MediaStreamTrack | null = null
  let writer: WritableStreamDefaultWriter<VideoFrame> | null = null
  let last = 0
  let waiting = false
  let canvas: HTMLCanvasElement | null = null
  let context: CanvasRenderingContext2D | null = null

  function openTrack() {
    if (track) return
    const Class = (window as unknown as { MediaStreamTrackGenerator?: GeneratorClass })
      .MediaStreamTrackGenerator
    if (Class && typeof VideoFrame !== 'undefined') {
      const made = new Class({ kind: 'video' })
      writer = made.writable.getWriter()
      track = made
    } else track = canvas?.captureStream?.(30).getVideoTracks()[0] || null
    if (track) track.contentHint = 'motion'
  }
  function stop() {
    void writer?.close().catch(() => {})
    writer = null
    waiting = false
    track?.stop()
    track = null
    sound?.stop()
    sound = null
  }
  return {
    get picture() {
      return track
    },
    get sound() {
      return sound
    },
    /** `next` is the machine that runs here, or null. */
    tick(next: CabinetPlayer | null, now: number) {
      if (next !== player) {
        stop()
        player = next
      }
      if (!player || player.state() !== 'running' || now - last < FRAME_MS * 0.9) return
      const picture = player.canvas()
      if (!picture?.width) return
      canvas ||= document.createElement('canvas')
      context ||= canvas.getContext('2d', { alpha: false })
      if (!context) return
      last = now
      const height = Math.min(LINES, picture.height)
      // Video wants even sizes.
      const width = Math.round((picture.width / picture.height) * height * 0.5) * 2
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      context.drawImage(picture, 0, 0, width, height)
      openTrack()
      // The next song or film brings a new one.
      if (sound?.readyState === 'ended') sound = null
      sound ||= player.sound?.() || null
      if (!writer || waiting) return
      waiting = true
      const frame = new VideoFrame(canvas, { timestamp: Math.round(now * 1000) })
      writer.write(frame).then(
        () => (waiting = false),
        () => frame.close(),
      )
    },
    dispose: stop,
  }
}
export type Share = ReturnType<typeof createShare>
