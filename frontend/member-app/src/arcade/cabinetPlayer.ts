import type { ArcadeGame } from '../api/arcade'

/** What cabinet.html puts on its window. */
export interface CabinetPage {
  state: 'loading' | 'running' | 'time-up' | 'failed'
  message: string
  core: string
  cores: string[]
  pump(time: number): void
  canvas(): HTMLCanvasElement | null
  aspect(): number
  sound(): MediaStreamTrack | null
  press(player: number, button: number, value: number): void
  aim(x: number, y: number, down: number): void
  volume(value: number): void
  pause(paused: boolean): void
  wake(): void
  leave(): Promise<unknown>
}

export type PlayerState = CabinetPage['state']

/** A machine that is on, whatever runs inside it. */
export interface CabinetPlayer {
  game: ArcadeGame
  state(): PlayerState
  message(): string
  core(): string
  cores(): string[]
  pump(time: number): void
  canvas(): HTMLCanvasElement | null
  press(player: number, button: number, value: number): void
  /** How many light guns this machine follows; 0 without one. */
  guns: number
  /** Set when it runs at a friend's; `as` is the place this member plays, or null for watching. */
  friend?: { seat: number; name: string; readonly as: 0 | 1 | null }
  /** A film or music: costs little, and goes on while a console runs. */
  light?: boolean
  /** What plays right now, for things that play more than one. */
  title?(): string
  /** The next tape scene, channel or song. */
  skip?(step: number): void
  /** The sound it makes, once more, for friends. */
  sound?(): MediaStreamTrack | null
  /**
   * Where a gun points, from 0 to 1 over the picture (outside is beside the
   * screen), and what it presses: 0 nothing, 1 trigger, 2 second button, 3 start.
   */
  aim?(player: number, x: number, y: number, down: number): void
  volume(value: number): void
  pause(paused: boolean): void
  /** Browsers start sound only after a click or a key; call it from one. */
  wake(): void
  /** Keeps the player's place, then shuts the machine down. */
  close(): Promise<void>
}

const HEIGHT = 480

/**
 * One game running in a hidden frame of this same site. The room pumps its
 * frames and copies its picture; `canvas()` is null until there is a picture.
 */
export function openCabinet(
  game: ArcadeGame,
  options: { volume: number; keepPlace: boolean; core?: string; gun?: string },
): CabinetPlayer {
  const frame = document.createElement('iframe')
  const query = new URLSearchParams({ guid: game.uuid, volume: String(options.volume) })
  if (!options.keepPlace) query.set('keep', '0')
  if (options.core) query.set('core', options.core)
  if (options.gun) query.set('gun', options.gun)
  frame.src = `/static/vendor/emulatorjs/cabinet.html?${query}`
  frame.title = `${game.name} (shown on the cabinet)`
  frame.allow = 'autoplay'
  frame.tabIndex = -1
  frame.setAttribute('aria-hidden', 'true')
  frame.className = 'od-arcade__machine'
  let width = 0
  function resize(aspect: number) {
    const ratio = window.devicePixelRatio || 1
    const next = Math.round(HEIGHT * Math.min(2, Math.max(0.5, aspect)))
    if (next === width) return
    width = next
    // The engine draws at the frame's size, times the screen's pixel ratio.
    frame.style.width = `${next / ratio}px`
    frame.style.height = `${HEIGHT / ratio}px`
  }
  resize(4 / 3)
  document.body.append(frame)

  let closed = false
  let measured = false
  const page = () =>
    closed
      ? undefined
      : (frame.contentWindow as (Window & { odCabinet?: CabinetPage }) | null)?.odCabinet
  return {
    game,
    state: (): PlayerState => page()?.state || 'loading',
    message: () => page()?.message || '',
    core: () => page()?.core || '',
    cores: () => page()?.cores || [],
    pump(time: number) {
      const cabinet = page()
      if (!cabinet) return
      cabinet.pump(time)
      if (!measured && cabinet.state === 'running') {
        const aspect = cabinet.aspect()
        if (aspect) {
          measured = true
          resize(aspect)
        }
      }
    },
    canvas: () => page()?.canvas() || null,
    sound: () => page()?.sound() || null,
    press: (player: number, button: number, value: number) => page()?.press(player, button, value),
    // The engines know one gun, whoever holds it.
    guns: options.gun ? 1 : 0,
    aim: (_player: number, x: number, y: number, down: number) => page()?.aim(x, y, down),
    volume: (value: number) => page()?.volume(value),
    pause: (paused: boolean) => page()?.pause(paused),
    wake: () => page()?.wake(),
    async close() {
      const leaving = page()?.leave()
      await Promise.resolve(leaving).catch(() => {})
      closed = true
      frame.remove()
    },
  }
}
