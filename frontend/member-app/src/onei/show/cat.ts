/**
 * The harbor cat. It is posed by numbers (where the hips, chest, head, feet
 * and tail are), and every pose melts into the next, so it gathers itself
 * before a jump, stretches out in the air, lands on its front feet and only
 * then turns round and curls up.
 */
import { clamp, lerp } from './motion'

export type CatPose = 'stand' | 'sit' | 'crouch' | 'leap' | 'drop' | 'curl' | 'stretch' | 'groom'

/** Shape of a pose; the cat faces right with its feet on the line y = 0. */
export interface CatShape {
  hipX: number
  hipY: number
  hipR: number
  chestX: number
  chestY: number
  chestR: number
  headX: number
  headY: number
  headTilt: number
  /** Front feet, then back feet. */
  f1x: number
  f1y: number
  f2x: number
  f2y: number
  b1x: number
  b1y: number
  b2x: number
  b2y: number
  t1x: number
  t1y: number
  t2x: number
  t2y: number
  t3x: number
  t3y: number
  /** 1 pricked, 0 laid back. */
  ears: number
  /** 1 open, 0 shut. */
  eyes: number
}

const KEYS = [
  'hipX',
  'hipY',
  'hipR',
  'chestX',
  'chestY',
  'chestR',
  'headX',
  'headY',
  'headTilt',
  'f1x',
  'f1y',
  'f2x',
  'f2y',
  'b1x',
  'b1y',
  'b2x',
  'b2y',
  't1x',
  't1y',
  't2x',
  't2y',
  't3x',
  't3y',
  'ears',
  'eyes',
] as const satisfies ReadonlyArray<keyof CatShape>

const shape = (values: number[]): CatShape =>
  Object.fromEntries(KEYS.map((key, i) => [key, values[i]])) as unknown as CatShape

// hips, chest, head, front feet, back feet, tail (three points), ears, eyes
const POSES: Record<CatPose, CatShape> = {
  stand: shape([
    -5, -6.6, 3.1, 4, -7, 3.2, 8.4, -11.4, 0, 4.8, 0, 3, 0, -5, 0, -6.8, 0, -11, -7, -13, -12, -11,
    -17, 1, 1,
  ]),
  sit: shape([
    -3.4, -3.9, 4, 1.4, -7.6, 3.1, 3.2, -13.2, 0, 3.6, 0, 2, 0, -0.6, 0, -2.4, 0, -10, -0.6, -12.6,
    -2.6, -13, -7, 1, 1,
  ]),
  crouch: shape([
    -5, -4.4, 3.5, 3.4, -3.6, 3.1, 8, -5.8, 0.08, 6.6, 0, 5, 0, -3.6, 0, -5.4, 0, -11, -3.4, -14.4,
    -1.8, -17, -4.4, 0.55, 1.15,
  ]),
  leap: shape([
    -7, -6, 2.9, 4.6, -7.4, 3, 9.8, -9.8, -0.1, 14, -8.4, 12.4, -6.2, -14.6, -3, -13, -1.2, -13, -8,
    -18, -6.4, -22, -8.6, 0.3, 1.2,
  ]),
  drop: shape([
    -5, -9.4, 3, 3.8, -6.8, 3.1, 8.2, -8.6, 0.16, 8.8, 0, 7, 0.4, -7.4, -3.4, -9, -4.4, -9, -15, -8,
    -19.6, -4.4, -21, 0.5, 1.1,
  ]),
  curl: shape([
    -2.6, -3.9, 4.3, 2.4, -3.5, 3.7, 4.6, -3.3, 0.35, 4, -0.8, 3, -0.8, -0.6, -0.6, -1.6, -0.6, -8,
    -0.4, -1.6, 1.3, 5.6, -0.4, 0.75, 0,
  ]),
  stretch: shape([
    -4, -7.8, 3.1, 5, -3.6, 3, 9.6, -5.2, -0.2, 12.4, 0, 10.6, 0, -4, 0, -5.8, 0, -8, -13, -9, -17,
    -6, -19.6, 0.4, 0,
  ]),
  groom: shape([
    -3.4, -3.9, 4, 1.4, -7.2, 3.1, 4.4, -11.6, 0.4, 6.4, -9.4, 2, 0, -0.6, 0, -2.4, 0, -10, -0.6,
    -12.6, -2.6, -13, -7, 0.8, 0,
  ]),
}

export class Cat {
  shown = false
  x = 0
  y = 0
  /** Which way it is turning to, and how far round it is. */
  facing = 1
  turn = 1
  rot = 0
  squash = 0
  pose: CatPose = 'sit'
  shape: CatShape = { ...POSES.sit }
  stride = 0
  pace = 0
  /** Looks up at something: -1 up, 1 down. */
  gaze = 0
  /** Set while it lives on Onei's shell; x and y are then on the mark's grid. */
  aboard = false
  /** Drawn in front of Onei; until its first jump it is as far back as the lamp. */
  near = false
  /** Seconds left of having been woken by a bump. */
  startled = 0

  show(x: number, y: number, facing: number, pose: CatPose): void {
    this.shown = true
    this.near = false
    this.x = x
    this.y = y
    this.facing = facing
    this.turn = facing
    this.pose = pose
    this.shape = { ...POSES[pose] }
  }

  step(dt: number, time: number): void {
    if (!this.shown) return
    this.startled = Math.max(0, this.startled - dt)
    const woken = this.startled > 0 && this.pose === 'curl'
    const want = { ...POSES[this.pose] }
    if (woken) {
      want.headX = 6.4
      want.headY = -8.4
      want.headTilt = -0.1
      want.eyes = 1.2
      want.ears = 1
    }
    if (this.pose === 'stand' && this.pace > 0) {
      // A walk: opposite corners step together.
      const step = (offset: number) => {
        const k = (this.stride / 11 + offset) * Math.PI * 2
        return [Math.cos(k) * 3 * this.pace, -Math.max(0, Math.sin(k)) * 2.2 * this.pace]
      }
      const [a, b, c, d] = [step(0), step(0.5), step(0.55), step(0.05)]
      want.f1x += a[0]
      want.f1y += a[1]
      want.f2x += b[0]
      want.f2y += b[1]
      want.b1x += c[0]
      want.b1y += c[1]
      want.b2x += d[0]
      want.b2y += d[1]
      want.headY += Math.sin((this.stride / 5.5) * Math.PI * 2) * 0.4
    }
    if (this.pose === 'crouch') {
      // The wiggle before the jump.
      want.hipX += Math.sin(time * 17) * 0.7
      want.hipY -= 0.8 + Math.sin(time * 17) * 0.3
      want.t3y += Math.sin(time * 9) * 3
    }
    if (this.pose === 'groom') {
      const lick = Math.sin(time * 7)
      want.headY += lick * 0.8
      want.f1y += lick * 0.5
    }
    if (this.pose === 'sit') {
      want.t3x += Math.sin(time * 1.9) * 2.2
      want.t3y += Math.cos(time * 1.9) * 1.4
      want.headY += this.gaze * 0.6
      want.headTilt += this.gaze * 0.25
    }
    if (this.pose === 'curl') {
      const breath = Math.sin(time * 1.5)
      want.hipR += breath * 0.22
      want.hipY -= breath * 0.2
      want.t3y += Math.max(0, Math.sin(time * 0.7) - 0.85) * -9
    }
    const quick = this.pose === 'leap' || this.pose === 'drop' ? 16 : this.pace > 0 ? 22 : 9
    const k = 1 - Math.exp(-dt * quick)
    for (const key of KEYS) this.shape[key] = lerp(this.shape[key], want[key], k)
    this.turn += (this.facing - this.turn) * (1 - Math.exp(-dt * 11))
    this.squash += (0 - this.squash) * (1 - Math.exp(-dt * 9))
    if (this.pose !== 'leap' && this.pose !== 'drop') {
      this.rot += (0 - this.rot) * (1 - Math.exp(-dt * 14))
    }
    this.squash = clamp(this.squash, -0.4, 0.4)
  }
}
