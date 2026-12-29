import type { ArcadeGame, ArcadeThing } from '../../api/arcade'
import { THING_KINDS } from '../../api/arcade'

/** Somewhere in the arcade: a room by its key, and a place in it. */
export interface Pose {
  key: string
  /** The head, from the middle of the room, and how it is turned. */
  at: [number, number, number]
  turn: [number, number, number, number]
  /** The hands, in a headset. */
  hands: [number, number, number][]
}
/** The machine a friend plays: a cabinet by its spot, or a console by its id. */
export interface Playing {
  key: string
  spot: number | null
  thing: string | null
  /** Missing when this member may not see the game. */
  game: ArcadeGame | null
}
/** 0 takes the place of the one who plays, 1 is player two. */
export type Along = 0 | 1

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 10_000
const isRow = (value: unknown, length: number): value is number[] =>
  Array.isArray(value) && value.length === length && value.every(isNumber)
const isText = (value: unknown, most: number): value is string =>
  typeof value === 'string' && value.length <= most

const round = (value: number) => Math.round(value * 1000) / 1000
export const packPose = ({ key, at, turn, hands }: Pose) => ({
  t: 'at',
  key,
  at: at.map(round),
  turn: turn.map(round),
  hands: hands.map((hand) => hand.map(round)),
})

/** What comes from another browser is checked before anything is done with it. */
export function readPose(raw: Record<string, unknown>): Pose | null {
  const { key, at, turn, hands } = raw
  if (!isText(key, 300) || !isRow(at, 3) || !isRow(turn, 4)) return null
  if (Math.hypot(...turn) < 0.5) return null
  const held = Array.isArray(hands) ? hands.slice(0, 2).filter((hand) => isRow(hand, 3)) : []
  return { key, at, turn, hands: held } as Pose
}

function readGame(raw: unknown): ArcadeGame | null {
  const { uuid, name, platform } = (raw || {}) as Record<string, unknown>
  return isText(uuid, 60) && isText(name, 300) && isText(platform, 40)
    ? { uuid, name, platform, cover_url: null }
    : null
}
export function readPlaying(raw: unknown): Playing | null {
  if (!raw || typeof raw !== 'object') return null
  const { key, spot, thing, game } = raw as Record<string, unknown>
  if (!isText(key, 300)) return null
  return {
    key,
    spot: isNumber(spot) ? spot : null,
    thing: isText(thing, 40) ? thing : null,
    game: readGame(game),
  }
}
export function readAlong(raw: unknown): Along | null {
  return raw === 0 || raw === 1 ? raw : null
}

/** The things of a living room. One bad thing and the lot is left alone. */
export function readThings(raw: unknown): ArcadeThing[] | null {
  if (!Array.isArray(raw) || raw.length > 400) return null
  const good = raw.every((thing) => {
    if (!thing || typeof thing !== 'object') return false
    const { id, kind, at, turn, game } = thing as Record<string, unknown>
    return (
      isText(id, 40) &&
      (THING_KINDS as readonly unknown[]).includes(kind) &&
      isRow(at, 3) &&
      isRow(turn, 4) &&
      (game === undefined || readGame(game) !== null)
    )
  })
  return good ? (raw as ArcadeThing[]) : null
}
