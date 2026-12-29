/** Bits of business several routines and the story scenes share. */
import { easeIn, easeOut } from './motion'
import { STREET, type Lamp, type Script, type Side, type Stage } from './stage'

/** Somewhere near by with room for a routine on both sides. */
export function center(s: Stage): number {
  const { x } = s.onei
  if (x > 130 && x < 350) return x
  const inward = 40 + s.random() * 110
  return x < 240 ? Math.max(130, x) + inward : Math.min(350, x) - inward
}

/** Lights, or tries to light, one lamp. */
export function* tendLamp(s: Stage, lamp: Lamp): Script {
  const o = s.onei
  const from = o.x < lamp.x ? -1 : 1
  const spot = lamp.x + from * 50
  yield* s.walkTo(spot < 30 || spot > 450 ? lamp.x - from * 50 : spot)
  const hand: Side = o.x < lamp.x ? 'r' : 'l'
  const way = hand === 'r' ? 1 : -1
  o.crouch.target = lamp.y < 80 ? -10 : 0
  o.tilt.target = way * 0.06
  s.look(lamp.x, lamp.y)
  s.grab(hand, lamp.x - way * 5, lamp.y + 3, way > 0 ? -0.7 : -Math.PI + 0.7)
  o.hands[hand].open.target = 0.8
  yield 0.7
  // A snip of the claw strikes the light.
  o.hands[hand].open.target = 0
  yield 0.12
  if (lamp.dark) {
    for (let i = 0; i < 2; i += 1) {
      lamp.target = 0.4
      s.burst('spark', lamp.x, lamp.y, 4, 14)
      yield 0.3
      lamp.target = 0
      o.hands[hand].open.target = 0.7
      yield 0.3
      o.hands[hand].open.target = 0
      yield 0.12
    }
    s.face('open', 'frown')
    o.crouch.target = 4
    s.rest(hand)
    yield 0.9
  } else {
    lamp.target = 1
    o.glow.target = 1
    s.burst('spark', lamp.x, lamp.y, 10, 24)
    s.face('happy', 'grin')
    o.hands[hand].open.target = 0.6
    yield 0.45
  }
  s.settle()
  yield 0.15
}

/** Keeps the wheels turning with the ground they cover. */
function* roll(s: Stage, script: Script): Script {
  const { tram } = s
  for (;;) {
    const before = tram.x
    const step = script.next()
    tram.speed = tram.x - before
    tram.rolled += tram.speed
    if (step.done) return
    yield step.value
  }
}

export function* tramArrives(s: Stage, x: number): Script {
  s.tram.x = s.camera - 100
  s.tram.shown = true
  yield* roll(s, s.tween(s.tram, { x }, 3.2, easeOut))
}

export function* tramLeaves(s: Stage): Script {
  s.waft('music', s.tram.x + 34, STREET - 34)
  yield* roll(s, s.tween(s.tram, { x: s.camera + s.viewWidth + 110 }, 2.8, easeIn))
  s.tram.shown = false
}

export function* tramCrosses(s: Stage, seconds: number): Script {
  s.tram.x = s.camera - 100
  s.tram.shown = true
  yield* roll(
    s,
    s.tween(s.tram, { x: s.camera + s.viewWidth + 110 }, seconds, (t) => t),
  )
  s.tram.shown = false
}
