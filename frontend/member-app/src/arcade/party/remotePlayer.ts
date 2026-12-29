import type { ArcadeGame } from '../../api/arcade'
import type { CabinetPlayer } from '../cabinetPlayer'
import type { Along } from './messages'

/** The picture of a friend's game, drawn from what their browser sends. */
export function createPicture() {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.autoplay = true
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 0
  const context = canvas.getContext('2d', { alpha: false })
  let track: MediaStreamTrack | null = null
  let drawn = -1
  return {
    canvas,
    set(next: MediaStreamTrack | null) {
      if (track === next) return
      track = next
      video.srcObject = next ? new MediaStream([next]) : null
      if (next) void video.play().catch(() => {})
    },
    /** Once a frame, however many machines show it. */
    draw(now: number) {
      if (!track || drawn === now || !video.videoWidth || !context) return
      drawn = now
      if (video.paused) void video.play().catch(() => {})
      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
      }
      context.drawImage(video, 0, 0)
    },
    /** Nobody plays any more: the next game starts with an empty screen. */
    clear() {
      canvas.width = canvas.height = 0
    },
  }
}
export type FriendPicture = ReturnType<typeof createPicture>

/** A machine that runs at a friend's: it is watched here, and played along with if they agree. */
export function openRemote(options: {
  seat: number
  name: string
  game: ArcadeGame
  picture: FriendPicture
  /** Null while only watching. */
  as: () => Along | null
  press: (button: number, value: number) => void
  close?: () => void
}): CabinetPlayer {
  const { picture } = options
  const ready = () => picture.canvas.width > 0
  return {
    game: options.game,
    friend: {
      seat: options.seat,
      name: options.name,
      get as() {
        return options.as()
      },
    },
    state: () => (ready() ? 'running' : 'loading'),
    message: () => (ready() ? '' : 'Waiting for the picture.'),
    core: () => '',
    cores: () => [],
    pump: (time) => picture.draw(time),
    canvas: () => (ready() ? picture.canvas : null),
    press(player, button, value) {
      if (player === 0 && options.as() !== null) options.press(button, value)
    },
    guns: 0,
    volume() {},
    pause() {},
    wake() {},
    close() {
      options.close?.()
      return Promise.resolve()
    },
  }
}
