import type { ArcadeView } from './arcadeScene'
import { denLine } from './den/names'

/** Before the arcade is there. */
export const NOBODY: ArcadeView = {
  room: -1,
  at: -1,
  game: null,
  games: 0,
  choice: 0,
  machine: null,
  message: '',
  core: '',
  cores: [],
  inVr: false,
  moving: false,
  den: null,
  aiming: false,
  play: null,
  friend: null,
  said: '',
  guest: null,
  light: false,
  real: false,
}

/** What the machine at hand is doing, in a sentence. */
export function machineLine(view: ArcadeView) {
  if (view.said && !view.machine) return view.said
  if (view.guest === 'soon') return 'You are next. The guest finishes their game first.'
  if (view.guest) return 'A guest plays here. Insert a coin to take over.'
  if (view.moving) return 'Choose a new spot for the cabinet. Esc stops.'
  if (view.play) {
    const { name, note, help, running, score, time } = view.play
    if (!running) return `${name}. ${note || help} ${note ? 'Click it to play again.' : ''}`.trim()
    return `${name}: ${score}${time === null ? '' : `, ${time} seconds left`}. ${note} ${help}`
  }
  if (view.friend) {
    const { name, as } = view.friend
    if (!view.game) return `${name} plays here.`
    if (as !== null)
      return `Playing ${view.game.name} with ${name}, ${as ? 'as player two' : 'in their place'}.`
    return view.machine
      ? `Watching ${name} play ${view.game.name}. ${view.message}`.trim()
      : `${name} plays ${view.game.name} here. Watch, or ask to join in.`
  }
  if (view.den && !view.machine) return denLine(view.den, view.inVr).join(' ')
  if (!view.game) return 'Walk up to a cabinet, or choose a room and a game below.'
  const { name } = view.game
  if (!view.machine) return `${name}. Insert a coin to play.`
  if (view.machine === 'loading') return `${name} is starting. ${view.message}`.trim()
  if (view.machine === 'failed') return `${name} did not start. ${view.message}`.trim()
  if (view.machine === 'time-up') return 'Your play time is up. The game is paused.'
  return view.aiming
    ? `Playing ${name}. Point at the screen to shoot. The right button, or a shot beside the screen, reloads.`
    : `Playing ${name}.`
}
