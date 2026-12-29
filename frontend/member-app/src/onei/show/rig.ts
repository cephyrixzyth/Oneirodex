/**
 * Onei's skeleton: where the body, the arms and the claw tips are for the
 * current pose. The routines use it to put things in a claw or on the shell,
 * and crab.ts draws from the same numbers, so what is held is really held.
 * Points are relative to where Onei stands.
 */
import { clamp, lerp } from './motion'
import type { Onei, Side } from './stage'

export type Point = [number, number]

/** From the wrist to where the two fingers meet. */
export const CLAW = 18
/** The body is drawn on the mark's 64-unit grid, a little larger. */
const BODY = 1.12
const CENTER: Point = [32, 40]
const REACH = 52

export interface BodyFrame {
  y: number
  tilt: number
  sx: number
  sy: number
}

export function bob(o: Onei): number {
  return Math.abs(Math.sin((o.stride / 17) * Math.PI * 2)) * 1.6 * o.pace
}

export function bodyFrame(o: Onei): BodyFrame {
  const stretch = clamp(1 + o.squash.value * 0.06, 0.8, 1.2)
  const breath = Math.sin(o.time * 1.7)
  return {
    y: -36 + o.crouch.value - bob(o) - breath * 0.45,
    // Leans into the walk, and rocks a little with each step.
    tilt:
      o.tilt.value + Math.sin(o.stride / 8.5) * 0.025 * o.pace + clamp(o.speed / 46, -1, 1) * 0.05,
    sx: BODY * (2 - stretch) * (1 - breath * 0.004),
    sy: BODY * stretch * (1 + breath * 0.01),
  }
}

/** A spot on the body, given on the mark's grid: (32, 18) is the top of the shell. */
export function bodyPoint(o: Onei, x: number, y: number): Point {
  const f = bodyFrame(o)
  const dx = (x - CENTER[0]) * f.sx
  const dy = (y - CENTER[1]) * f.sy
  const c = Math.cos(f.tilt)
  const s = Math.sin(f.tilt)
  return [dx * c - dy * s, f.y + dx * s + dy * c]
}

/** Where the joint goes in a two-part limb; `way` from -1 to 1 passes through straight. */
export function bend(from: Point, to: Point, a: number, b: number, way: number): Point {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const d = clamp(Math.hypot(dx, dy), Math.abs(a - b) + 0.1, a + b - 0.1)
  const along = (a * a - b * b + d * d) / (2 * d)
  const off = Math.sqrt(Math.max(0, a * a - along * along)) * way
  const angle = Math.atan2(dy, dx)
  return [
    from[0] + Math.cos(angle) * along - Math.sin(angle) * off,
    from[1] + Math.sin(angle) * along + Math.cos(angle) * off,
  ]
}

export interface ArmPose {
  shoulder: Point
  elbow: Point
  hand: Point
  /** Which way the claw points. */
  angle: number
  /** Between the fingers, where a held thing sits. */
  tip: Point
}

const smooth = (t: number) => t * t * (3 - 2 * t)

export function armPose(o: Onei, side: Side): ArmPose {
  const way = side === 'l' ? -1 : 1
  const h = o.hands[side]
  const shoulder = bodyPoint(o, 32 + way * 22, 42.5)
  // A resting claw goes where the body goes; a reaching one stays on its mark.
  const ride = clamp(h.ride.value, 0, 1)
  const swing = Math.sin(o.stride / 8.5 + (way > 0 ? 0 : 1.4)) * 2 * o.pace
  const drift = Math.sin(o.time * 1.7 - 0.7 + way * 0.25) * 0.9
  const lean = bodyFrame(o).tilt * ride
  const x = h.x.value
  const y = h.y.value + 36
  let hand: Point = [
    x * Math.cos(lean) - y * Math.sin(lean),
    x * Math.sin(lean) + y * Math.cos(lean) - 36 + (o.crouch.value - bob(o) - drift + swing) * ride,
  ]
  const far = Math.hypot(hand[0] - shoulder[0], hand[1] - shoulder[1])
  if (far > REACH) {
    hand = [
      shoulder[0] + ((hand[0] - shoulder[0]) * REACH) / far,
      shoulder[1] + ((hand[1] - shoulder[1]) * REACH) / far,
    ]
  }
  // The elbow points out and down for a raised claw, out and up for a lowered
  // one, and passes through straight in between, so the arm never snaps over.
  const slack = smooth(clamp((way * hand[0] - 16) / 18, 0, 1))
  const span = Math.max(lerp(46, 29, slack), Math.min(far, REACH) * 1.06)
  const lift = clamp((shoulder[1] - hand[1]) / 9, -1, 1)
  const fold = lift * (1.5 - 0.5 * lift * lift)
  const elbow = bend(shoulder, hand, span * 0.48, span * 0.52, fold * way)
  const natural = Math.atan2(hand[1] - elbow[1], hand[0] - elbow[0])
  const aimed = clamp(h.aimed.value, 0, 1)
  const angle = Math.atan2(
    lerp(Math.sin(natural), Math.sin(h.aim.value), aimed),
    lerp(Math.cos(natural), Math.cos(h.aim.value), aimed),
  )
  return {
    shoulder,
    elbow,
    hand,
    angle,
    tip: [hand[0] + Math.cos(angle) * CLAW, hand[1] + Math.sin(angle) * CLAW],
  }
}
