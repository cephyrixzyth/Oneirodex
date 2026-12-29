import * as THREE from 'three'
import { kit } from '../kit'
import { createGrasp, createParts, createSign, force, onWall } from './kit'
import { lob, swing } from './rules'
import type { Game, GameHost } from './types'

const RIM = { y: 2.25, z: -1.93, r: 0.2 }
const BACK = -2.2
const BALL = 0.11
const SECONDS = 40

interface Ball {
  mesh: THREE.Mesh
  state: 'rack' | 'held' | 'fly'
  speed: THREE.Vector3
  home: THREE.Vector3
  /** Went through the ring already. */
  scored: boolean
  age: number
}

/** One step of a ball around the basket. Says what it met. */
export function flyBall(at: THREE.Vector3, speed: THREE.Vector3, seconds: number) {
  let met: '' | 'board' | 'rim' | 'in' = ''
  const before = at.y
  speed.y -= 9.81 * seconds
  at.addScaledVector(speed, seconds)
  if (at.z < BACK + BALL && at.y > 2.05 && at.y < 3.05 && Math.abs(at.x) < 0.6 && speed.z < 0) {
    at.z = BACK + BALL
    speed.z *= -0.5
    met = 'board'
  }
  const [x, z] = [at.x, at.z - RIM.z]
  const far = Math.hypot(x, z)
  if (before >= RIM.y && at.y < RIM.y && far < RIM.r - 0.03) return 'in'
  if (far > 0.001) {
    // The nearest place on the ring.
    const [nx, ny, nz] = [x - (x / far) * RIM.r, at.y - RIM.y, z - (z / far) * RIM.r]
    const away = Math.hypot(nx, ny, nz)
    if (away < BALL && away > 0.001) {
      const [ux, uy, uz] = [nx / away, ny / away, nz / away]
      const into = speed.x * ux + speed.y * uy + speed.z * uz
      at.x += ux * (BALL - away)
      at.y += uy * (BALL - away)
      at.z += uz * (BALL - away)
      if (into < 0) {
        speed.x -= ux * into * 1.45
        speed.y -= uy * into * 1.45
        speed.z -= uz * into * 1.45
        met = 'rim'
      }
    }
  }
  return met
}

/** Forty seconds under the basket. In the last ten every ball counts three. */
export function createHoops(host: GameHost): Game {
  const parts = createParts()
  const group = new THREE.Group()
  const frame = kit()
  for (const x of [-0.66, 0.66]) {
    frame.box([0.05, 3.1, 0.05], '#e2483d', [x, 1.55, BACK - 0.02])
    frame.box([0.05, 0.9, 0.05], '#e2483d', [x, 0.45, -0.32])
    frame.box([0.03, 0.05, 1.95], '#23252e', [x, 0.9, -1.27])
    frame.box([0.02, 0.6, 1.9], '#2b2f45', [x, 0.55, -1.27])
  }
  frame.box([1.3, 0.04, 1.95], '#3b4270', [0, 0.62, -1.27], [0.07, 0, 0])
  frame.box([1.36, 0.36, 0.06], '#2b2f45', [0, 0.62, -0.3])
  frame.box([1.36, 0.04, 0.08], '#ffd84a', [0, 0.82, -0.3])
  frame.box([1.2, 0.95, 0.03], '#f3f4f8', [0, 2.55, BACK - 0.02])
  for (const [w, h, x, y] of [
    [0.5, 0.025, 0, 2.7],
    [0.5, 0.025, 0, 2.36],
    [0.025, 0.36, -0.24, 2.53],
    [0.025, 0.36, 0.24, 2.53],
  ])
    frame.box([w, h, 0.006], '#e2483d', [x, y, BACK])
  frame.box([0.12, 0.05, 0.08], '#e2483d', [0, RIM.y, BACK + 0.03])
  group.add(new THREE.Mesh(parts.own(frame.done()), parts.painted))
  const rim = new THREE.Mesh(
    parts.own(new THREE.TorusGeometry(RIM.r, 0.011, 10, 36).rotateX(Math.PI / 2)),
    parts.plain('#ff6a2f', 0.4, 0.3),
  )
  rim.position.set(0, RIM.y, RIM.z)
  group.add(rim)
  const net = new THREE.LineSegments(
    parts.own(netGeometry()),
    parts.own(new THREE.LineBasicMaterial({ color: new THREE.Color('#f4f6ff') })),
  )
  net.position.copy(rim.position)
  group.add(net)
  const sign = createSign(parts, 1.2, 0.4, '#ff8a3d')
  sign.mesh.position.set(0, 3.25, BACK + 0.02)
  group.add(sign.mesh)
  const target = new THREE.Mesh(parts.own(new THREE.BoxGeometry(1.35, 3, 2)), parts.unseen)
  target.position.set(0, 1.5, -1.3)
  group.add(target)
  const ballGeometry = parts.own(new THREE.IcosahedronGeometry(BALL, 3))
  const ballMaterial = parts.plain('#e8782e', 0.75)
  const balls: Ball[] = [-0.32, 0, 0.32].map((x) => {
    const mesh = new THREE.Mesh(ballGeometry, ballMaterial)
    const home = new THREE.Vector3(x, 0.8, -0.46)
    mesh.position.copy(home)
    group.add(mesh)
    return { mesh, state: 'rack', speed: new THREE.Vector3(), home, scored: false, age: 0 }
  })

  let running = false
  let left = 0
  let score = 0
  let note = ''
  let hold: number | null = null
  let shake = 0
  const grasp = createGrasp<Ball>()
  function start() {
    running = true
    left = SECONDS
    score = 0
    note = 'Every basket counts two.'
    hold = null
  }
  function back(ball: Ball) {
    ball.state = 'rack'
    ball.scored = false
    ball.mesh.position.copy(ball.home)
  }
  function go(ball: Ball, x: number, y: number, z: number) {
    ball.state = 'fly'
    ball.scored = false
    ball.age = 0
    ball.speed.set(x, y, z)
  }
  return {
    id: 'hoops',
    name: 'Basketball',
    help: {
      screen: 'Point at the ring and hold the button. Let go when the bar is in the green part.',
      hands: 'Take a ball with the grip and throw it.',
    },
    group,
    stand: { x: 0, z: 0.75, pitch: 0.16, fov: 62 },
    size: [{ x: 0, z: -1.25, w: 0.7, d: 1 }],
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
      if (running) hold = 0
    },
    release(ray) {
      if (hold === null) return
      const power = swing(hold)
      hold = null
      const ball = balls.find(({ state }) => state === 'rack')
      const at = onWall(ray, RIM.z)
      if (!ball || !at || !running) return
      ball.mesh.position.set(0.12, 1.5, 0.35)
      const [x, y, z] = lob(ball.mesh.position.toArray(), [at.x, RIM.y, RIM.z], 0.95)
      const strong = force(power)
      go(ball, x, y * strong, z * strong)
    },
    tick(seconds, { hands }) {
      if (hold !== null) hold += seconds
      if (running) {
        left -= seconds
        if (left <= 0) {
          running = false
          left = 0
          hold = null
          note = `Time. ${score} points.`
          host.noise('end')
          host.finish('hoops', score, score >= 30 ? ['hot-hand'] : [])
        }
      }
      const loose = grasp.update(hands, (hand) => {
        const near = balls
          .filter(({ state }) => state === 'rack')
          .sort((a, b) => a.home.distanceTo(hand.at) - b.home.distanceTo(hand.at))[0]
        // In front of the machine every squeeze gives a ball; nobody has to bend down.
        if (!near) return null
        if (!running && left <= 0) start()
        near.state = 'held'
        return near
      })
      for (const hand of hands) {
        const ball = grasp.held.get(hand.key)
        if (ball) ball.mesh.position.copy(hand.at)
      }
      for (const { thing, hand } of loose) {
        if (!hand) back(thing)
        else go(thing, hand.speed.x * 1.25, hand.speed.y * 1.25, hand.speed.z * 1.25)
      }
      for (const ball of balls) {
        if (ball.state !== 'fly') continue
        ball.age += seconds
        for (let i = 0; i < 4; i++) {
          const met = flyBall(ball.mesh.position, ball.speed, seconds / 4)
          if (met === 'in' && !ball.scored) {
            ball.scored = true
            shake = 1
            ball.speed.multiplyScalar(0.35)
            host.noise('swish')
            if (running) {
              const worth = left <= 10 ? 3 : 2
              score += worth
              note = left <= 10 ? 'Three points!' : 'In!'
            }
          } else if (met === 'rim' || met === 'board') host.noise('knock', 0.4)
        }
        ball.mesh.rotation.x -= seconds * 6
        const { y, z } = ball.mesh.position
        if (y < 0.72 || z > 2 || ball.age > 4) back(ball)
      }
      shake *= Math.exp(-seconds * 5)
      net.scale.set(1 - shake * 0.12, 1 + shake * 0.22, 1 - shake * 0.12)
      sign.say(
        'BASKETBALL',
        String(score),
        running ? `${Math.ceil(left)} s` : note || 'Forty seconds',
        hold === null ? null : swing(hold),
      )
    },
    view: () => ({
      score,
      time: running ? Math.ceil(left) : null,
      note,
      power: hold === null ? null : swing(hold),
    }),
    dispose() {
      group.removeFromParent()
      parts.dispose()
    },
  }
}

function netGeometry() {
  const points: number[] = []
  const rows = 5
  const around = 14
  const at = (row: number, step: number) => {
    const r = RIM.r * (1 - row * 0.09)
    const turn = ((step + (row % 2) / 2) / around) * Math.PI * 2
    return [Math.cos(turn) * r, -row * 0.065, Math.sin(turn) * r]
  }
  for (let row = 0; row < rows; row++)
    for (let step = 0; step < around; step++) {
      points.push(...at(row, step), ...at(row + 1, step))
      points.push(...at(row, step), ...at(row + 1, step + (row % 2 ? 1 : -1)))
    }
  return new THREE.BufferGeometry().setAttribute(
    'position',
    new THREE.Float32BufferAttribute(points, 3),
  )
}
