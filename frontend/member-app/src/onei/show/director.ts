/**
 * Runs the show. Tonight's three story scenes play in turn, starting with the
 * one for this part of the night; between them Onei visits other places the
 * story has opened. Every visit has a routine or two, drawn from a shuffled
 * bag so nothing repeats until the rest have had a turn.
 */
import { PLACE_NAMES, type OneiPlace, type OneiScene } from '../story'
import { weatherFor, type OneiSlot, type OneiWeather } from '../oneiClock'
import { openPlaces, placeTonight, sceneAt } from '../chapters'
import { lerp } from './motion'
import { tendLamp, tramArrives, tramLeaves } from './moves'
import { ROUTINES, type Routine } from './routines'
import { GROUND, STREET, type Script, type Stage } from './stage'

const RARE_CHANCE = 0.12
const HOUR: Record<OneiSlot, number> = { 0: 0.1, 1: 1, 2: 1.9 }

export interface Visit {
  place: OneiPlace
  /** Set when this is one of tonight's three story scenes. */
  scene: OneiScene | null
  lit: number[]
  marks: OneiScene['marks']
  weather: OneiWeather
  /** Part of the night when the visit starts and ends: 0 dusk, 1 night, 2 before dawn. */
  from: number
  to: number
  routines: Routine[]
}

export class Director {
  private stop = 0
  private bag: Routine[] = []
  private lastPlace: OneiPlace | null = null
  /** The visit playing now. */
  visit: Visit | null = null

  constructor(
    private readonly stage: Stage,
    public night: number,
    private readonly slot: OneiSlot,
    private readonly today: Date,
  ) {}

  /** The whole show; it never ends. */
  *run(): Script {
    for (;;) {
      this.visit = this.next()
      yield* playVisit(this.stage, this.visit)
    }
  }

  next(): Visit {
    const { random } = this.stage
    const leg = Math.floor(this.stop / 2)
    const slot = ((this.slot + leg) % 3) as OneiSlot
    const onStory = this.stop % 2 === 0
    this.stop += 1
    let visit: Omit<Visit, 'routines'>
    if (onStory) {
      const scene = sceneAt(this.night, slot)
      visit = {
        place: scene.place,
        scene,
        lit: scene.lit,
        marks: scene.marks,
        weather: weatherFor(this.today, scene.caption),
        from: HOUR[slot],
        to: HOUR[slot] + (slot === 2 ? 0 : 0.2),
      }
    } else {
      const next = ((slot + 1) % 3) as OneiSlot
      const away = openPlaces(this.night).filter(
        (place) => place !== this.lastPlace && place !== sceneAt(this.night, next).place,
      )
      const place = away[Math.floor(random() * away.length)]
      const hour = slot === 2 ? 1.75 : lerp(HOUR[slot], HOUR[next], 0.5)
      visit = {
        place,
        scene: null,
        ...placeTonight(place, this.night),
        weather: weatherFor(this.today),
        from: hour,
        to: hour + 0.2,
      }
    }
    this.lastPlace = visit.place
    // A story scene has its own business first, so one routine is enough there.
    const routines = [this.pick(visit)]
    if (!onStory && random() < 0.6) routines.push(this.pick(visit))
    return { ...visit, routines }
  }

  private pick({ place, weather }: { place: OneiPlace; weather: OneiWeather }): Routine {
    const { random } = this.stage
    const fits = (routine: Routine) => routine.fits?.(place, weather, this.today) ?? true
    const rare = ROUTINES.filter((routine) => routine.rare && fits(routine))
    if (rare.length > 0 && random() < RARE_CHANCE) return rare[Math.floor(random() * rare.length)]
    let at = this.bag.findIndex(fits)
    if (at < 0) {
      // Put back what has already been played, leaving what is still waiting on top.
      const fresh = ROUTINES.filter((routine) => !routine.rare && !this.bag.includes(routine))
      for (let i = fresh.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1))
        ;[fresh[i], fresh[j]] = [fresh[j], fresh[i]]
      }
      this.bag.push(...fresh)
      at = this.bag.findIndex(fits)
    }
    return this.bag.splice(at, 1)[0]
  }
}

export function* playVisit(s: Stage, visit: Visit): Script {
  s.enter(visit.place, visit.lit, visit.marks)
  s.weather = visit.weather
  s.hour = visit.from
  s.say(visit.scene?.caption ?? `Passing through ${PLACE_NAMES[visit.place]}.`)
  const o = s.onei
  const rising = visit.scene?.pose === 'rise'
  const fromLeft = rising || s.random() < 0.5
  if (rising) {
    o.x = 30 + (visit.scene?.x ?? 0.5) * 420
    o.sink.snap(110)
  } else {
    o.x = fromLeft ? -60 : 540
  }
  s.camera = s.cameraAim()
  if (!visit.scene) for (const lamp of s.lightable) lamp.level = lamp.target = 1
  s.spawn(s.tween(s, { hour: visit.to }, 60, (t) => t))
  s.spawn(s.tween(s, { curtain: 1 }, 1.1))

  if (rising) {
    yield 0.8
    s.burst('drop', o.x, GROUND, 24, 50)
    s.ripple(o.x, 2)
    o.sink.target = s.setting.wade
    s.face('closed', 'flat')
    yield 1.6
    s.ripple(o.x, 2.4)
    s.face('open', 'grin')
    o.glow.target = 1
    yield 0.8
  }
  if (visit.scene) yield* storyBeat(s, visit.scene, fromLeft)
  for (const routine of visit.routines) {
    yield* routine.run(s)
    s.settle()
    yield 0.8
  }

  // Off to the next place, on whichever side is nearer.
  s.wick.arm = 'wave'
  const exit = o.x < 240 ? -70 : 550
  s.spawn(s.walkTo(exit, 46))
  while (Math.abs(o.x - (exit < 0 ? s.camera : s.camera + s.viewWidth)) > 14) {
    if (o.x < -60 || o.x > 540) break
    yield 0
  }
  yield* s.tween(s, { curtain: 0 }, 0.9)
  s.clearSideTasks()
}

/** Tonight's authored scene: its residents turn up, the lamps get lit, and Onei does what the caption says. */
function* storyBeat(s: Stage, scene: OneiScene, fromLeft: boolean): Script {
  const { props, pose } = scene
  const o = s.onei
  s.say(scene.caption)
  const dark = s.lamps.find((lamp) => lamp.dark)
  if (props.includes('boat')) {
    const boat = s.add('boat', 70, 158, { alpha: 1 })
    s.spawn(s.tween(boat, { x: 400 }, 70, (t) => t))
  }
  if (props.includes('note')) {
    const post = s.lamps[1]
    s.add('note', post.x + 3, GROUND - 14)
  }
  if (props.includes('moths')) {
    const at = dark ?? s.lamps[s.lamps.length - 1]
    s.callMoths(at.x, at.y - 60)
    s.moths.x = at.x
    s.moths.y = at.y - 6
  }
  if (props.includes('spark')) o.hands.l.held = 'spark'
  if (props.includes('wick') && !s.setting.water) s.spawn(wickAlong(s))
  if (props.includes('wick') && s.setting.water) s.spawn(s.wickEnters(150))
  if (props.includes('tram') && s.setting.rails) s.spawn(tramVisit(s))

  // The rounds: every lamp in walking order.
  const order = [...s.lamps].sort((a, b) => (fromLeft ? a.x - b.x : b.x - a.x))
  if (pose === 'rise') order.sort((a, b) => Math.abs(a.x - o.x) - Math.abs(b.x - o.x))
  for (const [i, lamp] of order.entries()) {
    yield* tendLamp(s, lamp)
    if (props.includes('spark')) o.hands.l.held = 'spark'
    if (pose === 'lift' && i === Math.floor(order.length / 2) - 1) yield* liftHigh(s)
  }
  o.hands.l.held = null
  if (props.includes('note')) yield* readNote(s)
  if (pose === 'rest') {
    s.say(scene.caption)
    yield* s.walkTo(30 + scene.x * 420)
    o.crouch.target = 14
    s.lookAhead()
    s.face('happy', 'smile')
    if (s.wick.shown) s.look(s.wick.x, STREET)
    yield 3.2
  }
  s.settle()
}

function* wickAlong(s: Stage): Script {
  yield 1.5
  yield* s.wickEnters(s.onei.x > 240 ? 330 : 150)
  for (let i = 0; i < 4; i += 1) {
    s.wick.arm = 'wave'
    yield 1.4
    s.wick.arm = 'down'
    yield* s.wickTo(Math.max(50, Math.min(430, s.onei.x + (i % 2 ? -50 : 54))), 30)
  }
}

function* tramVisit(s: Stage): Script {
  yield 3
  if (s.place === 'tramyard' && !s.marks.includes('tram-wire')) {
    // The last tram sleeps dark in its shed until the yard's wire is mended.
    return
  }
  yield* tramArrives(s, Math.max(80, Math.min(400, s.onei.x + 90)))
  yield 1.5
  yield* tramLeaves(s)
}

function* liftHigh(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(240)
  s.pose('l', -40, -26, -1.9)
  s.pose('r', 40, -26, -1.24)
  s.face('closed', 'flat')
  o.crouch.target = 8
  yield 0.9
  s.gate.target = 1
  o.crouch.target = -10
  s.pose('l', -44, -72, -1.75)
  s.pose('r', 44, -72, -1.39)
  o.squash.kick(2)
  s.burst('dust', 240, GROUND, 18, 34)
  yield 1.4
  s.face('happy', 'grin')
  s.lookAhead()
  yield 1.6
  s.settle()
}

function* readNote(s: Stage): Script {
  const o = s.onei
  const note = s.items.find((item) => item.kind === 'note')
  if (!note) return
  yield* s.walkTo(note.x < 240 ? note.x + 62 : note.x - 62)
  const side = note.x > o.x ? 'r' : 'l'
  const way = side === 'r' ? 1 : -1
  s.look(note.x, note.y)
  s.grab(side, note.x, note.y, way > 0 ? 0.5 : Math.PI - 0.5)
  o.hands[side].open.target = 0.8
  yield 0.9
  o.hands[side].open.target = 0.1
  s.carry(note, side, 0, -4)
  s.pose(side, way * 36, -34, -Math.PI / 2 - way * 0.35)
  yield 0.7
  o.lookY.target = 0
  for (const x of [0.4, 0.8, 0.4, 0.8]) {
    o.lookX.target = way * x
    yield 0.45
  }
  s.face('happy', 'smile')
  s.waft('heart', o.x, s.headY + 4)
  yield 1.4
  // Tucked away behind the shell.
  s.pose(side, way * 34, -22, way > 0 ? 2.6 : 0.54)
  yield* s.tween(note, { scale: 0 }, 0.5)
  s.drop(note)
}
