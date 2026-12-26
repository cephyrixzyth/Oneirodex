/**
 * The stage Onei's show plays on: every actor's state, and the verbs the
 * routines are written with. Routines are generators that yield the seconds
 * to wait (0 means "until the next frame"), so a routine reads top to bottom
 * like stage directions. Nothing here draws; see painter.ts.
 */
import type { OneiMark, OneiPlace } from '../story'
import type { OneiWeather } from '../oneiClock'
import { clamp, easeInOut, lerp, seeded, Spring } from './motion'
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
export type Held = 'spark' | 'rod' | 'book' | 'cup' | 'note' | 'fruit' | null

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
  | 'cat'
  | 'crablet'
  | 'fruit'
  | 'snowball'
  | 'snowcrab'
  | 'leviathan'
  | 'shootingstar'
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
}

export type ParticleKind =
  'spark' | 'drop' | 'dust' | 'zzz' | 'music' | 'heart' | 'puff' | 'ripple' | 'firework' | 'flake'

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

export class Onei {
  x = -70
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
  lookX = new Spring(0, 60, 14)
  lookY = new Spring(0, 60, 14)
  hands: Record<Side, { x: Spring; y: Spring; open: Spring; held: Held }> = {
    l: {
      x: new Spring(-REST_X, 55, 11),
      y: new Spring(REST_Y, 55, 11),
      open: new Spring(0.25),
      held: null,
    },
    r: {
      x: new Spring(REST_X, 55, 11),
      y: new Spring(REST_Y, 55, 11),
      open: new Spring(0.25),
      held: null,
    },
  }
  eyes: Eyes = 'open'
  mouth: Mouth = 'grin'
  blink = 0
  glow = new Spring(0.5, 20, 9)
  /** Things resting on the shell. */
  perch: 'cat' | 'gull' | null = null
}

export class Wick {
  x = -40
  y = STREET
  facing = 1
  stride = 0
  pace = 0
  shown = false
  arm: 'down' | 'wave' | 'up' = 'down'
  sitting = false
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
  tram = { x: -200, shown: false, lit: true }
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
    this.tram = { x: -200, shown: false, lit: true }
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
      ...more,
    }
    this.items.push(item)
    return item
  }

  drop(item: Item): void {
    this.items = this.items.filter((other) => other !== item)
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

  /** Reaches a claw to a point in the world. */
  reach(side: Side, x: number, y: number): void {
    const o = this.onei
    o.hands[side].x.target = x - o.x
    o.hands[side].y.target = y - GROUND - o.sink.target
  }

  rest(side?: Side): void {
    const o = this.onei
    for (const s of side ? [side] : (['l', 'r'] as const)) {
      o.hands[s].x.target = s === 'l' ? -REST_X : REST_X
      o.hands[s].y.target = REST_Y
      o.hands[s].open.target = 0.25
    }
  }

  /** Where a claw is, in the world. */
  hand(side: Side): [number, number] {
    const o = this.onei
    return [o.x + o.hands[side].x.value, GROUND + o.sink.value + o.hands[side].y.value]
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
    while (Math.abs(x - w.x) > 0.5) {
      yield 0
      const left = x - w.x
      const step = Math.sign(left) * Math.min(Math.abs(left), pace * this.dt)
      w.x += step
      w.stride += step
      w.pace = 1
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
    o.pace += (Math.min(1, Math.abs(o.speed) / 26) - o.pace) * Math.min(1, dt * 8)
    const springs = [o.sink, o.crouch, o.tilt, o.squash, o.lookX, o.lookY, o.glow]
    for (const spring of springs) spring.step(dt)
    for (const hand of [o.hands.l, o.hands.r]) {
      hand.x.step(dt)
      hand.y.step(dt)
      hand.open.step(dt)
    }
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
      p.vy += p.gravity * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
    }
    this.particles = this.particles.filter((p) => p.age < p.life)
  }
}
