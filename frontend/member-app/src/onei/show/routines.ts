/**
 * What Onei gets up to between lamps: small routines that come round in a new
 * order every time, and rare ones worth staying for. Each reads like stage
 * directions (see stage.ts). They change nothing in the story.
 */
import type { OneiPlace } from '../story'
import type { OneiWeather } from '../oneiClock'
import { easeIn, easeInOut, easeOut } from './motion'
import { center, tramArrives, tramCrosses, tramLeaves } from './moves'
import { SETTINGS } from './settings'
import { GROUND, STREET, type Item, type Script, type Side, type Stage } from './stage'
import { bigFish, fishing, oldFriend, paperBoat } from './waterside'

export interface Routine {
  id: string
  /** Comes up seldom, however long the show runs. */
  rare?: boolean
  fits?: (place: OneiPlace, weather: OneiWeather, today: Date) => boolean
  run: (s: Stage) => Script
}

const wet = (place: OneiPlace) => SETTINGS[place].water
const dry = (place: OneiPlace) => !SETTINGS[place].water
const UP = -Math.PI / 2

function* nap(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.say('Onei sits down for just a minute.')
  s.lookAhead()
  s.face('closed', 'o')
  // A yawn and a stretch first.
  s.pose('l', -46, -64, -2)
  s.pose('r', 46, -64, -1.14)
  o.squash.kick(3)
  yield 1.2
  s.face('open', 'flat')
  o.crouch.target = 17
  s.pose('l', -38, -21, 2.3)
  s.pose('r', 38, -21, 0.84)
  o.hands.l.open.target = 0
  o.hands.r.open.target = 0
  o.lookY.target = 0.4
  yield 1.1
  s.face('closed', 'flat')
  o.glow.target = 0.1
  if (!s.wick.shown) s.spawn(s.wickEnters(o.x - 58, 24))
  else s.spawn(s.wickTo(o.x - 58, 24))
  for (let i = 0; i < 5; i += 1) {
    const inhale = i % 2 === 0
    o.crouch.target = inhale ? 16 : 19
    o.tilt.target = inhale ? 0.03 : 0.07
    s.face('closed', inhale ? 'flat' : 'o')
    if (inhale) s.waft('zzz', o.x + 22, s.headY + 14)
    yield 1.15
  }
  s.wick.facing = 1
  s.wick.gaze.target = 1
  s.say('Wick tiptoes up and gives the shell a tap.')
  yield 0.6
  s.wick.arm = 'poke'
  yield 1
  s.wick.arm = 'down'
  s.wick.jump(34)
  s.face('wide', 'o')
  o.squash.kick(5)
  o.tilt.target = 0
  o.crouch.target = -10
  o.glow.target = 1
  s.pose('l', -50, -56, -2.2)
  s.pose('r', 50, -56, -0.95)
  o.hands.l.open.target = 1
  o.hands.r.open.target = 1
  s.burst(s.setting.water ? 'drop' : 'dust', o.x, GROUND, 12, 26)
  yield 0.8
  o.crouch.target = 0
  s.look(s.wick.x, STREET)
  yield 0.7
  s.face('happy', 'grin')
  s.rest()
  s.wick.arm = 'wave'
  yield 1.6
  s.wick.arm = 'down'
}

function* sneeze(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.callMoths(o.x + 90, s.headY - 20)
  s.moths.x = o.x + 16
  s.moths.y = s.headY + 8
  s.say('The moths want to see Onei’s nose up close.')
  s.face('open', 'smile')
  s.look(o.x + 10, s.headY)
  yield 2.2
  s.moths.x = o.x + 2
  s.moths.y = GROUND - 43 + s.setting.wade
  o.lookX.target = 0
  o.lookY.target = 0.3
  yield 1.1
  s.face('open', 'flat')
  yield 0.4
  for (let i = 0; i < 3; i += 1) {
    // Ah. Ah. Ah.
    s.face('closed', 'o')
    o.tilt.target = -0.05 * (i + 1)
    o.crouch.target = -3.4 * (i + 1)
    s.moths.y -= 3
    o.squash.target = 0.7 * (i + 1)
    s.pose('l', -44 - i * 3, -46 - i * 6, -1.9 - i * 0.1)
    s.pose('r', 44 + i * 3, -46 - i * 6, -1.24 + i * 0.1)
    yield 0.55
    if (i < 2) {
      s.face('wide', 'flat')
      o.crouch.target += 2
      yield 0.35
    }
  }
  yield 0.35
  o.squash.target = 0
  o.squash.kick(-7)
  o.crouch.target = 14
  o.tilt.target = 0.1
  s.pose('l', -50, -16, 2.6)
  s.pose('r', 50, -16, 0.54)
  s.face('closed', 'grin')
  if (!s.calm) s.shake = 1
  const nose = GROUND - 22 + s.setting.wade
  s.blow(o.x + 8, nose, 190, -10, 26, 2)
  s.blow(o.x + 4, nose, 90, 16, 16, 1.6)
  s.moths.x = o.x + 260
  s.moths.y = 40
  for (const lamp of s.lamps) lamp.target = 0
  s.say('A sneeze. The lights go out all along the street.')
  yield 0.5
  s.moths.shown = false
  yield 1
  s.face('wide', 'flat')
  o.crouch.target = 0
  o.tilt.target = 0
  s.rest()
  o.lookX.target = -1
  yield 0.9
  o.lookX.target = 1
  yield 0.9
  s.say('Nobody saw that.')
  s.face('open', 'smile')
  s.pose('l', -46, -56, -1.9)
  s.pose('r', 46, -56, -1.24)
  const order = [...s.lightable].sort((a, b) => Math.abs(a.x - o.x) - Math.abs(b.x - o.x))
  for (const lamp of order) {
    const side: Side = lamp.x < o.x ? 'l' : 'r'
    o.hands[side].open.target = 0.9
    s.look(lamp.x, lamp.y)
    yield 0.24
    o.hands[side].open.target = 0
    o.hands[side].y.kick(-40)
    lamp.target = 1
    s.burst('spark', lamp.x, lamp.y, 6)
    yield 0.22
  }
  yield 0.4
}

/** Three things in the air, thrown from the inside and caught on the outside. */
const HAND_BEAT = 0.9
const DWELL = 0.62
const FLIGHT = 1.5 * HAND_BEAT - DWELL

function juggler(way: number, u: number): [number, number] {
  if (u < DWELL) {
    const k = easeInOut(u / DWELL)
    return [way * (48 - 18 * k), -46 + Math.sin((u / DWELL) * Math.PI) * 9]
  }
  const k = easeInOut((u - DWELL) / (HAND_BEAT - DWELL))
  return [way * (30 + 18 * k), -46 - Math.sin(k * Math.PI) * 2]
}

function* juggle(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.say('Onei has been practicing.')
  s.face('open', 'smile')
  const wade = o.sink.target
  const fruit: Item[] = []
  for (const side of ['l', 'r'] as Side[]) {
    const [x, y] = juggler(side === 'l' ? -1 : 1, side === 'l' ? 0 : HAND_BEAT / 2)
    s.reach(side, o.x + x, GROUND + wade + y, UP)
    o.hands[side].open.target = 0.75
  }
  yield 0.5
  for (let i = 0; i < 3; i += 1) {
    const item = s.add('fruit', o.x + (i - 1) * 6, s.headY + 20, { scale: 0 })
    s.carry(item, i === 1 ? 'r' : 'l', i * 2, -i * 3)
    s.spawn(s.tween(item, { scale: 1.1 }, 0.35))
    fruit.push(item)
    yield 0.2
  }
  yield 0.6
  for (const item of fruit) s.release(item)
  const start = fruit.map(({ x, y }) => [x, y])
  const spot = (way: number, u: number): [number, number] => {
    const [x, y] = juggler(way, u)
    return [o.x + x, GROUND + wade + y - 18]
  }
  let t = 0
  while (t < HAND_BEAT * 9) {
    yield 0
    t += s.dt
    const blend = Math.min(1, t / 0.5)
    for (const side of ['l', 'r'] as Side[]) {
      const way = side === 'l' ? -1 : 1
      const [x, y] = juggler(way, (t + (way > 0 ? HAND_BEAT / 2 : 0)) % HAND_BEAT)
      const hand = o.hands[side]
      hand.x.snap(hand.x.value + (x - hand.x.value) * blend)
      hand.y.snap(hand.y.value + (y - hand.y.value) * blend)
    }
    fruit.forEach((item, i) => {
      const half = 1.5 * HAND_BEAT
      const at = (t + i * HAND_BEAT) % (2 * half)
      const way = at < half ? -1 : 1
      const u = at % half
      let [x, y] = spot(way, Math.min(u, DWELL))
      if (u > DWELL) {
        const k = (u - DWELL) / FLIGHT
        const [toX, toY] = spot(-way, 0)
        x += (toX - x) * k
        y += (toY - y) * k - 4 * 44 * k * (1 - k)
        item.rot += s.dt * 5 * way
      }
      item.x = start[i][0] + (x - start[i][0]) * blend
      item.y = start[i][1] + (y - start[i][1]) * blend
    })
    const highest = fruit.reduce((a, b) => (b.y < a.y ? b : a))
    o.lookX.target = (highest.x - o.x) / 44
    o.lookY.target = -0.8
    o.crouch.target = Math.sin((t / HAND_BEAT) * Math.PI * 4) * 1.4
    if (t > HAND_BEAT * 6) s.face('happy', 'grin')
  }
  // The last one comes down where it wants to.
  s.face('wide', 'o')
  const [a, b, c] = fruit
  s.spawn(s.tumble(b, -46))
  s.spawn(s.tumble(c, 52))
  s.pose('l', -50, -50, -2.2)
  s.pose('r', 50, -50, -0.94)
  yield* s.toss(a, o.x + 2, s.headY + 20, 24, 0.55)
  o.squash.kick(-5)
  s.face('closed', 'flat')
  s.burst('spark', o.x, s.headY + 16, 8)
  s.say('Nearly.')
  yield* s.toss(a, o.x + 40, GROUND - 62 + wade, 16, 0.5, 3)
  s.carry(a, 'r')
  s.rest('l')
  o.crouch.target = 0
  s.pose('r', 38, -44, -1.7)
  o.hands.r.open.target = 0.3
  s.look(a.x, a.y)
  s.face('open', 'flat')
  yield 1.1
  // Well, one is left.
  s.pose('r', 35, -13, -2.75)
  s.spawn(s.tween(a, { gripX: -4, gripY: -4 }, 0.4))
  o.lookX.target = 0.3
  o.lookY.target = 0.6
  yield 0.5
  for (let i = 0; i < 6; i += 1) {
    s.face(i > 1 ? 'happy' : 'open', i % 2 ? 'flat' : 'chew')
    a.scale = Math.max(0, a.scale - 0.19)
    if (i % 2 === 0) s.burst('dust', a.x - 3, a.y, 3, 8)
    yield 0.26
  }
  s.drop(a)
  s.rest('r')
  s.face('happy', 'grin')
  yield 1.2
}

function* storyTime(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.spawn(s.wickEnters(o.x + 66))
  s.say('Story time. The book is a little small.')
  o.crouch.target = 7
  const low = GROUND + s.setting.wade
  // Fetched from behind the shell.
  s.pose('r', 46, -22, 0.3)
  yield 0.5
  const book = s.add('book', o.x + 62, low - 16, { scale: 0.4 })
  s.spawn(s.tween(book, { scale: 1.15 }, 0.35))
  s.spawn(s.tween(book, { x: o.x, y: low - 5 }, 0.8))
  s.grab('l', o.x - 13, low - 4, 0.15)
  s.grab('r', o.x + 13, low - 4, Math.PI - 0.15)
  o.hands.l.open.target = 0.15
  o.hands.r.open.target = 0.15
  o.lookY.target = 0.9
  yield 1.6
  s.wick.facing = -1
  s.wick.sitting = true
  s.wick.gaze.target = 1
  for (let i = 0; i < 4; i += 1) {
    o.lookY.target = 0.9
    for (const x of [-0.35, 0.35]) {
      o.lookX.target = x
      s.face('open', x < 0 ? 'o' : 'smile')
      yield 0.55
    }
    // Looks up to see whether Wick is listening, then turns the page.
    if (i % 2) {
      s.look(s.wick.x, STREET - 10)
      s.face('open', 'chew')
      yield 0.6
    }
    o.lookY.target = 0.9
    o.lookX.target = 0
    s.spawn(s.tween(book, { phase: i + 1 }, 0.5))
    o.hands.r.open.target = 0.6
    yield 0.5
    o.hands.r.open.target = 0.15
  }
  s.face('wide', 'o')
  o.crouch.target = -4
  o.lookY.target = 0.2
  s.look(s.wick.x, STREET - 10)
  s.say('This is the good part.')
  s.pose('r', 48, -60, -1)
  o.hands.r.open.target = 1
  s.wick.jump(22)
  yield 1.7
  o.crouch.target = 4
  s.face('happy', 'grin')
  s.waft('heart', s.wick.x, STREET - 26)
  yield 1.6
  // Shut, and away again.
  s.grab('r', o.x + 13, low - 4, Math.PI - 0.15)
  yield 0.4
  s.spawn(s.tween(book, { x: o.x + 58, y: low - 14, scale: 0 }, 0.6, easeIn))
  s.pose('r', 46, -22, 0.3)
  s.rest('l')
  yield 0.6
  s.drop(book)
  s.wick.sitting = false
  s.wick.gaze.target = 0
  s.wick.arm = 'wave'
  yield 0.9
  s.wick.arm = 'down'
}

function* kite(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  const w = s.wick
  s.say('Good wind tonight.')
  const x0 = w.shown ? w.x : s.camera - 14
  const item = s.add('kite', x0 - 24, 84, { phase: 1 })
  w.arm = 'up'
  s.spawn(
    (function* () {
      yield* s.wickEnters(o.x - 78, 40)
      w.facing = 1
      yield 0.6
      yield* s.wickTo(o.x + 64, 30)
    })(),
  )
  w.gaze.target = 1
  let t = 0
  let vx = 0
  let vy = 0
  while (t < 8) {
    yield 0
    t += s.dt
    // The wind carries it, the string pulls it along behind Wick.
    const wantX = w.x - 34 + Math.sin(t * 1.3) * 14
    const wantY = 34 + Math.sin(t * 2.1) * 9
    vx += ((wantX - item.x) * 5 - vx * 3.2) * s.dt
    vy += ((wantY - item.y) * 5 - vy * 3.2) * s.dt
    item.x += vx * s.dt
    item.y += vy * s.dt
    item.rot = Math.max(-0.7, Math.min(0.7, vx * 0.012 + Math.sin(t * 3.1) * 0.12 + 0.2))
    s.look(item.x, item.y)
    if (t > 5) s.face('open', 'smile')
  }
  s.face('wide', 'o')
  s.spawn(s.tween(item, { phase: 0 }, 0.8))
  yield* s.tween(item, { x: o.x + 6, y: s.headY - 2, rot: 0.9 }, 0.75, easeIn)
  s.carry(item, 'shell', 36, 1)
  item.held = 0.99
  o.squash.kick(-2.4)
  s.burst('dust', o.x + 6, s.headY + 4, 5, 12)
  s.say('The kite has landed on something.')
  o.lookX.target = 0.1
  o.lookY.target = -1
  w.facing = -1
  // Wick tugs. It is stuck.
  for (let i = 0; i < 3; i += 1) {
    w.jump(26)
    item.rot += i % 2 ? 0.2 : -0.2
    o.tilt.target = 0.05
    yield 0.28
    o.tilt.target = 0
    yield 0.32
  }
  s.pose('r', 28, -64, -2.2)
  o.hands.r.open.target = 1
  yield 0.7
  o.hands.r.open.target = 0.1
  s.carry(item, 'r', 0, 0)
  s.face('open', 'smile')
  yield 0.5
  s.pose('r', 50, -52, -1)
  s.look(w.x, STREET - 10)
  yield 0.6
  s.grab('r', w.x - 12, STREET - 30, 0.7)
  o.tilt.target = 0.08
  o.crouch.target = 6
  yield 0.9
  s.release(item)
  o.hands.r.open.target = 0.9
  s.spawn(s.tween(item, { x: w.x - 7, y: STREET - 30, rot: -0.2 }, 0.3))
  yield 0.35
  s.face('happy', 'grin')
  s.settle()
  s.face('happy', 'grin')
  s.look(w.x, STREET - 10)
  s.waft('heart', w.x, STREET - 30)
  w.jump()
  yield 0.6
  w.jump()
  yield 0.9
  // And up it goes again.
  item.phase = 1
  s.spawn(s.wickTo(s.camera + s.viewWidth + 40, 40))
  yield* s.tween(item, { x: s.camera + s.viewWidth + 30, y: 30, rot: 0.4 }, 3, easeIn)
  s.drop(item)
  w.arm = 'down'
  w.shown = false
}

function* shootingStar(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.say('Onei counts the stars and loses its place.')
  o.crouch.target = 8
  o.lookY.target = -1
  for (const [i, x] of [-0.5, 0, 0.5, 0.9].entries()) {
    o.lookX.target = x
    s.pose('r', 34 + x * 14, -62 + Math.abs(x) * 6, UP + x * 0.7)
    o.hands.r.open.target = 0
    s.face('open', i % 2 ? 'smile' : 'chew')
    yield 0.35
    const [tx, ty] = s.clawTip('r')
    s.burst('spark', tx, ty, 2, 5)
    yield 0.45
  }
  // Which one was that?
  s.face('open', 'flat')
  o.tilt.target = 0.09
  s.pose('r', 20, -60, -2.5)
  yield 1.1
  o.tilt.target = 0
  s.rest('r')
  const star = s.add('shootingstar', o.x - 150, 4, { behind: true, rot: 0.24 })
  s.spawn(s.tween(star, { x: o.x + 210, y: 92 }, 1.5, (t) => t))
  s.face('wide', 'o')
  o.crouch.target = -6
  let t = 0
  while (t < 1.4) {
    yield 0
    t += s.dt
    s.look(star.x, star.y)
    if (!s.calm && s.random() < s.dt * 30) s.burst('ember', star.x - 8, star.y - 2, 1, 5)
  }
  s.drop(star)
  s.say('Quick, make a wish.')
  s.lookAhead()
  o.crouch.target = 5
  s.face('closed', 'smile')
  // Claws together.
  s.pose('l', -30, -14, -0.55)
  s.pose('r', 30, -14, -Math.PI + 0.55)
  o.hands.l.open.target = 0
  o.hands.r.open.target = 0
  o.glow.target = 1.3
  yield 2.6
  s.rest()
  o.crouch.target = 0
  s.face('happy', 'grin')
  yield 1.2
}

function* dance(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.spawn(s.wickEnters(o.x - 62))
  s.say('Somewhere a radio is playing.')
  s.waft('music', o.x + 60, s.headY + 20, 1)
  o.lookX.target = 1
  s.face('open', 'smile')
  // Finds the beat first.
  for (let i = 0; i < 4; i += 1) {
    o.crouch.target = i % 2 ? 0 : 4
    yield 0.4
  }
  s.face('happy', 'grin')
  const home = o.x
  const beat = 0.5
  let t = 0
  let last = -1
  while (t < beat * 20) {
    yield 0
    t += s.dt
    const at = t / beat
    const count = Math.floor(at)
    const swing = Math.sin(at * Math.PI)
    const wild = at > 12
    // Weight goes down on every beat and over on every other one.
    o.crouch.target = 3 - Math.abs(Math.cos(at * Math.PI)) * 6
    o.tilt.target = swing * 0.12
    o.lookX.target = swing * 0.6
    if (wild) {
      // Claws overhead, clapping.
      const clap = Math.abs(Math.cos(at * Math.PI))
      s.pose('l', -30 - 16 * clap, -66, -1.2 - clap * 0.8)
      s.pose('r', 30 + 16 * clap, -66, -1.94 + clap * 0.8)
    } else {
      s.pose('l', -44 + swing * 4, -44 - swing * 24, -1.7)
      s.pose('r', 44 + swing * 4, -44 + swing * 24, -1.44)
    }
    o.hands.l.open.target = 0.5 + swing * 0.5
    o.hands.r.open.target = 0.5 - swing * 0.5
    // Side steps, two one way and two back.
    const want = home + Math.sin((at * Math.PI) / 4) * 20
    o.speed = Math.max(-30, Math.min(30, (want - o.x) * 5))
    const step = o.speed * s.dt
    o.x += step
    o.stride += step * 1.6
    if (count !== last) {
      last = count
      const left = count % 2 === 0
      if (count % 2 === 0) s.wick.facing = count % 4 ? -1 : 1
      s.wick.arm = left ? 'up' : 'wave'
      if (s.wick.pace === 0) s.wick.jump(wild ? 40 : 26)
      if (count % 3 === 0) s.waft('music', o.x + (left ? -34 : 34), s.headY + 6, count % 5)
      if (count === 12) s.say('Everyone is dancing. Even the lamps.')
      for (const [i, lamp] of s.lightable.entries()) {
        lamp.target = (i + count) % 2 ? 1.2 : 0.7
      }
    }
  }
  o.speed = 0
  for (const lamp of s.lightable) lamp.target = 1
  s.wick.arm = 'down'
  s.wick.facing = 1
  // The last pose.
  o.tilt.target = -0.12
  o.crouch.target = 8
  s.pose('l', -40, -20, 2.4)
  s.pose('r', 46, -66, -1)
  o.hands.r.open.target = 1
  yield 1.4
}

function* copycat(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  const small = s.add('crablet', s.camera - 14, STREET)
  s.say('A visitor.')
  const scuttle = function* (x: number, seconds: number): Script {
    small.phase = 1
    yield* s.tween(small, { x }, seconds, easeInOut)
    small.phase = 0
  }
  const watch = function* (seconds: number): Script {
    let t = 0
    while (t < seconds) {
      yield 0
      t += s.dt
      s.look(small.x, small.y)
    }
  }
  s.spawn(scuttle(o.x - 62, 2.6))
  yield* watch(2.7)
  o.crouch.target = 10
  s.face('wide', 'smile')
  yield 1
  s.face('open', 'smile')
  o.crouch.target = 2
  const raise = (side: Side, up: boolean) => {
    if (up) s.pose(side, side === 'l' ? -44 : 44, -68, side === 'l' ? -1.9 : -1.24)
    else s.rest(side)
    o.hands[side].open.target = up ? 0.9 : 0.25
  }
  for (const side of ['r', 'l', 'r'] as Side[]) {
    const key = side === 'l' ? 'left' : 'right'
    raise(side, true)
    o.tilt.target = side === 'l' ? -0.06 : 0.06
    yield 0.65
    s.spawn(s.tween(small, { [key]: 1 }, 0.25, easeOut))
    yield 0.65
    raise(side, false)
    o.tilt.target = 0
    yield 0.3
    s.spawn(s.tween(small, { [key]: 0 }, 0.25))
    yield 0.35
  }
  // A quick one, to catch it out.
  s.face('open', 'flat')
  yield 0.5
  o.crouch.target = 15
  yield 0.4
  s.spawn(s.tween(small, { scale: 0.8 }, 0.2))
  yield 0.4
  s.say('It knows all the moves.')
  s.face('happy', 'grin')
  o.crouch.target = -8
  o.squash.kick(3)
  raise('l', true)
  raise('r', true)
  yield 0.3
  s.spawn(s.tween(small, { left: 1, right: 1, scale: 1.05 }, 0.25, easeOut))
  yield* s.toss(small, small.x, STREET, 12, 0.45)
  yield* s.toss(small, small.x, STREET, 8, 0.35)
  s.waft('heart', small.x, small.y - 18)
  yield 0.8
  s.rest()
  o.crouch.target = 0
  s.spawn(s.tween(small, { left: 0, right: 0, scale: 1 }, 0.3))
  yield 0.6
  s.spawn(scuttle(s.camera - 24, 2.8))
  for (let i = 0; i < 6; i += 1) {
    s.pose('l', i % 2 ? -38 : -50, -62, i % 2 ? -1.4 : -2)
    s.look(small.x, small.y)
    yield 0.42
  }
  s.drop(small)
}

function* gull(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  const bird = s.add('gull', s.camera + s.viewWidth + 20, 20, { flip: true, phase: 1 })
  s.spawn(
    (function* () {
      while (bird.flip) {
        s.look(bird.x, bird.y)
        if (bird.grip) return
        yield 0
      }
    })(),
  )
  yield* s.tween(bird, { x: o.x + 26, y: s.headY - 16 }, 2.3, easeOut)
  yield* s.tween(bird, { x: o.x + 2, y: s.headY + 4 }, 0.6)
  s.carry(bird, 'shell', 32, 3)
  s.spawn(s.tween(bird, { phase: 0 }, 0.4))
  o.squash.kick(-1.8)
  s.say('Hold very still.')
  o.lookX.target = 0
  o.lookY.target = -1
  s.face('wide', 'flat')
  yield 2
  // A better place to sit, if it wants one.
  s.pose('r', 46, -56, -1.1)
  o.hands.r.open.target = 0
  o.lookX.target = 0.7
  yield 1.2
  s.release(bird)
  bird.flip = false
  yield* s.tween(bird, { phase: 1 }, 0.2)
  yield* s.tween(bird, { x: o.x + 26, y: s.headY - 14 }, 0.5)
  const [tx, ty] = s.clawTip('r')
  yield* s.tween(bird, { x: tx, y: ty }, 0.6)
  s.carry(bird, 'r', 0, -1)
  o.hands.r.y.kick(22)
  yield* s.tween(bird, { phase: 0 }, 0.3)
  s.say('It seems to like it here.')
  s.look(bird.x, bird.y)
  s.face('happy', 'smile')
  yield 1
  bird.flip = true
  yield 1.4
  // Brought down to eye level for a chat.
  s.pose('r', 42, -42, -1)
  o.crouch.target = -3
  s.face('open', 'chew')
  yield 0.8
  s.face('open', 'smile')
  yield 1
  bird.flip = false
  s.pose('r', 48, -66, -1)
  s.face('happy', 'grin')
  yield 0.35
  s.release(bird)
  s.spawn(s.tween(bird, { phase: 1 }, 0.2))
  yield* s.tween(bird, { x: s.camera + s.viewWidth + 30, y: 8 }, 2.4, easeIn)
  s.drop(bird)
}

/** Where the cat naps: on the shell, in front of the crest. */
const CAT_BED: [number, number] = [31, 19.4]

function* cat(s: Stage): Script {
  const o = s.onei
  const { cat: kitty } = s
  const lamp = s.lamps.reduce((a, b) => (Math.abs(b.x - 240) < Math.abs(a.x - 240) ? b : a))
  kitty.show(lamp.x, lamp.y - 6, -1, 'sit')
  s.say('Someone climbed up and cannot climb down.')
  yield* s.walkTo(lamp.x - 78)
  s.look(lamp.x, lamp.y)
  s.face('open', 'o')
  kitty.gaze = 0.8
  yield 1.4
  // A claw held out flat, for a step.
  s.reach('r', lamp.x - 46, lamp.y + 22, -0.5)
  o.hands.r.open.target = 0.12
  o.tilt.target = 0.07
  s.face('open', 'smile')
  yield 1.2
  yield* s.catLeap(
    () => {
      const [x, y] = s.clawTip('r')
      return [x - 4, y - 3]
    },
    16,
    0.7,
  )
  // Its weight lands, and the claw gives.
  o.hands.r.y.kick(60)
  o.tilt.kick(0.5)
  const onClaw = { on: true }
  s.spawn(
    (function* () {
      while (onClaw.on) {
        const [x, y] = s.clawTip('r')
        kitty.x = x - 4
        kitty.y = y - 3
        yield 0
      }
    })(),
  )
  yield 0.5
  kitty.pose = 'sit'
  s.face('happy', 'smile')
  o.lookY.target = -0.4
  yield 0.6
  // Carried nearer to the shell.
  s.reach('r', o.x + 44, GROUND + s.setting.wade - 52, -0.9)
  o.tilt.target = 0
  yield 1.3
  onClaw.on = false
  const bed = (x: number): [number, number] => {
    kitty.aboard = true
    const at = [kitty.x, kitty.y]
    ;[kitty.x, kitty.y] = [x, CAT_BED[1]]
    const spot = s.catAt()
    ;[kitty.x, kitty.y] = at
    kitty.aboard = false
    return spot
  }
  yield* s.catLeap(() => bed(36), 15, 0.62)
  s.catBoards(36, CAT_BED[1])
  o.squash.kick(-1.6)
  s.rest('r')
  o.lookX.target = 0
  o.lookY.target = -1
  s.face('wide', 'flat')
  yield 0.5
  kitty.pose = 'stretch'
  yield 1
  s.say('The cat has decided to stay.')
  s.face('open', 'smile')
  // Round, and round again, and down.
  yield* s.catWalk(26)
  yield* s.catWalk(36)
  yield* s.catWalk(CAT_BED[0])
  kitty.pose = 'sit'
  yield 0.6
  kitty.pose = 'groom'
  yield 1.7
  kitty.pose = 'curl'
  yield 1.2
  s.waft('heart', o.x + 8, s.headY + 4)
  s.face('happy', 'grin')
  yield 1.8
}

function* hideAndSeek(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  yield* s.wickEnters(o.x + 72, 34)
  const w = s.wick
  w.facing = 1
  w.arm = 'cover'
  s.say('Wick counts to ten.')
  s.face('wide', 'o')
  o.lookX.target = -1
  yield 0.8
  o.lookX.target = 1
  yield 0.7
  const splash = (power: number) =>
    s.burst(s.setting.water ? 'drop' : 'dust', o.x, GROUND, 16, power)
  s.pose('l', -36, -16, 2.2)
  s.pose('r', 36, -16, 0.94)
  o.sink.target = 58
  s.face('closed', 'smile')
  splash(30)
  yield 1.6
  s.say('Onei is very well hidden.')
  w.arm = 'down'
  yield 0.5
  // Up to see, and down when Wick turns round.
  const peek = function* (look: number): Script {
    o.sink.target = 35
    s.face('wide', 'flat')
    o.lookX.target = look
    yield 0.9
  }
  const duck = function* (): Script {
    o.sink.target = 60
    s.face('closed', 'smile')
    yield 0.45
  }
  yield* peek(0.9)
  w.facing = -1
  yield* duck()
  yield* s.wickTo(o.x + 30)
  yield 0.6
  yield* s.wickTo(o.x - 62)
  yield* peek(-0.9)
  w.facing = 1
  yield 0.12
  yield* duck()
  s.say('That hill was not there before.')
  w.gaze.target = 1
  yield 0.9
  yield* s.wickTo(o.x - 40, 14)
  w.arm = 'poke'
  yield 0.9
  s.say('Found you.')
  w.arm = 'up'
  w.jump()
  s.face('happy', 'grin')
  o.sink.target = s.setting.wade
  s.pose('l', -48, -64, -2)
  s.pose('r', 48, -64, -1.14)
  o.hands.l.open.target = 1
  o.hands.r.open.target = 1
  o.squash.kick(3)
  splash(36)
  yield 0.7
  w.jump()
  yield 0.6
  s.rest()
  s.look(w.x, STREET)
  w.arm = 'wave'
  s.waft('heart', w.x, STREET - 28)
  yield 1.4
  w.arm = 'down'
  w.gaze.target = 0
}

function* umbrella(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(Math.min(250, center(s)))
  const w = s.wick
  s.say('Wick forgot an umbrella.')
  w.arm = 'cover'
  yield* s.wickEnters(o.x + 64, 40)
  w.facing = -1
  w.gaze.target = 1
  s.look(w.x, STREET)
  s.face('open', 'o')
  yield 1.2
  const cover = () => {
    // Flat over the hood, sloping a little so the rain runs off.
    s.pose('r', 50, -34, 0.12)
    o.hands.r.open.target = 0
  }
  cover()
  o.tilt.target = 0.06
  const rain = { on: !s.calm }
  s.spawn(
    (function* () {
      yield 0.7
      while (rain.on) {
        const [x, y] = s.clawTip('r')
        s.burst('drop', x - 14 + s.random() * 20, y - 7, 1, 11)
        yield 0.09
      }
    })(),
  )
  yield 1
  w.arm = 'down'
  s.say('Onei has a spare claw.')
  s.face('happy', 'smile')
  yield 0.7
  w.arm = 'wave'
  s.waft('heart', w.x + 10, STREET - 30)
  yield 1.6
  w.arm = 'down'
  // They walk on together, the claw held over Wick.
  const to = Math.min(o.x + 90, 350)
  s.spawn(s.wickTo(to + 64, 18))
  yield* s.walkTo(to, 18)
  s.look(w.x, STREET)
  w.facing = -1
  s.face('happy', 'smile')
  yield 1.6
  rain.on = false
  w.gaze.target = 0
}

function* snowOnei(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(Math.min(260, center(s)))
  s.spawn(s.wickEnters(o.x - 74))
  s.say('Enough snow for something important.')
  const build = s.add('snowcrab', o.x + 74, STREET - 1, { phase: 0 })
  s.look(build.x, build.y - 10)
  o.crouch.target = 8
  o.tilt.target = 0.05
  for (let i = 1; i <= 3; i += 1) {
    // Scoop, pat, pat.
    s.reach('r', build.x - 26, GROUND + 2, 0.7)
    s.reach('l', o.x + 4, GROUND - 6, 0.5)
    o.hands.r.open.target = 0.9
    yield 0.5
    s.burst('flake', build.x, build.y - 4, 10, 18)
    s.spawn(s.tween(build, { phase: i }, 0.7, easeOut))
    for (let pat = 0; pat < 2; pat += 1) {
      s.reach('r', build.x - 34, build.y - 34 - i * 5, 0.25)
      o.hands.r.open.target = 0.1
      yield 0.26
      s.reach('r', build.x - 32, build.y - 24 - i * 5, 0.6)
      s.burst('flake', build.x - 8, build.y - 20, 3, 10)
      yield 0.24
    }
  }
  s.rest()
  o.crouch.target = 0
  o.tilt.target = -0.05
  s.face('open', 'flat')
  yield 0.9
  s.say('A perfect likeness.')
  o.tilt.target = 0
  s.wick.facing = 1
  s.wick.gaze.target = 0.6
  s.wick.arm = 'up'
  s.wick.jump()
  s.face('happy', 'grin')
  // Strikes the same pose.
  s.pose('l', -44, -58, -1.8)
  s.pose('r', 44, -58, -1.34)
  o.hands.l.open.target = 0.8
  o.hands.r.open.target = 0.8
  o.squash.kick(2)
  yield 0.7
  s.wick.jump()
  yield 2.4
  s.wick.arm = 'down'
  s.wick.gaze.target = 0
}

function* tea(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(Math.min(300, center(s)))
  s.look(s.camera, STREET)
  yield* tramArrives(s, o.x + 70)
  s.say('The Tram Keeper has made tea.')
  const cup = s.add('cup', s.tram.x + 14, STREET - 26, { scale: 0 })
  s.spawn(s.tween(cup, { scale: 1 }, 0.3))
  s.spawn(s.tween(cup, { x: s.tram.x + 11, y: STREET - 46 }, 0.7))
  yield* s.tween(s.tram, { offer: 1 }, 0.7)
  s.look(cup.x, cup.y)
  s.grab('r', cup.x, cup.y + 1, 0.4)
  o.hands.r.open.target = 0.7
  o.tilt.target = 0.07
  yield 1
  o.hands.r.open.target = 0.1
  s.carry(cup, 'r', 0, -2)
  yield 0.3
  s.spawn(s.tween(s.tram, { offer: 0 }, 0.8))
  o.tilt.target = 0
  s.pose('r', 40, -34, -1.7)
  s.look(o.x + 24, GROUND - 48)
  yield 1.1
  // Blows on it, because it is hot.
  s.face('closed', 'o')
  for (let i = 0; i < 3; i += 1) {
    s.blow(o.x + 8, GROUND - 32, 34, -14, 1)
    yield 0.25
  }
  // Sips from the corner of the mouth, one finger out.
  s.pose('r', 36, -13, -2.7)
  o.tilt.target = 0.04
  s.spawn(s.tween(cup, { gripX: -5, gripY: -5 }, 0.5))
  yield 0.6
  for (let i = 0; i < 4; i += 1) {
    s.face('closed', i % 2 ? 'flat' : 'chew')
    yield 0.4
  }
  s.pose('r', 40, -34, -1.7)
  s.spawn(s.tween(cup, { gripX: 0, gripY: -2 }, 0.4))
  o.tilt.target = 0
  s.say('It was a very small tea. It was perfect.')
  s.face('happy', 'smile')
  o.glow.target = 1.2
  s.waft('heart', o.x + 4, s.headY + 8)
  yield 1.8
  // The cup goes back.
  s.spawn(s.tween(s.tram, { offer: 1 }, 0.6))
  s.grab('r', s.tram.x + 11, STREET - 45, 0.4)
  s.look(s.tram.x + 11, STREET - 46)
  yield 1
  s.release(cup)
  s.spawn(s.tween(cup, { x: s.tram.x + 11, y: STREET - 46 }, 0.15))
  s.rest()
  yield 0.2
  s.spawn(s.tween(cup, { x: s.tram.x + 14, y: STREET - 26, scale: 0 }, 0.7))
  yield* s.tween(s.tram, { offer: 0 }, 0.7)
  s.drop(cup)
  s.spawn(tramLeaves(s))
  for (let i = 0; i < 6; i += 1) {
    s.look(s.tram.x, STREET)
    s.pose('r', i % 2 ? 40 : 52, -62, i % 2 ? -1.7 : -1.1)
    yield 0.4
  }
  yield 0.6
}

function* tramPasses(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.say('Two rings of the bell. Mind your claws.')
  o.lookX.target = -1
  s.waft('music', s.camera + 14, STREET - 40)
  yield 0.5
  s.waft('music', s.camera + 24, STREET - 36, 1)
  yield 0.6
  // Up on tiptoe, claws in, like someone holding up a hem.
  o.crouch.target = -13
  s.pose('l', -36, -62, -1.2)
  s.pose('r', 36, -62, -1.94)
  o.hands.l.open.target = 0
  o.hands.r.open.target = 0
  s.face('wide', 'flat')
  s.spawn(tramCrosses(s, 6))
  while (s.tram.x < o.x + 34) {
    yield 0
    s.look(s.tram.x, STREET)
    if (Math.abs(s.tram.x - o.x) < 40) {
      o.tilt.target = Math.sin(s.time * 14) * 0.015
      s.face('wide', 'o')
    }
  }
  o.tilt.target = 0
  s.face('happy', 'grin')
  o.crouch.target = 0
  s.rest('l')
  for (let i = 0; i < 6; i += 1) {
    s.pose('r', i % 2 ? 40 : 52, -64, i % 2 ? -1.7 : -1)
    o.hands.r.open.target = 0.8
    s.look(s.tram.x, STREET)
    yield 0.36
  }
  s.rest()
  while (s.tram.shown) yield 0
}

function* arcadeGame(s: Stage): Script {
  const o = s.onei
  const lamp = s.lightable[Math.floor(s.random() * s.lightable.length)] ?? s.lamps[2]
  const x = lamp.x + 26
  const way = x < 240 ? -1 : 1
  yield* s.walkTo(x - way * 66)
  const hand: Side = way > 0 ? 'r' : 'l'
  const other: Side = way > 0 ? 'l' : 'r'
  s.say('One credit left.')
  s.look(x, GROUND - 20)
  o.crouch.target = 9
  o.tilt.target = way * 0.08
  const down = way > 0 ? 0.55 : Math.PI - 0.55
  o.hands[hand].open.target = 0.05
  for (let i = 0; i < 14; i += 1) {
    // Up over the buttons, then a press.
    const button = [-3, 2, -1, 4][i % 4] * way
    s.grab(hand, x + button - way * 6, GROUND - 31, down)
    yield 0.12
    s.grab(hand, x + button - way * 6, GROUND - 24, down)
    const late = i > 8
    s.face(late ? 'wide' : 'open', late ? 'grin' : 'flat')
    o.tilt.target = way * 0.08 + (i % 2 ? 0.03 : -0.03)
    if (i % 2) s.burst('spark', x, GROUND - 32, 2, 14, i % 5)
    yield 0.16
  }
  o.tilt.target = 0
  const won = s.random() < 0.4
  const sign = s.add('text', x, GROUND - 64, { text: won ? 'YOU WIN' : 'GAME OVER', scale: 0 })
  s.rest()
  yield* s.tween(sign, { scale: 1.12 }, 0.25, easeOut)
  yield* s.tween(sign, { scale: 1 }, 0.12)
  if (won) {
    s.say('A new high score. The street goes wild.')
    s.face('happy', 'grin')
    for (let i = 0; i < 7; i += 1) {
      s.burst('spark', x, GROUND - 50, 10, 40, i % 5)
      s.pose('l', -46, i % 2 ? -70 : -52, -1.8)
      s.pose('r', 46, i % 2 ? -52 : -70, -1.34)
      o.hands.l.open.target = 0.9
      o.hands.r.open.target = 0.9
      o.crouch.target = i % 2 ? -8 : 5
      yield 0.34
    }
    o.crouch.target = 0
  } else {
    s.say('These buttons were made for smaller claws.')
    s.face('closed', 'frown')
    o.crouch.target = 15
    o.glow.target = 0.2
    s.pose(hand, way * 40, -20, way > 0 ? 1.1 : Math.PI - 1.1)
    s.pose(other, -way * 40, -20, way > 0 ? Math.PI - 1.1 : 1.1)
    yield 1.5
    // Looks at its own claw.
    s.face('open', 'flat')
    s.pose(hand, way * 40, -38, UP)
    o.crouch.target = 4
    s.look(o.x + way * 40, GROUND - 56)
    for (let i = 0; i < 4; i += 1) {
      o.hands[hand].open.target = i % 2 ? 0 : 0.9
      yield 0.3
    }
  }
  yield 0.5
  yield* s.tween(sign, { scale: 0 }, 0.2, easeIn)
  s.drop(sign)
}

/** Rare: from here the moon looks just the right size. */
function* borrowMoon(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.say('From here the moon looks just the right size.')
  o.lookX.target = 0.6
  o.lookY.target = -1
  o.tilt.target = 0.06
  yield 1.8
  s.pose('r', 38, -72, -1.35)
  o.hands.r.open.target = 1
  o.crouch.target = -12
  o.tilt.target = 0
  s.face('closed', 'flat')
  yield 1.1
  s.face('wide', 'o')
  o.hands.r.open.target = 0.6
  yield* s.tween(s, { moonHeld: 1 }, 1.4)
  o.squash.kick(-1.5)
  s.say('It comes off quite easily.')
  o.crouch.target = 2
  s.pose('r', 46, -34, -1.75)
  s.look(o.x + 40, GROUND - 52)
  o.glow.target = 0.9
  yield 1.6
  // A breath on it, and a rub.
  s.face('closed', 'o')
  s.blow(o.x + 12, GROUND - 34, 40, -22, 5)
  yield 0.6
  s.face('happy', 'smile')
  // Held low in front, where there is room for both claws.
  s.pose('r', 32, -8, -2.9)
  s.pose('l', -30, -10, -0.2)
  o.hands.l.open.target = 0
  o.crouch.target = -5
  o.lookX.target = 0.1
  o.lookY.target = 1
  yield 0.6
  for (let i = 0; i < 8; i += 1) {
    s.pose('l', i % 2 ? -23 : -29, i % 2 ? -17 : -6, i % 2 ? 0.05 : -0.35)
    s.moonShine = Math.max(s.moonShine, 0.4 + i * 0.09)
    if (i % 2) s.burst('spark', o.x + s.random() * 14, GROUND - 18, 2, 14)
    yield 0.24
  }
  s.say('A little polish, and back it goes.')
  s.rest('l')
  s.pose('r', 46, -34, -1.75)
  o.crouch.target = 2
  o.lookX.target = 0.7
  o.lookY.target = -0.2
  yield 0.5
  s.moonShine = 1.2
  s.burst('spark', o.x + 42, GROUND - 54, 14, 30)
  s.face('happy', 'grin')
  yield 1
  s.pose('r', 38, -72, -1.35)
  o.crouch.target = -12
  o.lookX.target = 0.6
  o.lookY.target = -1
  s.face('open', 'smile')
  yield 0.8
  o.hands.r.open.target = 1
  yield* s.tween(s, { moonHeld: 0 }, 1.6)
  s.moonShine = 1.5
  o.crouch.target = 0
  s.rest('r')
  s.face('happy', 'grin')
  yield 1.8
}

/** New Year's Eve and New Year's Day. */
function* fireworks(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.spawn(s.wickEnters(o.x + 66))
  s.say('Happy New Year from the lantern route.')
  s.wick.gaze.target = 1
  s.face('open', 'smile')
  const launch = function* (x: number, y: number, hue: number): Script {
    const rocket = s.add('rocket', x + (s.random() - 0.5) * 24, 132, { behind: true })
    let t = 0
    const [x0, y0] = [rocket.x, rocket.y]
    while (t < 1) {
      yield 0
      t = Math.min(1, t + s.dt / 0.8)
      rocket.x = x0 + (x - x0) * t
      rocket.y = y0 + (y - y0) * easeOut(t)
      if (!s.calm && s.random() < s.dt * 40) s.burst('ember', rocket.x, rocket.y + 3, 1, 4)
    }
    s.drop(rocket)
    s.ring(x, y, 22, 62, hue)
    s.ring(x, y, 12, 34, (hue + 2) % 5)
    s.look(x, y)
  }
  for (let i = 0; i < 12; i += 1) {
    const x = o.x - 120 + s.random() * 240
    s.spawn(launch(x, 20 + s.random() * 34, Math.floor(s.random() * 5)))
    if (i > 8) s.spawn(launch(o.x * 2 - x, 24 + s.random() * 30, Math.floor(s.random() * 5)))
    o.lookX.target = (x - o.x) / 120
    o.lookY.target = -1
    yield 0.8
    const bang = i % 3
    s.face(bang ? 'happy' : 'wide', bang ? 'grin' : 'o')
    o.crouch.target = i % 2 ? -4 : 1
    s.pose('l', -46, i % 2 ? -70 : -56, -1.8)
    s.pose('r', 46, i % 2 ? -56 : -70, -1.34)
    o.hands.l.open.target = o.hands.r.open.target = 0.9
    s.wick.arm = i % 2 ? 'up' : 'wave'
    if (i % 2 && s.wick.pace === 0) s.wick.jump(30)
    yield 0.25
  }
  yield 1
  s.wick.arm = 'down'
  s.wick.gaze.target = 0
}

export function isNewYear(today: Date): boolean {
  return (
    (today.getMonth() === 11 && today.getDate() === 31) ||
    (today.getMonth() === 0 && today.getDate() === 1)
  )
}

export const ROUTINES: Routine[] = [
  { id: 'nap', run: nap },
  { id: 'fishing', fits: wet, run: fishing },
  { id: 'sneeze', run: sneeze },
  { id: 'juggle', run: juggle },
  { id: 'story-time', fits: (place, weather) => dry(place) && weather !== 'rain', run: storyTime },
  { id: 'kite', fits: (place, weather) => dry(place) && weather === 'clear', run: kite },
  { id: 'shooting-star', fits: (_place, weather) => weather === 'clear', run: shootingStar },
  { id: 'dance', fits: dry, run: dance },
  { id: 'copycat', fits: dry, run: copycat },
  { id: 'gull', run: gull },
  { id: 'cat', fits: (place) => SETTINGS[place].lampStyle === 'post', run: cat },
  { id: 'hide-and-seek', fits: dry, run: hideAndSeek },
  { id: 'paper-boat', fits: wet, run: paperBoat },
  { id: 'umbrella', fits: (place, weather) => dry(place) && weather === 'rain', run: umbrella },
  { id: 'snow-onei', fits: (place, weather) => dry(place) && weather === 'snow', run: snowOnei },
  { id: 'tea', fits: (place) => SETTINGS[place].rails, run: tea },
  { id: 'tram-passes', fits: (place) => SETTINGS[place].rails, run: tramPasses },
  { id: 'arcade-game', fits: (place) => place === 'arcade', run: arcadeGame },
  { id: 'fireworks', fits: (_place, _weather, today) => isNewYear(today), run: fireworks },
  { id: 'big-fish', rare: true, fits: wet, run: bigFish },
  {
    id: 'borrow-moon',
    rare: true,
    fits: (_place, weather) => weather === 'clear',
    run: borrowMoon,
  },
  { id: 'old-friend', rare: true, fits: wet, run: oldFriend },
]
