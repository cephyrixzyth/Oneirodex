/** Small motion toolkit for Onei's show: easing, springs and a seeded random. */

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)
export const easeOut = (t: number) => 1 - (1 - t) ** 3
export const easeIn = (t: number) => t * t

/** Mulberry32: the same seed gives the same show. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A value that chases its target with a little follow-through. */
export class Spring {
  value: number
  target: number
  private velocity = 0

  constructor(
    value: number,
    private readonly stiffness = 70,
    private readonly damping = 13,
  ) {
    this.value = value
    this.target = value
  }

  snap(value: number): void {
    this.value = value
    this.target = value
    this.velocity = 0
  }

  kick(velocity: number): void {
    this.velocity += velocity
  }

  step(dt: number): void {
    this.velocity +=
      ((this.target - this.value) * this.stiffness - this.velocity * this.damping) * dt
    this.value += this.velocity * dt
  }
}
