import type { DenThingView, DenView } from './den'
import { THINGS } from './things'

/** What a thing is called: its game first, then what it is. */
export function thingName(
  { kind, platform, game }: Pick<DenThingView, 'kind' | 'platform' | 'game'>,
  systems: Record<string, string> = {},
) {
  const system = systems[platform] || platform.replace(/_/g, ' ')
  const what = kind === 'console' || kind === 'handheld' ? system : THINGS[kind].label
  if (kind === 'shelf') return `${what}, ${system}`
  return game ? `${what}: ${game.name}` : what
}

/** How a living room works, in two lines. */
export function denLine(den: DenView, inVr: boolean): string[] {
  if (den.note) return [den.note]
  if (den.wiring) return ['Choose the TV the console should be plugged into.']
  if (den.moving) return ['Choose a new place for it.']
  return inVr
    ? [
        'Squeeze the grip to take a thing, let go to drop or throw it.',
        'Put a game into its console, then point at the TV to play.',
      ]
    : [
        'Click a game on a shelf, then the console, to put it in. Click the TV to play.',
        'Click a thing to pick it up, and a place to put it down. Esc leaves a game.',
      ]
}
