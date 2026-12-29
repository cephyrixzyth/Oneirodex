import * as THREE from 'three'
import { merge } from '../cabinetShapes'
import { kit } from '../kit'
import { createParts, createSign } from './kit'
import type { Game, GameHand, GameHost } from './types'

const SECONDS = 45
const TOP = 0.86
/** Eight holes: three, two, three. */
export const HOLES: [number, number][] = [
  [-0.36, -0.16],
  [0, -0.16],
  [0.36, -0.16],
  [-0.18, -0.4],
  [0.18, -0.4],
  [-0.36, -0.64],
  [0, -0.64],
  [0.36, -0.64],
]
type Kind = 'mole' | 'gold' | 'cat'
const WORTH: Record<Kind, number> = { mole: 10, gold: 30, cat: -20 }

interface Mole {
  /** Seconds it stays up, or until it comes back. */
  left: number
  kind: Kind
  up: boolean
  height: number
  hit: number
}

/** Who sticks out a head, and when. No drawing here. */
export function createBurrow(random: () => number) {
  const moles: Mole[] = HOLES.map(() => ({ left: 0, kind: 'mole', up: false, height: 0, hit: 0 }))
  let next = 0.4
  return {
    moles,
    /** `part` goes from 0 to 1 over the game: it gets faster. */
    step(seconds: number, part: number) {
      for (const one of moles) {
        if (one.hit > 0) one.hit -= seconds
        if (one.up && (one.left -= seconds) <= 0) one.up = false
        const wish = one.up ? 1 : 0
        one.height += (wish - one.height) * Math.min(1, seconds * 16)
      }
      next -= seconds
      if (next > 0) return
      next = (0.75 - part * 0.42) * (0.6 + random() * 0.8)
      const free = moles.filter((one) => !one.up && one.height < 0.05)
      const one = free[Math.floor(random() * free.length)]
      if (!one) return
      const chance = random()
      one.kind = chance < 0.12 ? 'gold' : chance < 0.26 ? 'cat' : 'mole'
      one.up = true
      one.left = (one.kind === 'gold' ? 0.75 : 1.25) - part * 0.45
    },
    /** Points for a blow on this hole. */
    hit(index: number) {
      const one = moles[index]
      if (!one?.up || one.height < 0.35) return 0
      one.up = false
      one.hit = 0.25
      return WORTH[one.kind]
    },
    clear() {
      for (const one of moles) one.up = false
    },
  }
}

export function createMoles(host: GameHost): Game {
  const parts = createParts()
  const group = new THREE.Group()
  const body = kit()
  body.box([1.16, 0.8, 0.86], '#2f8f5b', [0, 0.4, -0.4])
  body.box([1.2, 0.06, 0.9], '#7bd389', [0, 0.83, -0.4])
  body.box([1.16, 0.9, 0.06], '#2f8f5b', [0, 1.3, -0.86])
  body.box([1.2, 0.1, 0.12], '#ffd84a', [0, 0.72, 0.03])
  group.add(new THREE.Mesh(parts.own(body.done()), parts.painted))
  const hole = new THREE.CircleGeometry(0.088, 28).rotateX(-Math.PI / 2).toNonIndexed()
  const holes: THREE.BufferGeometry[] = []
  const heads = { mole: head('mole'), gold: head('gold'), cat: head('cat') }
  const white = parts.glow('#ffffff')
  const holders = HOLES.map(([x, z]) => {
    holes.push(hole.clone().translate(x, TOP + 0.002, z))
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(heads.mole, parts.painted)
    mesh.position.set(x, 0, z)
    mesh.visible = false
    group.add(mesh)
    return mesh
  })
  group.add(new THREE.Mesh(parts.own(merge(holes)), parts.glow('#0c1710')))
  function head(kind: Kind) {
    const { ball, rod, box, done } = kit()
    const fur = { mole: '#7a5236', gold: '#ffc93d', cat: '#e9e4da' }[kind]
    rod(0.07, 0.075, 0.12, fur, [0, -0.06, 0])
    ball(0.072, fur, [0, 0.005, 0])
    ball(0.032, kind === 'cat' ? '#ffb3b3' : '#f2c9a0', [0, -0.008, 0.056])
    ball(0.013, kind === 'cat' ? '#ff7a9a' : '#23121a', [0, 0.006, 0.085])
    for (const side of [-1, 1]) {
      ball(0.014, '#ffffff', [side * 0.026, 0.03, 0.054])
      ball(0.008, '#14101a', [side * 0.026, 0.031, 0.066])
      if (kind === 'cat')
        box([0.03, 0.045, 0.016], fur, [side * 0.042, 0.075, 0], [0, 0, side * -0.4])
    }
    if (kind !== 'cat')
      rod(0.05, 0.07, 0.03, kind === 'gold' ? '#b8323a' : '#ffd84a', [0, 0.062, 0])
    return parts.own(done())
  }
  const tool = kit()
  tool.rod(0.012, 0.014, 0.3, '#d9a441', [0, 0, -0.13], [Math.PI / 2, 0, 0])
  tool.rod(0.05, 0.05, 0.14, '#e2483d', [0, 0, -0.28])
  tool.rod(0.052, 0.052, 0.015, '#ffd84a', [0, 0.06, -0.28])
  tool.rod(0.052, 0.052, 0.015, '#ffd84a', [0, -0.06, -0.28])
  const toolGeometry = parts.own(tool.done())
  const mallets = [0, 1].map(() => {
    const mesh = new THREE.Mesh(toolGeometry, parts.painted)
    mesh.visible = false
    group.add(mesh)
    return { mesh, before: new THREE.Vector3(), known: false }
  })
  const sign = createSign(parts, 1.1, 0.42, '#7bd389')
  sign.mesh.position.set(0, 1.52, -0.825)
  group.add(sign.mesh)
  const target = new THREE.Mesh(parts.own(new THREE.BoxGeometry(1.2, 1.8, 0.95)), parts.unseen)
  target.position.set(0, 0.9, -0.42)
  group.add(target)

  const burrow = createBurrow(Math.random)
  let running = false
  let left = 0
  let score = 0
  let note = ''
  /** On a screen the mallet comes down where somebody clicked. */
  let blow = 0
  function start() {
    running = true
    left = SECONDS
    score = 0
    note = 'Hit the moles, and be kind to the cats.'
    burrow.clear()
  }
  function strike(index: number, buzz?: GameHand['buzz']) {
    const points = burrow.hit(index)
    if (!points) return false
    score = Math.max(0, score + points)
    note = points < 0 ? 'That was a cat.' : points > 10 ? 'A golden one!' : 'Got it.'
    host.noise(points < 0 ? 'bad' : points > 10 ? 'good' : 'knock')
    buzz?.(0.9, 60)
    return true
  }
  const tip = new THREE.Vector3()
  return {
    id: 'moles',
    name: 'Whack a mole',
    help: {
      screen: 'Click the moles. Golden ones count more, cats cost points.',
      hands: 'Squeeze the grip for a mallet and hit the moles from above.',
    },
    group,
    stand: { x: 0, z: 0.72, pitch: -0.4, fov: 64 },
    size: [{ x: 0, z: -0.42, w: 0.6, d: 0.47 }],
    target,
    get running() {
      return running
    },
    start,
    stop() {
      running = false
      burrow.clear()
      mallets.forEach(({ mesh }) => (mesh.visible = false))
    },
    press(ray) {
      if (!running) return
      // The head closest to where somebody points.
      let best = -1
      let least = 0.13
      HOLES.forEach(([x, z], index) => {
        const away = Math.sqrt(ray.distanceSqToPoint(tip.set(x, TOP + 0.07, z)))
        if (away < least) {
          least = away
          best = index
        }
      })
      if (best < 0) return
      blow = 0.16
      const [x, z] = HOLES[best]
      mallets[0].mesh.position.set(x, TOP + 0.24, z + 0.28)
      strike(best)
    },
    release() {},
    tick(seconds, { ray, hands }) {
      if (running) {
        left -= seconds
        burrow.step(seconds, 1 - left / SECONDS)
        if (left <= 0) {
          running = false
          left = 0
          burrow.clear()
          note = `Time. ${score} points.`
          host.noise('end')
          host.finish('moles', score, score >= 350 ? ['mole-boss'] : [])
        }
      } else burrow.step(seconds, 0)
      if (!running) burrow.clear()
      if (ray) {
        blow = Math.max(0, blow - seconds)
        mallets[0].mesh.visible = blow > 0
        mallets[0].mesh.rotation.set(-0.5 + Math.sin((blow / 0.16) * Math.PI) * -0.5, 0, 0)
        mallets[1].mesh.visible = false
      } else
        mallets.forEach((mallet, index) => {
          const hand = hands[index]
          if (hand?.took && !running) start()
          mallet.mesh.visible = Boolean(hand?.grip)
          if (!hand?.grip) {
            mallet.known = false
            return
          }
          mallet.mesh.position.copy(hand.at)
          mallet.mesh.quaternion.copy(hand.turn)
          tip.set(0, 0, -0.28).applyQuaternion(hand.turn).add(hand.at)
          const down = mallet.known ? (mallet.before.y - tip.y) / Math.max(0.001, seconds) : 0
          mallet.before.copy(tip)
          mallet.known = true
          if (down < 0.7 || !running) return
          HOLES.forEach(([x, z], at) => {
            const top = TOP + burrow.moles[at].height * 0.12
            if (Math.hypot(tip.x - x, tip.z - z) < 0.12 && tip.y < top + 0.1) strike(at, hand.buzz)
          })
        })
      burrow.moles.forEach((one, index) => {
        const mesh = holders[index]
        mesh.visible = one.height > 0.04
        mesh.geometry = heads[one.kind]
        mesh.material = one.hit > 0.12 ? white : parts.painted
        mesh.position.y = TOP - 0.09 + one.height * 0.16
        mesh.scale.setScalar(one.hit > 0 ? 0.92 : 1)
      })
      sign.say(
        'WHACK A MOLE',
        String(score),
        running ? `${Math.ceil(left)} s` : note || '45 seconds',
      )
    },
    view: () => ({ score, time: running ? Math.ceil(left) : null, note, power: null }),
    dispose() {
      group.removeFromParent()
      parts.dispose()
    },
  }
}
