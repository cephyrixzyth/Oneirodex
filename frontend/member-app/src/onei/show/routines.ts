/**
 * What Onei gets up to between lamps: small routines that come round in a new
 * order every time, and rare ones worth staying for. Each reads like stage
 * directions (see stage.ts). They change nothing in the story.
 */
import type { OneiPlace } from '../story'
import type { OneiWeather } from '../oneiClock'
import { easeIn, easeOut } from './motion'
import { SETTINGS } from './settings'
import { GROUND, STREET, WATER_LINE, type Lamp, type Script, type Side, type Stage } from './stage'

export interface Routine {
  id: string
  /** Comes up seldom, however long the show runs. */
  rare?: boolean
  fits?: (place: OneiPlace, weather: OneiWeather, today: Date) => boolean
  run: (s: Stage) => Script
}

const wet = (place: OneiPlace) => SETTINGS[place].water
const dry = (place: OneiPlace) => !SETTINGS[place].water

/** Somewhere near by with room for a routine on both sides. */
function center(s: Stage): number {
  const { x } = s.onei
  if (x > 130 && x < 350) return x
  const inward = 40 + s.random() * 110
  return x < 240 ? Math.max(130, x) + inward : Math.min(350, x) - inward
}

/** Lights, or tries to light, one lamp. */
export function* tendLamp(s: Stage, lamp: Lamp): Script {
  const o = s.onei
  const from = o.x < lamp.x ? -1 : 1
  const side: Side = from < 0 ? 'r' : 'l'
  const spot = lamp.x + from * 42
  yield* s.walkTo(spot < 30 || spot > 450 ? lamp.x - from * 42 : spot)
  const hand: Side = o.x < lamp.x ? 'r' : 'l'
  const high = lamp.y < 80
  if (high) o.crouch.target = -10
  o.tilt.target = (hand === 'r' ? 1 : -1) * 0.06
  s.look(lamp.x, lamp.y)
  s.reach(hand, lamp.x + (hand === 'r' ? -9 : 9), lamp.y + 5)
  o.hands[hand].open.target = 0.6
  yield 0.75
  o.hands[hand].open.target = 0.1
  if (lamp.dark) {
    for (let i = 0; i < 2; i += 1) {
      lamp.target = 0.4
      s.burst('spark', lamp.x, lamp.y, 4, 14)
      yield 0.35
      lamp.target = 0
      yield 0.4
    }
    s.face('open', 'frown')
    o.crouch.target = 4
    yield 0.9
  } else {
    lamp.target = 1
    o.glow.target = 1
    s.burst('spark', lamp.x, lamp.y, 10, 24)
    s.face('happy', 'grin')
    yield 0.45
  }
  o.hands[side].open.target = 0.25
  s.settle()
  yield 0.15
}

function* nap(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.say('Onei sits down for just a minute.')
  s.lookAhead()
  o.crouch.target = 16
  s.reach('l', o.x - 34, GROUND - 6)
  s.reach('r', o.x + 34, GROUND - 6)
  yield 1.4
  s.face('closed', 'flat')
  o.glow.target = 0.1
  for (let i = 0; i < 4; i += 1) {
    o.crouch.target = i % 2 ? 16 : 19
    s.waft('zzz', o.x + 22, s.headY + 14)
    yield 1.1
  }
  if (!s.wick.shown) yield* s.wickEnters(o.x - 52)
  else yield* s.wickTo(o.x - 52)
  s.wick.facing = 1
  s.say('Wick tiptoes up and gives the shell a tap.')
  s.wick.arm = 'up'
  yield 0.8
  o.squash.kick(3)
  o.crouch.target = -6
  s.face('wide', 'o')
  s.burst('dust', o.x, GROUND, 12, 26)
  yield 0.9
  s.look(s.wick.x, STREET)
  s.face('happy', 'grin')
  s.wick.arm = 'wave'
  yield 1.4
  s.wick.arm = 'down'
}

function* fishing(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.say('Onei tries a little fishing.')
  o.crouch.target = 8
  o.hands.r.held = 'rod'
  s.reach('r', o.x + 40, GROUND - 26)
  s.look(o.x + 84, WATER_LINE)
  yield 1.2
  const float = o.x + 84
  s.ripple(float, 0.6)
  yield 1.8
  for (let i = 0; i < 2; i += 1) {
    s.ripple(float, 0.5)
    o.hands.r.y.kick(12)
    yield 0.7
  }
  s.face('wide', 'o')
  yield 0.5
  const roll = s.random()
  const kind = roll < 0.35 ? 'boot' : roll < 0.7 ? 'fish' : 'bottle'
  const caught = s.add(kind, float, WATER_LINE + 6)
  s.burst('drop', float, WATER_LINE, 14, 34)
  s.ripple(float, 1.4)
  s.reach('r', o.x + 34, GROUND - 62)
  yield* s.toss(caught, o.x + 6, GROUND - 78, 22, 1, 6.28)
  o.hands.r.held = null
  s.reach('r', o.x + 14, GROUND - 74)
  if (kind === 'boot') {
    s.say('A boot. Someone will be missing that.')
    s.face('open', 'flat')
    yield 1.6
    yield* s.toss(caught, o.x + 2, s.headY + 12, 14, 0.7, 0.3)
    s.say('It is a very small hat.')
    s.face('happy', 'grin')
    yield 2.4
    s.drop(caught)
  } else if (kind === 'fish') {
    s.say('A very small fish. Onei lets it go.')
    s.face('happy', 'smile')
    yield 1.8
    yield* s.toss(caught, o.x + 74, WATER_LINE + 4, 34, 1.1, 4)
    s.drop(caught)
    s.burst('drop', o.x + 74, WATER_LINE, 10, 26)
    s.ripple(o.x + 74)
    s.look(o.x + 74, WATER_LINE)
    yield 1
  } else {
    s.say('A letter in a bottle. It smells of the sea.')
    s.face('open', 'o')
    yield 2.6
    s.face('happy', 'smile')
    s.waft('heart', o.x + 10, s.headY + 8)
    yield 1.2
    s.drop(caught)
  }
}

function* bigFish(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.say('Something is pulling on the line.')
  o.hands.r.held = 'rod'
  s.reach('r', o.x + 40, GROUND - 26)
  s.look(o.x + 84, WATER_LINE)
  yield 1.4
  const x = o.x + 96
  for (let i = 0; i < 4; i += 1) {
    s.face('wide', i % 2 ? 'flat' : 'o')
    o.tilt.target = i % 2 ? 0.1 : -0.08
    s.reach('r', o.x + 40, GROUND - (i % 2 ? 20 : 44))
    s.burst('drop', x, WATER_LINE, 8, 30)
    s.ripple(x, 1.3)
    if (!s.calm) s.shake = 0.6
    yield 0.65
  }
  const fish = s.add('bigfish', o.x + 142, WATER_LINE + 40, { rot: 1.1, flip: true, behind: true })
  s.burst('drop', x, WATER_LINE, 26, 60)
  s.spawn(s.tween(fish, { rot: -1.2 }, 2.2))
  o.hands.r.held = null
  s.rest('r')
  s.face('wide', 'o')
  s.say('It was pulling much harder than Onei.')
  s.look(x, 40)
  yield* s.toss(fish, x - 26, WATER_LINE + 44, 128, 2.3)
  s.drop(fish)
  s.burst('drop', x - 26, WATER_LINE, 26, 60)
  s.ripple(x - 26, 2.4)
  o.squash.kick(2)
  yield 1.4
  s.face('happy', 'grin')
  o.hands.l.x.target = -40
  o.hands.l.y.target = -66
  for (let i = 0; i < 3; i += 1) {
    o.hands.l.x.target = i % 2 ? -34 : -48
    yield 0.35
  }
  yield 0.6
}

function* sneeze(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.callMoths(o.x + 90, s.headY - 20)
  s.moths.x = o.x + 16
  s.moths.y = s.headY + 8
  s.say('The moths want to see Onei’s nose up close.')
  s.look(o.x + 10, s.headY)
  yield 2.4
  s.moths.x = o.x
  s.moths.y = GROUND - 44
  yield 1
  for (let i = 0; i < 3; i += 1) {
    s.face('closed', 'o')
    o.tilt.target = -0.05 * (i + 1)
    o.crouch.target = -3 * (i + 1)
    yield 0.5
    if (i < 2) {
      s.face('wide', 'flat')
      yield 0.35
    }
  }
  o.squash.kick(-5)
  o.crouch.target = 12
  o.tilt.target = 0.1
  s.face('closed', 'grin')
  if (!s.calm) s.shake = 1
  s.burst('puff', o.x, GROUND - 38, 26, 90)
  s.moths.x = o.x + 260
  s.moths.y = 40
  for (const lamp of s.lamps) lamp.target = 0
  s.say('A sneeze. The lights go out all along the street.')
  yield 1.5
  s.moths.shown = false
  s.face('wide', 'flat')
  o.crouch.target = 0
  o.tilt.target = 0
  o.lookX.target = -1
  yield 0.8
  o.lookX.target = 1
  yield 0.9
  s.say('Nobody saw that.')
  o.hands.l.y.target = -50
  o.hands.r.y.target = -50
  const order = [...s.lightable].sort((a, b) => Math.abs(a.x - o.x) - Math.abs(b.x - o.x))
  s.face('open', 'smile')
  for (const lamp of order) {
    o.hands.l.open.target = 0
    o.hands.r.open.target = 0
    yield 0.14
    o.hands.l.open.target = 0.8
    o.hands.r.open.target = 0.8
    s.look(lamp.x, lamp.y)
    lamp.target = 1
    s.burst('spark', lamp.x, lamp.y, 6)
    yield 0.4
  }
}

function* juggle(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.say('Onei has been practising.')
  s.face('open', 'smile')
  const fruit = [0, 1, 2].map((i) => s.add('fruit', o.x, GROUND - 40, { phase: i }))
  s.reach('l', o.x - 30, GROUND - 48)
  s.reach('r', o.x + 30, GROUND - 48)
  let t = 0
  const loop = 1.8
  while (t < loop * 4) {
    yield 0
    t += s.dt
    fruit.forEach((item, i) => {
      const beat = (t / loop + i / 3) % 1
      const across = beat < 0.5
      const k = across ? beat * 2 : beat * 2 - 1
      item.x = o.x + (across ? -30 + 60 * k : 30 - 60 * k)
      item.y = GROUND - 54 - Math.sin(k * Math.PI) * (across ? 48 : 58)
      item.rot += s.dt * 4
    })
    s.look(fruit[0].x, fruit[0].y)
    o.hands.l.y.target = -48 - Math.sin(t * 7) * 5
    o.hands.r.y.target = -48 + Math.sin(t * 7) * 5
  }
  s.face('wide', 'o')
  s.spawn(s.toss(fruit[1], o.x - 58, STREET - 3, 10, 0.8))
  s.spawn(s.toss(fruit[2], o.x + 62, STREET - 3, 14, 0.9))
  yield* s.toss(fruit[0], o.x + 2, s.headY + 16, 26, 0.6)
  o.squash.kick(-4)
  s.face('closed', 'flat')
  s.burst('spark', o.x, s.headY + 12, 10)
  s.say('Nearly.')
  yield* s.toss(fruit[0], o.x + 30, STREET - 3, 12, 0.6)
  yield 1.4
  s.face('happy', 'grin')
  yield 1
  yield* fade(s, fruit)
}

function* fade(s: Stage, items: Array<{ alpha: number }>): Script {
  for (const item of items) s.spawn(s.tween(item, { alpha: 0 }, 0.6))
  yield 0.7
}

function* storyTime(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.spawn(s.wickEnters(o.x + 58))
  s.say('Story time. The book is a little small.')
  o.crouch.target = 6
  const book = s.add('book', o.x + 24, GROUND - 14, { scale: 0 })
  s.spawn(s.tween(book, { scale: 1.15, x: o.x }, 0.7))
  s.reach('l', o.x - 25, GROUND - 14)
  s.reach('r', o.x + 25, GROUND - 14)
  yield 2
  s.wick.facing = -1
  s.wick.sitting = true
  for (let i = 0; i < 4; i += 1) {
    s.look(o.x + (i % 2 ? 24 : -24), GROUND)
    s.face('open', i % 2 ? 'smile' : 'o')
    yield 1.1
    s.burst('dust', o.x + 12, GROUND - 14, 2, 6)
  }
  s.face('wide', 'o')
  s.say('This is the good part.')
  yield 1.6
  s.face('happy', 'grin')
  s.waft('heart', s.wick.x, STREET - 18)
  yield 1.6
  s.wick.sitting = false
  s.drop(book)
}

function* kite(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  const w = s.wick
  s.say('Good wind tonight.')
  const item = s.add('kite', s.camera - 10, 70, { phase: 1 })
  const start = o.x - 110
  yield* s.wickEnters(start, 44)
  w.arm = 'up'
  let t = 0
  s.spawn(s.wickTo(o.x + 60, 26))
  while (t < 6) {
    yield 0
    t += s.dt
    const wantX = w.x - 26 + Math.sin(t * 1.3) * 8
    const wantY = 38 + Math.sin(t * 2.1) * 7
    item.x += (wantX - item.x) * Math.min(1, s.dt * 2)
    item.y += (wantY - item.y) * Math.min(1, s.dt * 2)
    item.rot = Math.sin(t * 2.7) * 0.25
    s.look(item.x, item.y)
  }
  s.face('wide', 'o')
  yield* s.tween(item, { x: o.x + 6, y: s.headY + 2, rot: 0.6 }, 0.7, easeIn)
  item.phase = 0
  o.squash.kick(-2)
  s.say('The kite has landed on something.')
  o.lookX.target = 0
  o.lookY.target = -1
  yield 1.4
  s.reach('r', o.x + 12, s.headY + 2)
  yield 0.9
  s.reach('r', w.x - 8, STREET - 20)
  s.look(w.x, STREET)
  s.spawn(s.tween(item, { x: w.x - 6, y: STREET - 16, rot: 0 }, 1))
  yield 1.1
  s.face('happy', 'grin')
  s.rest('r')
  w.arm = 'wave'
  s.waft('heart', w.x, STREET - 20)
  yield 1.6
  s.drop(item)
  w.arm = 'down'
}

function* shootingStar(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.say('Onei counts the stars and loses its place.')
  o.crouch.target = 10
  o.lookY.target = -1
  for (const x of [-0.6, 0.1, 0.7]) {
    o.lookX.target = x
    o.hands.r.x.target = 26 + x * 14
    o.hands.r.y.target = -64
    yield 0.9
  }
  const star = s.add('shootingstar', o.x - 120, 8, { behind: true, rot: 0.36 })
  s.face('wide', 'o')
  yield* s.tween(star, { x: o.x + 130, y: 66 }, 1.1, (t) => t)
  s.drop(star)
  s.rest('r')
  s.say('Quick, make a wish.')
  s.face('closed', 'smile')
  o.glow.target = 1.2
  yield 2.6
  s.face('happy', 'grin')
  yield 1
}

function* dance(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.spawn(s.wickEnters(o.x - 58))
  s.say('Somewhere a radio is playing.')
  o.lookX.target = 1
  yield 1.4
  s.face('happy', 'grin')
  for (let i = 0; i < 14; i += 1) {
    const left = i % 2 === 0
    o.tilt.target = left ? -0.13 : 0.13
    o.crouch.target = i % 2 ? 6 : 0
    o.hands.l.x.target = left ? -40 : -30
    o.hands.l.y.target = left ? -72 : -34
    o.hands.r.x.target = left ? 30 : 40
    o.hands.r.y.target = left ? -34 : -72
    o.hands.l.open.target = left ? 0.9 : 0.1
    o.hands.r.open.target = left ? 0.1 : 0.9
    s.wick.arm = left ? 'up' : 'wave'
    s.wick.facing = left ? 1 : -1
    if (i % 3 === 0) s.waft('music', o.x + (left ? -30 : 30), s.headY + 10, i % 5)
    if (i === 7) s.say('Everyone is dancing. Even the lamps.')
    s.lamps.forEach((lamp) => {
      if (!lamp.dark) lamp.target = left ? 1.15 : 0.8
    })
    yield 0.48
  }
  for (const lamp of s.lightable) lamp.target = 1
  s.wick.arm = 'down'
}

function* copycat(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  const small = s.add('crablet', s.camera - 10, STREET - 1)
  s.say('A visitor.')
  s.look(small.x, small.y)
  const walk = function* (x: number, seconds: number): Script {
    small.phase = 1
    yield* s.tween(small, { x }, seconds, (t) => t)
    small.phase = 0
  }
  yield* walk(o.x - 48, 2.6)
  s.look(small.x, small.y)
  yield 0.6
  const moves: Array<[Side, number]> = [
    ['r', 2],
    ['l', 3],
    ['r', 2],
  ]
  for (const [side, phase] of moves) {
    o.hands[side].x.target = side === 'l' ? -40 : 40
    o.hands[side].y.target = -72
    o.hands[side].open.target = 0.9
    yield 0.7
    small.phase = phase
    yield 0.7
    s.rest(side)
    small.phase = 0
    yield 0.35
  }
  s.say('It knows all the moves.')
  s.face('happy', 'grin')
  o.hands.l.y.target = -72
  o.hands.r.y.target = -72
  small.phase = 4
  o.squash.kick(2)
  yield 1.3
  s.waft('heart', small.x, small.y - 12)
  s.rest()
  yield 0.8
  small.phase = 0
  yield* walk(s.camera - 20, 2.6)
}

function* gull(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  const bird = s.add('gull', s.camera + s.viewWidth + 20, 24, { flip: true, phase: 1 })
  s.look(bird.x, bird.y)
  yield* s.tween(bird, { x: o.x + 2, y: s.headY + 3 }, 2.6, easeOut)
  bird.phase = 0
  o.squash.kick(-1.5)
  s.say('Hold very still.')
  o.lookX.target = 0
  o.lookY.target = -1
  s.face('wide', 'flat')
  yield 1.8
  o.hands.r.x.target = 20
  o.hands.r.y.target = -66
  yield 1
  bird.phase = 1
  yield* s.tween(bird, { x: o.x - 18, y: s.headY - 18 }, 0.5)
  yield* s.tween(bird, { x: o.x + 38, y: s.headY + 24 }, 0.9)
  bird.phase = 0
  s.say('It seems to like it here.')
  s.look(bird.x, bird.y)
  s.face('happy', 'smile')
  yield 2
  bird.phase = 1
  s.rest('r')
  s.face('open', 'grin')
  bird.flip = false
  yield* s.tween(bird, { x: s.camera + s.viewWidth + 30, y: 10 }, 2.2, easeIn)
  s.drop(bird)
}

function* cat(s: Stage): Script {
  const o = s.onei
  const lamp = s.lamps.reduce((a, b) => (Math.abs(b.x - 240) < Math.abs(a.x - 240) ? b : a))
  const kitty = s.add('cat', lamp.x, lamp.y - 5)
  s.say('Someone climbed up and cannot climb down.')
  yield* s.walkTo(lamp.x - 44)
  s.look(kitty.x, kitty.y)
  s.face('open', 'o')
  yield 1
  s.reach('r', lamp.x - 6, lamp.y - 1)
  o.hands.r.open.target = 0.7
  yield 1
  kitty.phase = 1
  yield* s.toss(kitty, o.x + 22, GROUND - 66, 10, 0.7)
  s.reach('r', o.x + 22, GROUND - 58)
  s.look(kitty.x, kitty.y)
  s.face('happy', 'smile')
  yield 1.2
  yield* s.toss(kitty, o.x + 4, s.headY + 15, 12, 0.7)
  s.rest('r')
  s.say('The cat has decided to stay.')
  o.lookX.target = 0
  o.lookY.target = -1
  yield 1.6
  s.drop(kitty)
  o.perch = 'cat'
  s.waft('heart', o.x + 8, s.headY)
  s.face('happy', 'grin')
  yield 2
}

function* hideAndSeek(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  yield* s.wickEnters(o.x + 60, 34)
  const w = s.wick
  w.facing = 1
  s.say('Wick counts to ten.')
  s.face('wide', 'o')
  o.lookX.target = -1
  yield 0.8
  o.lookX.target = 1
  yield 0.8
  s.reach('l', o.x - 20, GROUND)
  s.reach('r', o.x + 20, GROUND)
  o.sink.target = 58
  s.face('closed', 'smile')
  s.burst(s.setting.water ? 'drop' : 'dust', o.x, GROUND, 16, 30)
  yield 2
  s.say('Onei is very well hidden.')
  yield 0.8
  yield* s.wickTo(o.x + 20)
  w.facing = -1
  yield 0.8
  yield* s.wickTo(o.x - 40)
  w.facing = 1
  s.face('wide', 'smile')
  o.lookX.target = -1
  yield 1.2
  w.arm = 'up'
  s.say('Found you.')
  yield 0.6
  s.face('happy', 'grin')
  o.sink.target = s.setting.wade
  s.rest()
  o.squash.kick(2)
  s.burst(s.setting.water ? 'drop' : 'dust', o.x, GROUND, 16, 34)
  yield 1
  w.arm = 'wave'
  s.waft('heart', w.x, STREET - 18)
  yield 1.4
  w.arm = 'down'
}

function* paperBoat(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  const boat = s.add('paperboat', o.x - 74, WATER_LINE + 8)
  s.say('A paper boat, but no wind.')
  s.look(boat.x, boat.y)
  yield 1.6
  o.crouch.target = 12
  o.tilt.target = -0.1
  s.face('open', 'o')
  yield 0.9
  s.face('closed', 'o')
  for (let i = 0; i < 3; i += 1) {
    s.burst('puff', o.x - 30, GROUND - 14, 5, 16)
    s.spawn(s.tween(boat, { x: boat.x - 26 - i * 14 }, 1.2, easeOut))
    s.ripple(boat.x, 0.8)
    yield 1
  }
  s.say('Off it goes.')
  s.face('happy', 'grin')
  o.tilt.target = 0
  o.crouch.target = 0
  o.hands.l.y.target = -68
  yield* s.tween(boat, { x: s.camera - 30 }, 3.5, (t) => t)
}

function* umbrella(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  const w = s.wick
  s.say('Wick forgot an umbrella.')
  yield* s.wickEnters(o.x + 62, 40)
  w.facing = -1
  s.look(w.x, STREET)
  yield 1
  s.reach('r', w.x - 10, STREET - 42)
  o.hands.r.open.target = 0
  o.tilt.target = 0.08
  yield 1.2
  s.say('Onei has a spare claw.')
  s.face('happy', 'smile')
  w.arm = 'wave'
  s.waft('heart', w.x + 6, STREET - 20)
  yield 2
  w.arm = 'down'
  // They walk on together, the claw held over Wick.
  const to = Math.min(o.x + 90, 370)
  s.spawn(s.wickTo(to + 62, 17))
  yield* s.walkTo(to, 17)
  s.face('happy', 'smile')
  yield 1.4
}

function* snowOnei(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.spawn(s.wickEnters(o.x + 106))
  s.say('Enough snow for something important.')
  const build = s.add('snowcrab', o.x + 66, STREET - 4, { scale: 0, phase: 0 })
  s.look(build.x, build.y)
  for (let i = 1; i <= 3; i += 1) {
    s.reach('r', build.x - 6, build.y - 16)
    s.reach('l', o.x + 6, GROUND - 14)
    yield 0.6
    s.burst('flake', build.x, build.y - 6, 10, 16)
    build.phase = i
    yield* s.tween(build, { scale: i / 3 }, 0.5)
    s.reach('r', build.x - 16, build.y - 28)
    yield 0.4
  }
  s.rest()
  s.wick.facing = -1
  s.wick.arm = 'up'
  s.say('A perfect likeness.')
  s.face('happy', 'grin')
  o.squash.kick(2)
  yield 3
  s.wick.arm = 'down'
}

function* tea(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  yield* tramArrives(s, o.x + 84)
  s.say('The Tram Keeper has made tea.')
  const cup = s.add('cup', o.x + 58, STREET - 16)
  s.look(cup.x, cup.y)
  s.reach('r', cup.x - 6, cup.y)
  yield 1.1
  s.drop(cup)
  o.hands.r.held = 'cup'
  s.reach('r', o.x + 14, GROUND - 38)
  s.look(o.x + 10, GROUND - 38)
  yield 1.2
  s.face('closed', 'chew')
  yield 1.6
  s.say('It was a very small tea. It was perfect.')
  s.face('happy', 'smile')
  o.glow.target = 1.1
  s.waft('heart', o.x + 12, s.headY + 8)
  yield 2
  o.hands.r.held = null
  s.rest()
  yield* tramLeaves(s)
}

export function* tramArrives(s: Stage, x: number): Script {
  s.tram.x = s.camera - 100
  s.tram.shown = true
  yield* s.tween(s.tram, { x }, 3.2, easeOut)
}

export function* tramLeaves(s: Stage): Script {
  s.waft('music', s.tram.x, STREET - 40)
  yield* s.tween(s.tram, { x: s.camera + s.viewWidth + 110 }, 2.8, easeIn)
  s.tram.shown = false
}

function* tramPasses(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.say('Two rings of the bell. Mind your claws.')
  o.lookX.target = -1
  yield 0.8
  s.tram.x = s.camera - 100
  s.tram.shown = true
  s.waft('music', s.camera + 14, STREET - 40)
  o.crouch.target = -12
  s.reach('l', o.x - 40, GROUND - 78)
  s.reach('r', o.x + 40, GROUND - 78)
  s.face('wide', 'o')
  s.spawn(s.tween(s.tram, { x: s.camera + s.viewWidth + 110 }, 5.5, (t) => t))
  while (s.tram.x < o.x) {
    yield 0
    s.look(s.tram.x, STREET)
  }
  s.face('happy', 'grin')
  o.crouch.target = 0
  s.rest('l')
  for (let i = 0; i < 5; i += 1) {
    o.hands.r.x.target = i % 2 ? 34 : 50
    o.hands.r.y.target = -70
    s.look(s.tram.x, STREET)
    yield 0.4
  }
  s.rest()
  yield 1.4
  s.tram.shown = false
}

function* arcadeGame(s: Stage): Script {
  const o = s.onei
  const lamp = s.lightable[Math.floor(s.random() * s.lightable.length)] ?? s.lamps[2]
  const x = lamp.x + 26
  yield* s.walkTo(x < 240 ? x + 44 : x - 44)
  const hand: Side = o.x < x ? 'r' : 'l'
  s.say('One credit left.')
  s.look(x, GROUND - 20)
  o.crouch.target = 12
  for (let i = 0; i < 9; i += 1) {
    s.reach(hand, x + (i % 2 ? 4 : -4), GROUND - (i % 3 ? 16 : 22))
    s.face(i > 5 ? 'wide' : 'open', i > 5 ? 'grin' : 'flat')
    if (i % 2) s.burst('spark', x, GROUND - 26, 2, 14, i % 5)
    yield 0.32
  }
  const won = s.random() < 0.4
  const sign = s.add('text', x, GROUND - 52, { text: won ? 'YOU WIN' : 'GAME OVER', scale: 0 })
  yield* s.tween(sign, { scale: 1 }, 0.3, easeOut)
  if (won) {
    s.say('A new high score. The street goes wild.')
    s.face('happy', 'grin')
    for (let i = 0; i < 5; i += 1) {
      s.burst('spark', x, GROUND - 40, 10, 40, i)
      o.hands.l.y.target = i % 2 ? -76 : -60
      o.hands.r.y.target = i % 2 ? -60 : -76
      o.crouch.target = i % 2 ? -6 : 4
      yield 0.4
    }
  } else {
    s.say('These buttons were made for smaller claws.')
    s.face('closed', 'frown')
    o.crouch.target = 18
    s.rest()
    yield 2.4
  }
  yield 0.6
  s.drop(sign)
}

/** Rare: from here the moon looks just the right size. */
function* borrowMoon(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.say('From here the moon looks just the right size.')
  o.lookX.target = 0.5
  o.lookY.target = -1
  yield 1.8
  s.reach('r', o.x + 26, GROUND - 92)
  o.hands.r.open.target = 1
  o.crouch.target = -12
  yield 1.2
  s.face('wide', 'o')
  yield* s.tween(s, { moonHeld: 1 }, 1.6)
  s.say('It comes off quite easily.')
  o.hands.r.open.target = 0.5
  o.crouch.target = 0
  s.reach('r', o.x + 22, GROUND - 52)
  s.look(o.x + 22, GROUND - 52)
  yield 1.8
  s.face('happy', 'smile')
  for (let i = 0; i < 6; i += 1) {
    s.reach('l', o.x + (i % 2 ? 8 : 16), GROUND - (i % 2 ? 46 : 58))
    s.moonShine = 1
    yield 0.35
  }
  s.say('A little polish, and back it goes.')
  s.rest('l')
  s.burst('spark', o.x + 22, GROUND - 52, 14, 30)
  yield 0.9
  s.reach('r', o.x + 26, GROUND - 92)
  o.lookY.target = -1
  yield 0.7
  yield* s.tween(s, { moonHeld: 0 }, 1.8)
  s.moonShine = 1.5
  s.rest('r')
  yield 1.8
}

/** Rare: something as big as Onei goes by, far out. */
function* oldFriend(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.say('Something very large is going by, a long way out.')
  o.lookX.target = -1
  o.lookY.target = -0.4
  const friend = s.add('leviathan', o.x - 170, 108, { behind: true, alpha: 0 })
  s.spawn(s.tween(friend, { alpha: 1 }, 2))
  s.spawn(s.tween(friend, { x: o.x + 190 }, 14, (t) => t))
  while (friend.x < o.x - 30) {
    yield 0
    s.look(friend.x, 100)
  }
  s.face('wide', 'smile')
  o.crouch.target = -8
  for (let i = 0; i < 7; i += 1) {
    o.hands.l.x.target = i % 2 ? -30 : -48
    o.hands.l.y.target = -78
    if (i === 3) {
      friend.phase = 1
      s.say('An old friend.')
      s.face('happy', 'grin')
    }
    yield 0.45
  }
  s.rest()
  o.crouch.target = 0
  o.lookX.target = 0.9
  yield 2
  yield* s.tween(friend, { alpha: 0 }, 1.6)
  s.drop(friend)
}

/** New Year's Eve and New Year's Day. */
function* fireworks(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.spawn(s.wickEnters(o.x + 56))
  s.say('Happy New Year from the lantern route.')
  o.lookY.target = -1
  s.face('happy', 'grin')
  for (let i = 0; i < 12; i += 1) {
    const x = o.x - 120 + s.random() * 240
    s.burst('firework', x, 22 + s.random() * 34, 26, 40, Math.floor(s.random() * 5))
    o.lookX.target = (x - o.x) / 120
    o.hands.l.y.target = i % 2 ? -72 : -58
    o.hands.r.y.target = i % 2 ? -58 : -72
    s.wick.arm = i % 2 ? 'up' : 'wave'
    yield 0.75
  }
  s.wick.arm = 'down'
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
