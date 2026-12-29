import * as THREE from 'three'
import { kit } from '../kit'
import { createParts, createSign } from './kit'
import { punchScore, swing } from './rules'
import type { Game, GameHand, GameHost } from './types'

const PAD = { y: 1.42, z: -0.28 }
const TRIES = 3
const LAMPS = 12

/** Three punches; the best one counts. */
export function createPunch(host: GameHost): Game {
  const parts = createParts()
  const group = new THREE.Group()
  const body = kit()
  body.box([0.86, 0.5, 0.7], '#b8323a', [0, 0.25, -0.55])
  body.box([0.8, 2.3, 0.4], '#8f2430', [0, 1.15, -0.72])
  body.box([0.86, 0.08, 0.46], '#ffd84a', [0, 2.32, -0.7])
  body.box([0.12, 0.09, 0.62], '#23252e', [0, 2.02, -0.42])
  body.box([0.9, 0.02, 0.5], '#23252e', [0, 0.01, -0.1])
  group.add(new THREE.Mesh(parts.own(body.done()), parts.painted))
  const hinge = new THREE.Group()
  hinge.position.set(0, 1.98, PAD.z)
  const bag = kit()
  bag.rod(0.022, 0.022, 0.36, '#c9ced9', [0, -0.18, 0])
  bag.ball(0.165, '#e2483d', [0, PAD.y - 1.98, 0])
  bag.rod(0.171, 0.171, 0.03, '#ffd84a', [0, PAD.y - 1.98, 0])
  const bagMesh = new THREE.Mesh(parts.own(bag.done()), parts.painted)
  hinge.add(bagMesh)
  group.add(hinge)
  const lampGeometry = parts.own(new THREE.BoxGeometry(0.05, 0.075, 0.02))
  const dark = new THREE.Color('#3a1218')
  const colors = ['#7dff9a', '#ffd84a', '#ff5a5a'].map((color) => new THREE.Color(color))
  // All lamps are one shape for the headset, only their colors change.
  const lamps = parts.own(new THREE.InstancedMesh(lampGeometry, parts.glow('#ffffff'), LAMPS * 2))
  const spot = new THREE.Matrix4()
  for (let i = 0; i < LAMPS * 2; i++) {
    spot.setPosition(i % 2 ? 0.33 : -0.33, 0.72 + Math.floor(i / 2) * 0.105, -0.515)
    lamps.setMatrixAt(i, spot)
    lamps.setColorAt(i, dark)
  }
  group.add(lamps)
  let lighted = 0
  const sign = createSign(parts, 0.8, 0.36, '#ffd84a')
  sign.mesh.position.set(0, 2.58, -0.6)
  group.add(sign.mesh)
  const target = new THREE.Mesh(parts.own(new THREE.BoxGeometry(0.9, 2.5, 0.8)), parts.unseen)
  target.position.set(0, 1.25, -0.55)
  group.add(target)

  let running = false
  let used = 0
  let best = 0
  let shown = 0
  let last = 0
  let note = ''
  let hold: number | null = null
  let turn = 0
  let speed = 0
  let rest = 0
  const middle = new THREE.Vector3(0, PAD.y, PAD.z)
  function start() {
    running = true
    used = best = shown = last = 0
    note = 'Three punches. The best one counts.'
  }
  function punch(fast: number, buzz?: GameHand['buzz']) {
    const score = punchScore(fast)
    used++
    last = score
    best = Math.max(best, score)
    shown = 0
    speed = 3 + fast * 1.6
    rest = 1.1
    note = `${score}!`
    host.noise('knock', 0.5 + score / 900)
    buzz?.(1, 120)
    if (used < TRIES) return
    running = false
    note = `Best punch: ${best}.`
    host.noise('end')
    host.finish('punch', best, best >= 900 ? ['iron-fist'] : [])
  }
  return {
    id: 'punch',
    name: 'Punching machine',
    help: {
      screen: 'Hold the button and let go while the bar is in the green part.',
      hands: 'Punch the bag. Make sure nothing and nobody is in front of you.',
    },
    group,
    stand: { x: 0, z: 0.85, pitch: 0.12, fov: 74 },
    size: [{ x: 0, z: -0.62, w: 0.45, d: 0.4 }],
    target,
    get running() {
      return running
    },
    start,
    stop() {
      running = false
      hold = null
    },
    press() {
      if (running && rest <= 0) hold = 0
    },
    release() {
      if (hold === null) return
      const power = swing(hold)
      hold = null
      punch(10.2 - Math.abs(power - 0.8) * 11)
    },
    tick(seconds, { hands }) {
      if (hold !== null) hold += seconds
      rest = Math.max(0, rest - seconds)
      // The bag swings up under the roof and comes back.
      speed += (-Math.sin(turn) * 9 - speed * 1.5) * seconds
      turn = THREE.MathUtils.clamp(turn + speed * seconds, -0.5, 1.45)
      if (turn === 1.45) speed *= -0.3
      hinge.rotation.x = turn
      if (rest <= 0)
        for (const hand of hands) {
          const away = hand.at.distanceTo(middle)
          if (away > 0.24 || hand.speed.z > -1.2) continue
          if (!running) start()
          punch(hand.speed.length(), hand.buzz)
          break
        }
      shown += (last - shown) * Math.min(1, seconds * 4)
      const lit = Math.round((shown / 999) * LAMPS)
      if (lit !== lighted) {
        lighted = lit
        for (let i = 0; i < LAMPS * 2; i++) {
          const row = Math.floor(i / 2)
          lamps.setColorAt(i, row < lit ? colors[row < 5 ? 0 : row < 9 ? 1 : 2] : dark)
        }
        if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true
      }
      sign.say(
        'PUNCH',
        String(Math.round(shown)).padStart(3, '0'),
        running ? `Best ${best}, ${TRIES - used} left` : note || 'Three punches',
        hold === null ? null : swing(hold),
      )
    },
    view: () => ({ score: best, time: null, note, power: hold === null ? null : swing(hold) }),
    dispose() {
      group.removeFromParent()
      parts.dispose()
    },
  }
}
