/** The routines that need water: fishing, a paper boat and the big visitors. */
import { easeOut } from './motion'
import { center } from './moves'
import { GROUND, WATER_LINE, type Script, type Stage } from './stage'

/** The rod slides out, swings back and drops the float at `x`. */
function* cast(s: Stage, x: number): Script {
  const o = s.onei
  const { rod } = o
  o.crouch.target = 7
  s.pose('l', -30, -26)
  s.pose('r', 38, -40, -0.75)
  o.hands.r.open.target = 0.1
  rod.line = 'hang'
  rod.length = 14
  rod.angle.target = -1.1
  rod.out.target = 1
  yield 1
  // Back, and over.
  rod.angle.target = -2.2
  o.tilt.target = -0.08
  s.pose('r', 26, -58, -1.7)
  yield 0.5
  const [x0, y0] = s.lineEnd()
  Object.assign(rod, { line: 'led', endX: x0, endY: y0 })
  rod.angle.target = -0.45
  o.tilt.target = 0.05
  s.pose('r', 42, -36, -0.5)
  let t = 0
  while (t < 1) {
    yield 0
    t = Math.min(1, t + s.dt / 0.75)
    rod.endX = x0 + (x - x0) * t
    rod.endY = y0 + (WATER_LINE + 1 - y0) * t * t - Math.sin(t * Math.PI) * 26
  }
  rod.line = 'water'
  rod.dip.snap(0)
  rod.dip.kick(14)
  s.burst('drop', x, WATER_LINE, 5, 18)
  s.ripple(x, 0.8)
  o.tilt.target = 0
  s.look(x, WATER_LINE)
}

/** The float dips a few times before it goes under. */
function* nibble(s: Stage, times: number): Script {
  const { rod } = s.onei
  for (let i = 0; i < times; i += 1) {
    s.ripple(rod.endX, 0.5)
    rod.dip.kick(16)
    rod.bend.kick(2.4)
    yield 0.6 + s.random() * 0.4
  }
}

export function* fishing(s: Stage): Script {
  const o = s.onei
  const { rod } = o
  yield* s.walkTo(center(s))
  s.say('Onei tries a little fishing.')
  s.face('open', 'smile')
  const float = o.x + 92
  yield* cast(s, float)
  yield 1.5
  s.face('open', 'flat')
  yield* nibble(s, 2)
  s.face('wide', 'o')
  rod.dip.target = 7
  rod.bend.target = 0.8
  s.ripple(float, 1.1)
  yield 0.55
  // The strike.
  const roll = s.random()
  const kind = roll < 0.35 ? 'boot' : roll < 0.7 ? 'fish' : 'bottle'
  const item = s.add(kind, float, WATER_LINE + 6)
  s.carry(item, 'hook', 0, kind === 'boot' ? 11 : 8)
  item.held = 1
  s.burst('drop', float, WATER_LINE, 16, 36)
  s.ripple(float, 1.6)
  Object.assign(rod, { line: 'led', endY: WATER_LINE + 2 })
  s.pose('r', 34, -52, -1.2)
  o.tilt.target = -0.07
  rod.angle.target = -1.2
  s.spawn(s.tween(rod, { endX: o.x + 66, endY: GROUND - 74 }, 0.7, easeOut))
  yield 0.7
  rod.length = 24
  rod.line = 'hang'
  rod.dip.snap(0)
  rod.bend.target = 0.3
  rod.swing.snap(0.35)
  s.look(o.x + 66, GROUND - 70)
  o.tilt.target = 0
  yield 1
  // Swung over to the free claw.
  s.pose('r', 22, -56, -2)
  rod.angle.target = -2.1
  s.pose('l', -36, -46, -1.5)
  o.hands.l.open.target = 0.9
  s.look(o.x - 30, GROUND - 60)
  yield 0.8
  s.carry(item, 'l', 0, kind === 'boot' ? -4 : -3)
  o.hands.l.open.target = 0.3
  rod.bend.target = 0
  yield 0.6
  rod.out.target = 0
  s.rest('r')
  if (kind === 'boot') yield* keepBoot(s, item)
  else if (kind === 'fish') yield* freeFish(s, item)
  else yield* openBottle(s, item)
}

type Caught = Parameters<Stage['drop']>[0]

/** Back into the water with a splash. */
function* returnToSea(s: Stage, item: Caught, x: number, height: number): Script {
  s.release(item)
  yield* s.toss(item, x, WATER_LINE + 5, height, 1, x < s.onei.x ? -5 : 5)
  s.drop(item)
  s.burst('drop', x, WATER_LINE, 12, 28)
  s.ripple(x, 1.3)
}

function* keepBoot(s: Stage, item: Caught): Script {
  const o = s.onei
  s.say('A boot. Someone will be missing that.')
  s.face('open', 'flat')
  o.tilt.target = 0.07
  yield 2
  o.tilt.target = 0
  // On top, in front of the crest.
  s.pose('l', -22, -66, -1)
  yield 0.6
  s.carry(item, 'shell', 32, 14)
  s.rest('l')
  o.squash.kick(-1.5)
  o.lookX.target = 0
  o.lookY.target = -1
  yield 0.9
  s.say('It is a very small hat.')
  s.face('happy', 'grin')
  o.tilt.target = -0.07
  yield 0.8
  o.tilt.target = 0.07
  yield 1.1
  s.face('wide', 'o')
  o.tilt.target = 0.14
  yield 0.25
  yield* returnToSea(s, item, o.x + 62, 12)
  o.tilt.target = 0
  s.look(o.x + 62, WATER_LINE)
  s.face('open', 'flat')
  yield 1.2
}

function* freeFish(s: Stage, item: Caught): Script {
  const o = s.onei
  s.say('A very small fish. Onei lets it go.')
  s.face('wide', 'smile')
  s.look(item.x, item.y)
  yield 1.5
  s.face('happy', 'smile')
  yield 0.8
  s.pose('l', -44, -30, -2.4)
  o.hands.l.open.target = 1
  o.tilt.target = -0.06
  yield 0.45
  yield* returnToSea(s, item, o.x - 84, 24)
  s.look(o.x - 84, WATER_LINE)
  s.pose('l', -46, -58, -1.8)
  yield 0.7
  // One more jump, to say thanks.
  const thanks = s.add('fish', o.x - 92, WATER_LINE + 6, { flip: true, rot: 0.7 })
  s.burst('drop', o.x - 92, WATER_LINE, 8, 22)
  yield* s.toss(thanks, o.x - 126, WATER_LINE + 6, 22, 0.9, -1.5)
  s.burst('drop', o.x - 126, WATER_LINE, 8, 22)
  s.ripple(o.x - 126)
  s.drop(thanks)
  yield 0.8
}

function* openBottle(s: Stage, item: Caught): Script {
  const o = s.onei
  s.say('A letter in a bottle. It smells of the sea.')
  s.look(item.x, item.y)
  s.face('wide', 'o')
  yield 1.2
  s.pose('r', -8, -56, -2.4)
  yield 0.6
  item.phase = 1
  const letter = s.add('note', item.x, item.y - 8, { scale: 0.3 })
  s.carry(letter, 'r', 0, -4)
  s.spawn(s.tween(letter, { scale: 1.1 }, 0.4))
  o.squash.kick(1)
  s.pose('r', 34, -36, -1.9)
  yield 0.7
  s.look(letter.x, letter.y)
  s.face('open', 'smile')
  for (const x of [0.35, 0.8, 0.35, 0.8]) {
    o.lookX.target = x
    yield 0.55
  }
  s.face('happy', 'smile')
  o.glow.target = 1.1
  s.waft('heart', o.x + 10, s.headY + 8)
  yield 1.4
  s.say('Onei puts it back, for whoever is next.')
  s.pose('r', -8, -56, -2.4)
  yield 0.6
  item.phase = 0
  s.drop(letter)
  s.rest('r')
  yield 0.4
  s.pose('l', -46, -56, -2)
  yield 0.35
  yield* returnToSea(s, item, o.x - 96, 26)
  yield 0.6
}

/** Rare: the catch is bigger than the fisher. */
export function* bigFish(s: Stage): Script {
  const o = s.onei
  const { rod } = o
  yield* s.walkTo(center(s))
  s.say('Onei tries a little fishing.')
  const x = o.x + 92
  yield* cast(s, x)
  yield 1
  yield* nibble(s, 2)
  s.say('Something is pulling on the line.')
  rod.dip.target = 9
  for (let i = 0; i < 5; i += 1) {
    const pull = i % 2 === 0
    s.face(pull ? 'wide' : 'closed', pull ? 'o' : 'flat')
    rod.bend.target = pull ? 1.5 : 0.9
    rod.angle.target = pull ? -0.3 : -0.9
    o.tilt.target = pull ? 0.11 : -0.12
    o.crouch.target = pull ? 4 : 13
    s.pose('r', pull ? 46 : 30, pull ? -30 : -46, pull ? -0.3 : -0.9)
    s.pose('l', pull ? -34 : -44, pull ? -50 : -30)
    if (pull) s.spawn(s.tween(o, { x: o.x + 6 }, 0.35))
    s.burst('drop', rod.endX, WATER_LINE, 9, 30)
    s.ripple(rod.endX, 1.3)
    if (!s.calm) s.shake = 0.5
    yield 0.7
  }
  s.face('wide', 'o')
  const up = o.x + 118
  const fish = s.add('bigfish', up, WATER_LINE + 44, { rot: 1.1, flip: true, behind: true })
  rod.bend.target = 0
  rod.bend.kick(-9)
  rod.out.target = 0
  o.tilt.target = -0.15
  s.rest('r')
  s.burst('drop', up, WATER_LINE, 34, 70)
  s.ripple(up, 2.4)
  s.say('It was pulling much harder than Onei.')
  // Follows its own arc, nose first.
  const seconds = 2.5
  let t = 0
  while (t < 1) {
    yield 0
    t = Math.min(1, t + s.dt / seconds)
    const high = 138
    fish.x = up - 84 * t
    fish.y = WATER_LINE + 44 - high * 4 * t * (1 - t)
    const slope = Math.atan2(-high * 4 * (1 - 2 * t), 84)
    fish.rot = -slope * 0.82
    fish.phase = 1 - 2 * t
    s.look(fish.x, fish.y)
    if (!s.calm && s.random() < s.dt * 22) s.burst('drop', fish.x + 26, fish.y + 8, 1, 8)
  }
  s.drop(fish)
  s.burst('drop', up - 84, WATER_LINE, 34, 74)
  s.ripple(up - 84, 2.6)
  if (!s.calm) s.shake = 0.8
  o.squash.kick(3)
  o.tilt.target = 0
  yield 0.6
  o.crouch.target = 0
  s.face('closed', 'flat')
  yield 0.8
  s.look(up, WATER_LINE)
  s.face('happy', 'grin')
  for (let i = 0; i < 4; i += 1) {
    s.pose('r', i % 2 ? 40 : 52, -66, i % 2 ? -1.7 : -1)
    yield 0.32
  }
  yield 0.6
}

export function* paperBoat(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(Math.max(170, center(s)))
  const boat = s.add('paperboat', o.x - 72, WATER_LINE + 8, { scale: 0 })
  s.spawn(s.tween(boat, { scale: 1 }, 0.4))
  s.pose('l', -44, -14, 2.2)
  s.look(boat.x, boat.y)
  s.say('A paper boat, but no wind.')
  yield 0.7
  s.rest('l')
  yield 1.2
  s.face('open', 'flat')
  yield 0.8
  for (let i = 0; i < 3; i += 1) {
    // In, and out.
    s.face('closed', 'o')
    s.pose('l', -48, -60, -2)
    o.crouch.target = 2
    o.tilt.target = 0.07
    o.squash.kick(2.4)
    yield 0.7
    o.crouch.target = 15
    o.tilt.target = -0.15
    s.face('closed', 'o')
    s.spawn(s.tween(boat, { x: boat.x - 7 - i * 6 }, 1.5, easeOut))
    for (let puff = 0; puff < 4; puff += 1) {
      s.blow(o.x - 9, GROUND - 14 + s.setting.wade, -78, 7, 3)
      if (puff % 2) s.ripple(boat.x + 6, 0.8)
      yield 0.13
    }
    yield 0.3
  }
  s.say('Off it goes.')
  s.face('happy', 'grin')
  o.tilt.target = 0
  o.crouch.target = 0
  s.spawn(s.tween(boat, { x: s.camera - 40 }, 4.2, (t) => t))
  for (let i = 0; i < 7; i += 1) {
    s.look(boat.x, boat.y)
    s.pose('l', i % 2 ? -38 : -50, -64, i % 2 ? -1.4 : -2.1)
    yield 0.42
  }
  s.rest()
  yield 1
}

/** Rare: something as big as Onei goes by, far out. */
export function* oldFriend(s: Stage): Script {
  const o = s.onei
  yield* s.walkTo(center(s))
  s.say('Something very large is going by, a long way out.')
  o.lookX.target = -1
  o.lookY.target = -0.4
  const friend = s.add('leviathan', o.x - 175, 102, { behind: true, alpha: 0 })
  s.spawn(s.tween(friend, { alpha: 1 }, 2.4))
  s.spawn(s.tween(friend, { x: o.x + 200 }, 17, (t) => t))
  while (friend.x < o.x - 105) {
    yield 0
    s.look(friend.x + 70, 84)
  }
  s.face('wide', 'smile')
  o.crouch.target = -9
  for (let i = 0; i < 8; i += 1) {
    s.pose('l', i % 2 ? -34 : -50, -70, i % 2 ? -1.3 : -2.1)
    s.look(friend.x + 74, 80)
    if (i === 3) {
      s.spawn(s.tween(friend, { phase: 1 }, 1.4))
      s.say('An old friend.')
      s.face('happy', 'grin')
      o.glow.target = 1.2
    }
    yield 0.42
  }
  s.rest('l')
  o.crouch.target = 0
  while (friend.x < o.x + 60) {
    yield 0
    s.look(friend.x + 74, 84)
  }
  s.spawn(s.tween(friend, { phase: 0 }, 1.6))
  s.face('happy', 'smile')
  yield 1.4
  yield* s.tween(friend, { alpha: 0 }, 2)
  s.drop(friend)
}
