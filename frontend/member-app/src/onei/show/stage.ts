/**
 * The stage Onei's show plays on: every actor's state, and the verbs the
 * routines are written with. Routines are generators that yield the seconds
 * to wait (0 means "until the next frame"), so a routine reads top to bottom
 * like stage directions. Nothing here draws; see painter.ts.
 */
import type { OneiMark, OneiPlace } from '../story'
import type { OneiWeather } from '../oneiClock'
import { Cat } from './cat'
import { clamp, easeInOut, lerp, seeded, Spring } from './motion'
import { armPose, bodyPoint, CLAW } from './rig'
import { SETTINGS, type Setting } from './settings'

export const WORLD_W = 480
/** Where Onei's feet stand, and where the street in front of it runs. */
export const GROUND = 140
export const STREET = 157
export const WATER_LINE = 146
/** Where the claws idle: up in front, a crab's guard. */
const REST_X = 43
const REST_Y = -42

export type Script = Generator<number, void, void>
export type Side = 'l' | 'r'
export type Eyes = 'open' | 'happy' | 'closed' | 'wide'
export type Mouth = 'grin' | 'smile' | 'o' | 'flat' | 'frown' | 'chew'
export type Held = 'spark' | 'rod' | null
/** What a thing hangs on: a claw, the shell, or the end of the fishing line. */
export type Grip = Side | 'shell' | 'hook'

export type ItemKind =
  | 'fish'
  | 'bigfish'
  | 'boot'
  | 'bottle'
  | 'cup'
  | 'book'
  | 'note'
  | 'kite'
  | 'boat'
  | 'paperboat'
  | 'gull'
  | 'crablet'
  | 'fruit'
  | 'snowcrab'
  | 'leviathan'
  | 'shootingstar'
  | 'rocket'
  | 'text'

export interface Item {
  kind: ItemKind
  x: number
  y: number
  rot: number
  scale: number
  alpha: number
  /** Free number a kind may animate with (wing beat, growth). */
  phase: number
  flip: boolean
  text: string
  /** Drawn behind Onei when true. */
  behind: boolean
  /** Raised left and right claw of a small crab, 0 to 1. */
  left: number
  right: number
  /** Held by something: it then follows the grip instead of standing at x, y. */
  grip: Grip | null
  gripX: number
  gripY: number
  /** How far the grip has taken hold, so a thing glides into a claw. */
  held: number
}

export type ParticleKind =
  | 'spark'
  | 'ember'
  | 'drop'
  | 'dust'
  | 'zzz'
  | 'music'
  | 'heart'
  | 'puff'
  | 'ripple'
  | 'firework'
  | 'flake'

export interface Particle {
  kind: ParticleKind
  x: number
  y: number
  vx: number
  vy: number
  gravity: number
  age: number
  life: number
  size: number
  hue: number
}

export interface Lamp {
  x: number
  y: number
  /** How bright it burns now, and where it is heading. */
  level: number
  target: number
  /** The story says this one will not light tonight. */
  dark: boolean
}

/** One arm: where its claw is going, how open it is and which way it points. */
export class Hand {
  x: Spring
  y = new Spring(REST_Y, 55, 11)
  open = new Spring(0.25)
  /** 1 moves with the body, 0 stays on its mark in the world. */
  ride = new Spring(1, 60, 14)
  /** The direction the claw is told to point in, and how much it listens. */
  aim = new Spring(-Math.PI / 2, 60, 12)
  aimed = new Spring(0, 60, 14)
  held: Held = null

  constructor(side: Side) {
    this.x = new Spring(side === 'l' ? -REST_X : REST_X, 55, 11)
  }

  step(dt: number): void {
    for (const spring of [this.x, this.y, this.open, this.ride, this.aim, this.aimed]) {
      spring.step(dt)
    }
  }
}

const EYES: Record<Eyes, { open: number; arc: number; size: number; brow: number }> = {
  open: { open: 1, arc: 0, size: 1, brow: 0 },
  wide: { open: 1, arc: 0, size: 1.24, brow: 1 },
  closed: { open: 0, arc: 1, size: 1, brow: 0 },
  happy: { open: 0, arc: -1, size: 1, brow: 0.5 },
}

/** Half width, curl of the corners, drop of the lower lip, rise of the upper, fangs, height. */
const MOUTHS: Record<Mouth, [w: number, c: number, d: number, u: number, f: number, y: number]> = {
  grin: [9, 1.7, 5, -1.4, 1, -1.8],
  smile: [5.2, 2.2, 0, 0, 0, 0],
  o: [3.1, 0, 3.7, 3.7, 0, 0.2],
  flat: [4, 0, 0, 0, 0, -0.6],
  frown: [4.8, -1.9, 0, 0, 0, -0.4],
  chew: [3.6, 0.3, 1.3, 0.8, 0, 0],
}

/** The face as numbers, so one expression melts into the next. */
export class Face {
  open = new Spring(1, 260, 26)
  arc = new Spring(0, 320, 32)
  size = new Spring(1, 180, 18)
  brow = new Spring(0, 120, 14)
  /** 1 lifts the inner ends: worry. */
  worry = new Spring(0, 120, 16)
  mouth = MOUTHS.grin.map((value) => new Spring(value, 240, 23))

  step(dt: number, eyes: Eyes, mouth: Mouth): void {
    const look = EYES[eyes]
    this.open.target = look.open
    this.arc.target = look.arc
    this.size.target = look.size
    this.brow.target = look.brow
    this.worry.target = mouth === 'frown' ? 1 : mouth === 'flat' && eyes === 'open' ? -0.5 : 0
    this.mouth.forEach((spring, i) => {
      spring.target = MOUTHS[mouth][i]
      spring.step(dt)
    })
    for (const spring of [this.open, this.arc, this.size, this.brow, this.worry]) spring.step(dt)
  }
}

/** The fishing rod, which slides out of the claw, and what is on its line. */
export class Rod {
  out = new Spring(0, 90, 15)
  angle = new Spring(-0.7, 80, 11)
  bend = new Spring(0, 130, 8)
  /** The line's far end: led by a routine, lying on the water, or hanging. */
  line: 'led' | 'water' | 'hang' = 'hang'
  length = 12
  endX = 0
  endY = 0
  dip = new Spring(0, 90, 7)
  swing = new Spring(0, 16, 1.5)

  step(dt: number): void {
    for (const s of [this.out, this.angle, this.bend, this.dip, this.swing]) s.step(dt)
  }
}

export class Onei {
  x = -70
  time = 0
  /** Distance walked, which drives the legs. */
  stride = 0
  /** 0 standing, 1 walking at full pace. */
  pace = 0
  speed = 0
  /** Down into the water or the ground; 100 is out of sight. */
  sink = new Spring(0, 26, 9)
  /** Lower for sitting, negative for tiptoe. */
  crouch = new Spring(0, 60, 11)
  tilt = new Spring(0, 50, 9)
  squash = new Spring(0, 160, 12)
  /** The crest trails behind the body and swings back. */
  crest = new Spring(0, 90, 6)
  lookX = new Spring(0, 60, 14)
  lookY = new Spring(0, 60, 14)
  hands: Record<Side, Hand> = { l: new Hand('l'), r: new Hand('r') }
  rod = new Rod()
  eyes: Eyes = 'open'
  mouth: Mouth = 'grin'
  face = new Face()
  blink = 0
  glow = new Spring(0.5, 20, 9)
}

export type WickArm = 'down' | 'wave' | 'up' | 'cover' | 'poke'

export class Wick {
  x = -40
  y = STREET
  facing = 1
  /** Follows `facing`, so Wick turns round instead of flipping. */
  turn = 1
  stride = 0
  pace = 0
  shown = false
  arm: WickArm = 'down'
  /** The free arm's angle: 0 hangs, PI is straight up. */
  swing = new Spring(0.2, 150, 15)
  sitting = false
  sit = new Spring(0, 90, 14)
  /** Looks up at Onei when positive. */
  gaze = new Spring(0, 60, 12)
  /** Height off the ground, for jumping. */
  hop = 0
  rise = 0
  /** The tip of the hood and the lantern trail behind. */
  trail = new Spring(0, 70, 7)

  step(dt: number, time: number): void {
    const { sin } = Math
    this.swing.target = {
      down: 0.25 + sin(this.stride * 0.42) * 0.7 * this.pace,
      wave: 2.7 + sin(time * 11) * 0.45,
      up: 3,
      cover: 2.15,
      poke: 1.75 + Math.max(0, sin(time * 13)) * 0.3,
    }[this.arm]
    this.sit.target = this.sitting ? 1 : 0
    this.trail.target = -this.pace * 0.5 + this.rise * 0.012
    this.rise -= 170 * dt
    this.hop = Math.max(0, this.hop + this.rise * dt)
    if (this.hop === 0) this.rise = 0
    this.turn += (this.facing - this.turn) * (1 - Math.exp(-dt * 13))
    for (const spring of [this.swing, this.sit, this.gaze, this.trail]) spring.step(dt)
  }

  jump(power = 42): void {
    if (this.hop === 0) this.rise = power
  }
}

export class Stage {
  time = 0
  dt = 0
  readonly random: () => number
  place: OneiPlace = 'harbor'
  setting: Setting = SETTINGS.harbor
  marks: OneiMark[] = []
  weather: OneiWeather = 'clear'
  /** Part of the night: 0 dusk, 1 deep night, 2 before dawn. */
  hour = 1
  lamps: Lamp[] = []
  onei = new Onei()
  wick = new Wick()
  cat = new Cat()
  /** `offer` is how far the Tram Keeper leans out of the window with a cup. */
  tram = { x: -200, shown: false, rolled: 0, speed: 0, offer: 0 }
  moths = { shown: false, x: 0, y: 0, swarm: [] as Array<{ x: number; y: number; seed: number }> }
  gate = new Spring(0, 14, 7)
  /** 1 when Onei holds the moon. */
  moonHeld = 0
  moonShine = 0
  items: Item[] = []
  particles: Particle[] = []
  camera = 0
  viewWidth = 320
  shake = 0
  caption = ''
  /** 0 the scene is covered, 1 fully open. */
  curtain = 0
  /** Fewer particles, no shaking or flicker. */
  calm = false
  private tasks: Array<{ script: Script; wait: number }> = []
  private nextBlink = 2

  constructor(seed: number) {
    this.random = seeded(seed)
  }

  // ---- running -------------------------------------------------------------

  /** Runs a routine alongside whatever else is happening. */
  spawn(script: Script): void {
    this.tasks.push({ script, wait: 0 })
  }

  /** Ends everything running on the side, leaving only the show itself. */
  clearSideTasks(): void {
    this.tasks = this.tasks.slice(0, 1)
  }

  update(dt: number): void {
    this.dt = dt
    this.time += dt
    for (const task of [...this.tasks]) this.advance(task)
    this.stepOnei(dt)
    this.wick.step(dt, this.time)
    this.stepCat(dt)
    this.stepItems(dt)
    this.stepMoths(dt)
    this.stepParticles(dt)
    this.gate.step(dt)
    for (const lamp of this.lamps) lamp.level += (lamp.target - lamp.level) * Math.min(1, dt * 4)
    this.shake = Math.max(0, this.shake - dt * 2.5)
    this.moonShine = Math.max(0, this.moonShine - dt * 0.25)
    const aim = this.cameraAim()
    this.camera += (aim - this.camera) * Math.min(1, dt * 1.5)
  }

  private advance(task: { script: Script; wait: number }): void {
    task.wait -= this.dt
    // A bounded loop: a routine that never waits must not hang the page.
    for (let i = 0; i < 64 && task.wait <= 0; i += 1) {
      const step = task.script.next()
      if (step.done) {
        this.tasks = this.tasks.filter((other) => other !== task)
        return
      }
      if (step.value <= 0) {
        task.wait = 0
        return
      }
      task.wait += step.value
    }
  }

  cameraAim(): number {
    const lead = clamp(this.onei.speed, -34, 34) * 0.7
    const x = clamp(this.onei.x, 20, WORLD_W - 20)
    return clamp(x + lead - this.viewWidth / 2, 0, Math.max(0, WORLD_W - this.viewWidth))
  }

  // ---- setting the scene ---------------------------------------------------

  enter(place: OneiPlace, lit: number[], marks: OneiMark[]): void {
    this.place = place
    this.setting = SETTINGS[place]
    this.marks = marks
    this.lamps = this.setting.lamps.map(([x, y], i) => ({
      x,
      y,
      level: 0,
      target: 0,
      dark: !lit.includes(i),
    }))
    this.items = []
    this.particles = []
    this.wick = new Wick()
    this.onei = new Onei()
    this.onei.sink.snap(this.setting.wade)
    this.cat = new Cat()
    this.tram = { x: -200, shown: false, rolled: 0, speed: 0, offer: 0 }
    this.moths.shown = false
    this.gate.snap(0)
    this.moonHeld = 0
    this.shake = 0
  }

  get lightable(): Lamp[] {
    return this.lamps.filter((lamp) => !lamp.dark)
  }

  say(caption: string): void {
    this.caption = caption
  }

  // ---- things --------------------------------------------------------------

  add(kind: ItemKind, x: number, y: number, more: Partial<Item> = {}): Item {
    const item: Item = {
      kind,
      x,
      y,
      rot: 0,
      scale: 1,
      alpha: 1,
      phase: 0,
      flip: false,
      text: '',
      behind: false,
      left: 0,
      right: 0,
      grip: null,
      gripX: 0,
      gripY: 0,
      held: 0,
      ...more,
    }
    this.items.push(item)
    return item
  }

  drop(item: Item): void {
    this.items = this.items.filter((other) => other !== item)
  }

  /** Hands a thing to a claw, the shell (gripX and gripY on the mark's grid) or the hook. */
  carry(item: Item, grip: Grip, gripX = 0, gripY = 0): void {
    Object.assign(item, { grip, gripX, gripY, held: 0 })
  }

  /** Lets go of a thing where it is. */
  release(item: Item): void {
    item.grip = null
  }

  private gripPoint(item: Item): [x: number, y: number, rot: number] {
    const o = this.onei
    const floor = GROUND + o.sink.value
    if (item.grip === 'hook') {
      const [x, y] = this.lineEnd()
      return [x + item.gripX, y + item.gripY, o.rod.swing.value * -0.8]
    }
    if (item.grip === 'shell') {
      const [x, y] = bodyPoint(o, item.gripX, item.gripY)
      return [o.x + x, floor + y, o.tilt.value]
    }
    const [x, y] = this.clawTip(item.grip as Side)
    return [x + item.gripX, y + item.gripY, 0]
  }

  /** Between the fingers of a claw, in the world. */
  clawTip(side: Side): [number, number] {
    const o = this.onei
    const { tip } = armPose(o, side)
    return [o.x + tip[0], GROUND + o.sink.value + tip[1]]
  }

  /** The end of the fishing rod, in the world. */
  rodTip(): [number, number] {
    const { rod } = this.onei
    const [x, y] = this.clawTip('r')
    const long = 50 * clamp(rod.out.value, 0, 1.1)
    const angle = rod.angle.value + rod.bend.value * 0.5
    return [x + Math.cos(angle) * long, y + Math.sin(angle) * long]
  }

  lineEnd(): [number, number] {
    const { rod } = this.onei
    if (rod.line === 'led') return [rod.endX, rod.endY]
    if (rod.line === 'water') return [rod.endX, WATER_LINE + 1 + rod.dip.value]
    const [x, y] = this.rodTip()
    const angle = rod.swing.value
    return [x + Math.sin(angle) * rod.length, y + Math.cos(angle) * rod.length]
  }

  burst(kind: ParticleKind, x: number, y: number, count: number, power = 20, hue = 3): void {
    const total = this.calm ? Math.ceil(count / 2) : count
    for (let i = 0; i < total; i += 1) {
      const angle = this.random() * Math.PI * 2
      const push = power * (0.35 + this.random() * 0.65)
      const up = kind === 'drop' || kind === 'dust' ? -Math.abs(Math.sin(angle)) : Math.sin(angle)
      this.particles.push({
        kind,
        x,
        y,
        vx: Math.cos(angle) * push,
        vy: up * push,
        gravity: kind === 'drop' ? 70 : kind === 'firework' ? 14 : kind === 'dust' ? 10 : 6,
        age: 0,
        life: 0.7 + this.random() * 0.8,
        size: 0.7 + this.random() * 0.9,
        hue,
      })
    }
  }

  /** A firework going off: sparks in an even circle. */
  ring(x: number, y: number, count: number, power: number, hue: number): void {
    const total = this.calm ? Math.ceil(count / 2) : count
    const turn = this.random()
    for (let i = 0; i < total; i += 1) {
      const angle = ((i + turn) / total) * Math.PI * 2
      const push = power * (0.92 + this.random() * 0.16)
      this.particles.push({
        kind: 'firework',
        x,
        y,
        vx: Math.cos(angle) * push,
        vy: Math.sin(angle) * push,
        gravity: 14,
        age: 0,
        life: 1.2 + this.random() * 0.5,
        size: 0.8 + this.random() * 0.5,
        hue,
      })
    }
  }

  /** Breath, going one way. */
  blow(x: number, y: number, vx: number, vy: number, count = 6, size = 1): void {
    for (let i = 0; i < count; i += 1) {
      const push = 0.6 + this.random() * 0.6
      this.particles.push({
        kind: 'puff',
        x: x + (this.random() - 0.5) * 4,
        y: y + (this.random() - 0.5) * 4,
        vx: vx * push,
        vy: vy * push + (this.random() - 0.5) * 8,
        gravity: 0,
        age: 0,
        life: 0.6 + this.random() * 0.5,
        size: (0.6 + this.random() * 0.7) * size,
        hue: 3,
      })
    }
  }

  /** One slow particle that drifts up: a z, a note, a heart. */
  waft(kind: ParticleKind, x: number, y: number, hue = 3): void {
    this.particles.push({
      kind,
      x,
      y,
      vx: 5 + this.random() * 5,
      vy: -9 - this.random() * 4,
      gravity: 0,
      age: 0,
      life: 2.4,
      size: 1,
      hue,
    })
  }

  ripple(x: number, size = 1): void {
    this.particles.push({
      kind: 'ripple',
      x,
      y: WATER_LINE + 2,
      vx: 0,
      vy: 0,
      gravity: 0,
      age: 0,
      life: 1.8,
      size,
      hue: 3,
    })
  }

  // ---- stage directions ----------------------------------------------------

  *tween<T extends object>(
    target: T,
    to: { [K in keyof T]?: number },
    seconds: number,
    ease: (t: number) => number = easeInOut,
  ): Script {
    const bag = target as Record<string, number>
    const goal = Object.entries(to) as Array<[string, number]>
    const start = goal.map(([key]) => bag[key])
    let t = 0
    while (t < 1) {
      yield 0
      t = Math.min(1, t + this.dt / seconds)
      goal.forEach(([key, end], i) => {
        bag[key] = lerp(start[i], end, ease(t))
      })
    }
  }

  /** Throws a thing in an arc. */
  *toss(item: Item, x: number, y: number, height: number, seconds: number, spin = 0): Script {
    const x0 = item.x
    const y0 = item.y
    const r0 = item.rot
    let t = 0
    while (t < 1) {
      yield 0
      t = Math.min(1, t + this.dt / seconds)
      item.x = lerp(x0, x, t)
      item.y = lerp(y0, y, t) - Math.sin(t * Math.PI) * height
      item.rot = r0 + spin * t
    }
  }

  /** Onei sidles to a spot, easing in and out of the walk. */
  *walkTo(x: number, pace = 36): Script {
    const o = this.onei
    o.lookX.target = Math.sign(x - o.x) * 0.8
    o.lookY.target = 0
    while (Math.abs(x - o.x) > 0.6) {
      yield 0
      const left = x - o.x
      const want = Math.sign(left) * Math.min(pace, 7 + Math.abs(left) * 2.2)
      o.speed += (want - o.speed) * Math.min(1, this.dt * 5)
      const step = o.speed * this.dt
      o.x += Math.abs(step) > Math.abs(left) ? left : step
      o.stride += step
    }
    o.speed = 0
  }

  /** Lets a thing fall, bounce and roll until it is out of sight. */
  *tumble(item: Item, vx: number, floor = STREET - 3): Script {
    let vy = -30
    let speed = vx
    this.release(item)
    const from = item.x
    while (Math.abs(item.x - from) < this.viewWidth && item.x > -30 && item.x < WORLD_W + 30) {
      yield 0
      vy += 190 * this.dt
      item.x += speed * this.dt
      item.y += vy * this.dt
      item.rot += (speed / 6) * this.dt
      if (item.y >= floor) {
        item.y = floor
        vy = vy > 26 ? vy * -0.5 : 0
        if (vy === 0) speed = Math.sign(speed) * Math.max(30, Math.abs(speed) - 12 * this.dt)
      }
    }
    this.drop(item)
  }

  /** Reaches a claw to a point in the world, optionally pointing it somewhere. */
  reach(side: Side, x: number, y: number, aim?: number): void {
    const o = this.onei
    const hand = o.hands[side]
    hand.x.target = x - o.x
    hand.y.target = y - GROUND - o.sink.target
    hand.ride.target = 0
    this.aim(side, aim)
  }

  /** Brings the tips of a claw to a point in the world. */
  grab(side: Side, x: number, y: number, aim: number): void {
    this.reach(side, x - Math.cos(aim) * CLAW, y - Math.sin(aim) * CLAW, aim)
  }

  /** Holds a claw somewhere relative to the body, so it moves along with it. */
  pose(side: Side, x: number, y: number, aim?: number): void {
    const hand = this.onei.hands[side]
    hand.x.target = x
    hand.y.target = y
    hand.ride.target = 1
    this.aim(side, aim)
  }

  private aim(side: Side, angle?: number): void {
    const hand = this.onei.hands[side]
    hand.aimed.target = angle === undefined ? 0 : 1
    if (angle === undefined) return
    // From an idle wrist, start at the angle asked for instead of sweeping through others.
    if (hand.aimed.value < 0.1) hand.aim.snap(angle)
    hand.aim.target = angle
  }

  rest(side?: Side): void {
    for (const s of side ? [side] : (['l', 'r'] as const)) {
      this.pose(s, s === 'l' ? -REST_X : REST_X, REST_Y)
      this.onei.hands[s].open.target = 0.25
    }
  }

  // ---- the cat -------------------------------------------------------------

  /** Where the cat's feet are, in the world. */
  catAt(): [number, number] {
    const { cat, onei } = this
    if (!cat.aboard) return [cat.x, cat.y]
    const [x, y] = bodyPoint(onei, cat.x, cat.y)
    return [onei.x + x, GROUND + onei.sink.value + y]
  }

  /** Gathers, leaps to a spot that may be moving, and lands. */
  *catLeap(to: () => [number, number], height: number, seconds: number): Script {
    const { cat } = this
    cat.facing = Math.sign(to()[0] - this.catAt()[0]) || 1
    cat.pose = 'crouch'
    yield 0.75
    const from = this.catAt()
    cat.aboard = false
    cat.near = true
    cat.pose = 'leap'
    ;[cat.x, cat.y] = from
    let t = 0
    while (t < 1) {
      yield 0
      t = Math.min(1, t + this.dt / seconds)
      const [x, y] = to()
      const nextX = lerp(from[0], x, t)
      const nextY = lerp(from[1], y, t) - 4 * height * t * (1 - t)
      const climb = Math.atan2(nextY - cat.y, Math.abs(nextX - cat.x) + 0.01)
      cat.rot += (clamp(climb, -0.9, 0.9) * 0.75 - cat.rot) * Math.min(1, this.dt * 14)
      cat.x = nextX
      cat.y = nextY
      if (t > 0.58) cat.pose = 'drop'
    }
    cat.squash = 0.34
    cat.pose = 'crouch'
  }

  /** Puts the cat down on the shell, at a spot on the mark's grid. */
  catBoards(x: number, y: number): void {
    this.cat.aboard = true
    this.cat.x = x
    this.cat.y = y
  }

  *catWalk(x: number, pace = 20): Script {
    const { cat } = this
    cat.pose = 'stand'
    cat.facing = Math.sign(x - cat.x) || 1
    while (Math.abs(x - cat.x) > 0.2) {
      yield 0
      const step = Math.sign(x - cat.x) * Math.min(Math.abs(x - cat.x), pace * this.dt)
      cat.x += step
      cat.stride += Math.abs(step)
      cat.pace = Math.min(1, cat.pace + this.dt * 8)
    }
    cat.pace = 0
  }

  private stepCat(dt: number): void {
    const { cat, onei } = this
    if (cat.aboard && (Math.abs(onei.squash.value) > 0.16 || Math.abs(onei.tilt.value) > 0.12)) {
      cat.startled = 1.6
    }
    cat.step(dt, this.time)
  }

  private stepItems(dt: number): void {
    for (const item of this.items) {
      if (!item.grip) continue
      item.held += (1 - item.held) * (1 - Math.exp(-dt * 9))
      const [x, y, rot] = this.gripPoint(item)
      // Glides in at first, then is simply there.
      const k = item.held > 0.985 ? 1 : 1 - Math.exp(-dt * (6 + 40 * item.held ** 2))
      item.x = lerp(item.x, x, k)
      item.y = lerp(item.y, y, k)
      item.rot = lerp(item.rot, rot, k)
    }
  }

  look(x: number, y: number): void {
    const o = this.onei
    o.lookX.target = clamp((x - o.x) / 60, -1, 1)
    o.lookY.target = clamp((y - (GROUND - 45)) / 40, -1, 1)
  }

  lookAhead(): void {
    this.onei.lookX.target = 0
    this.onei.lookY.target = 0
  }

  face(eyes: Eyes, mouth: Mouth): void {
    this.onei.eyes = eyes
    this.onei.mouth = mouth
  }

  /** Back to a calm stand. */
  settle(): void {
    const o = this.onei
    this.rest()
    this.lookAhead()
    this.face('open', 'grin')
    o.crouch.target = 0
    o.tilt.target = 0
    o.glow.target = 0.5
    o.sink.target = this.setting.wade
    o.hands.l.held = null
    o.hands.r.held = null
    o.rod.out.target = 0
  }

  get headY(): number {
    return GROUND + this.onei.sink.value + this.onei.crouch.value - 80
  }

  /** Wick runs or walks to a spot along the street. */
  *wickTo(x: number, pace = 26): Script {
    const w = this.wick
    w.shown = true
    w.sitting = false
    w.facing = Math.sign(x - w.x) || 1
    let speed = 0
    while (Math.abs(x - w.x) > 0.5) {
      yield 0
      const left = x - w.x
      // Starts and stops over a few steps.
      const want = Math.min(pace, 6 + Math.abs(left) * 3)
      speed += (want - speed) * Math.min(1, this.dt * 8)
      const step = Math.sign(left) * Math.min(Math.abs(left), speed * this.dt)
      w.x += step
      w.stride += Math.abs(step)
      w.pace = Math.min(1, speed / 24)
    }
    w.pace = 0
  }

  /** Brings Wick in from the nearer edge of what the viewer can see. */
  *wickEnters(x: number, pace = 30): Script {
    if (!this.wick.shown) {
      const fromLeft = x - this.camera < this.viewWidth / 2
      this.wick.x = fromLeft ? this.camera - 14 : this.camera + this.viewWidth + 14
    }
    yield* this.wickTo(x, pace)
  }

  // ---- per-frame housekeeping ----------------------------------------------

  private stepOnei(dt: number): void {
    const o = this.onei
    o.time = this.time
    o.pace += (Math.min(1, Math.abs(o.speed) / 26) - o.pace) * Math.min(1, dt * 8)
    o.crest.target = clamp(-o.speed / 40, -1, 1) * 0.16 - o.tilt.value * 0.9
    for (const spring of [o.sink, o.crouch, o.tilt, o.squash, o.crest, o.lookX, o.lookY, o.glow]) {
      spring.step(dt)
    }
    o.hands.l.step(dt)
    o.hands.r.step(dt)
    o.rod.step(dt)
    o.face.step(dt, o.eyes, o.mouth)
    this.nextBlink -= dt
    if (this.nextBlink < 0) {
      o.blink = 1
      this.nextBlink = this.random() < 0.2 ? 0.28 : 2 + this.random() * 4
    }
    o.blink = Math.max(0, o.blink - dt * 6)
    if (this.setting.water && Math.abs(o.speed) > 8 && this.random() < dt * 3) {
      this.ripple(o.x + (this.random() - 0.5) * 50, 0.8)
    }
  }

  private stepMoths(dt: number): void {
    const m = this.moths
    if (m.swarm.length === 0) {
      m.swarm = Array.from({ length: 16 }, () => ({ x: 0, y: 0, seed: this.random() * 100 }))
    }
    for (const moth of m.swarm) {
      const t = this.time * (0.9 + (moth.seed % 1) * 0.8) + moth.seed
      const x = m.x + Math.cos(t * 1.7) * (8 + (moth.seed % 9)) + Math.sin(t * 3.1) * 4
      const y = m.y + Math.sin(t * 2.3) * (5 + (moth.seed % 6)) + Math.cos(t * 4.1) * 2
      const pull = Math.min(1, dt * (1.6 + (moth.seed % 1.5)))
      moth.x += (x - moth.x) * pull
      moth.y += (y - moth.y) * pull
    }
  }

  /** Moths arrive as a cloud from one side. */
  callMoths(fromX: number, fromY: number): void {
    this.moths.shown = true
    for (const moth of this.moths.swarm) {
      moth.x = fromX + (this.random() - 0.5) * 40
      moth.y = fromY + (this.random() - 0.5) * 30
    }
  }

  private stepParticles(dt: number): void {
    for (const p of this.particles) {
      p.age += dt
      if (p.kind === 'firework') {
        // Sparks shoot out, slow down in the air and sink.
        const drag = Math.exp(-dt * 1.7)
        p.vx *= drag
        p.vy *= drag
      }
      p.vy += p.gravity * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
    }
    this.particles = this.particles.filter((p) => p.age < p.life)
  }
}
