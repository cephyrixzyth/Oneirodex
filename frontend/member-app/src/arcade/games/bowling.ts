import { Body, Box, ContactMaterial, Cylinder, Material, Sphere, Vec3, World } from 'cannon-es'
import * as THREE from 'three'
import { kit } from '../kit'
import { createGrasp, createParts, createSign, onLevel } from './kit'
import { bowlingMarks, bowlingScore, bowlingState, swing } from './rules'
import type { Game, GameHost } from './types'

const LANE = { half: 0.53, end: -9.2, top: 0.03 }
const BALL = 0.108
const PIN = { height: 0.38, z: -7.9, apart: 0.305 }
const STEP = 1 / 120

export const PINS: [number, number][] = [0, 1, 2, 3].flatMap((row) =>
  Array.from({ length: row + 1 }, (_, i): [number, number] => [
    (i - row / 2) * PIN.apart,
    PIN.z - row * PIN.apart * 0.866,
  ]),
)

/** Ball, lane and pins with real weight. */
export function createAlley() {
  const world = new World({ gravity: new Vec3(0, -9.81, 0) })
  const wood = new Material('wood')
  const ballMaterial = new Material('ball')
  const pinMaterial = new Material('pin')
  world.addContactMaterial(
    new ContactMaterial(wood, ballMaterial, { friction: 0.04, restitution: 0.1 }),
  )
  world.addContactMaterial(
    new ContactMaterial(wood, pinMaterial, { friction: 0.35, restitution: 0.25 }),
  )
  world.addContactMaterial(
    new ContactMaterial(pinMaterial, pinMaterial, { friction: 0.1, restitution: 0.5 }),
  )
  world.addContactMaterial(
    new ContactMaterial(ballMaterial, pinMaterial, { friction: 0.05, restitution: 0.4 }),
  )
  const still = (w: number, h: number, d: number, x: number, y: number, z: number) =>
    world.addBody(
      new Body({
        mass: 0,
        material: wood,
        shape: new Box(new Vec3(w / 2, h / 2, d / 2)),
        position: new Vec3(x, y, z),
      }),
    )
  const long = 1 - LANE.end
  still(LANE.half * 2, 0.4, long, 0, LANE.top - 0.2, (1 + LANE.end) / 2)
  // The gutters lie lower, and walls beside the pins throw them back.
  still(0.25, 0.4, long, -LANE.half - 0.125, LANE.top - 0.29, (1 + LANE.end) / 2)
  still(0.25, 0.4, long, LANE.half + 0.125, LANE.top - 0.29, (1 + LANE.end) / 2)
  still(0.2, 1.4, 2.2, -LANE.half - 0.35, 0.5, -8.4)
  still(0.2, 1.4, 2.2, LANE.half + 0.35, 0.5, -8.4)
  const ball = new Body({
    mass: 6.2,
    material: ballMaterial,
    shape: new Sphere(BALL),
    linearDamping: 0.01,
    angularDamping: 0.05,
  })
  const pins = PINS.map(() => {
    const body = new Body({
      mass: 1.5,
      material: pinMaterial,
      linearDamping: 0.05,
      angularDamping: 0.12,
    })
    // Heavy below: a wide foot and a slim neck.
    body.addShape(new Cylinder(0.058, 0.03, 0.2, 10), new Vec3(0, -0.09, 0))
    body.addShape(new Cylinder(0.03, 0.035, 0.18, 8), new Vec3(0, 0.1, 0))
    return body
  })
  const up = new Vec3()
  const inPlay = new Set<number>()
  let rolling = false

  function seat(index: number, x: number, z: number) {
    const body = pins[index]
    body.position.set(x, LANE.top + PIN.height / 2, z)
    body.quaternion.set(0, 0, 0, 1)
    body.velocity.setZero()
    body.angularVelocity.setZero()
  }
  function stands(index: number) {
    const body = pins[index]
    body.quaternion.vmult(new Vec3(0, 1, 0), up)
    return (
      up.y > 0.88 &&
      body.position.y > LANE.top + 0.12 &&
      Math.abs(body.position.x) < LANE.half + 0.05
    )
  }
  return {
    ball,
    pins,
    inPlay,
    get rolling() {
      return rolling
    },
    /** All ten, where they belong. */
    rack() {
      PINS.forEach(([x, z], index) => {
        seat(index, x, z)
        if (!inPlay.has(index)) world.addBody(pins[index])
        inPlay.add(index)
      })
    },
    /** Takes away what fell and steadies the rest. Says how many fell. */
    sweep() {
      let fell = 0
      for (const index of [...inPlay]) {
        const { x, z } = pins[index].position
        if (stands(index)) seat(index, x, z)
        else {
          world.removeBody(pins[index])
          inPlay.delete(index)
          fell++
        }
      }
      return fell
    },
    roll(at: [number, number, number], speed: [number, number, number]) {
      ball.position.set(...at)
      ball.velocity.set(...speed)
      ball.quaternion.set(0, 0, 0, 1)
      ball.angularVelocity.set(speed[2] / BALL, 0, -speed[0] / BALL)
      if (!rolling) world.addBody(ball)
      rolling = true
    },
    takeBall() {
      if (rolling) world.removeBody(ball)
      rolling = false
    },
    step: (seconds: number) => world.step(STEP, Math.min(0.1, seconds), 12),
  }
}

/** A whole game of ten frames. */
export function createBowling(host: GameHost): Game {
  const parts = createParts()
  const group = new THREE.Group()
  const body = kit()
  const long = 1.2 - LANE.end
  body.box([LANE.half * 2, 0.02, long - 1.2], '#d9a463', [0, LANE.top - 0.01, LANE.end / 2])
  for (let i = -5; i <= 5; i++)
    body.box([0.004, 0.021, long - 1.2], '#b57f42', [i * 0.096, LANE.top - 0.01, LANE.end / 2])
  body.box([1.6, 0.02, 1.2], '#8f5f33', [0, 0.012, 0.6])
  body.box([1.6, 0.022, 0.03], '#23252e', [0, 0.013, 0])
  for (const side of [-1, 1]) {
    body.box([0.24, 0.006, -LANE.end], '#1b1d29', [side * (LANE.half + 0.12), 0.004, LANE.end / 2])
    body.box([0.05, 0.1, -LANE.end], '#5b45a3', [side * (LANE.half + 0.26), 0.05, LANE.end / 2])
    body.box([0.08, 1.3, 2], '#2b2350', [side * (LANE.half + 0.29), 0.65, -8.5])
    for (let i = 0; i < 3; i++)
      body.box([0.03, 0.022, 0.16], '#6b2f1c', [
        side * (0.14 + i * 0.13),
        LANE.top - 0.01,
        -2.7 + i * 0.26,
      ])
  }
  body.box([0.03, 0.022, 0.16], '#6b2f1c', [0, LANE.top - 0.01, -2.96])
  body.box([1.72, 0.55, 0.1], '#5b45a3', [0, 1.55, -7.5])
  body.box([1.7, 1.4, 0.06], '#0c0a18', [0, 0.7, LANE.end - 0.25])
  // The rack for the balls.
  body.box([0.3, 0.5, 0.75], '#2b2350', [-1.0, 0.25, 0.75])
  body.box([0.32, 0.03, 0.77], '#ffd84a', [-1.0, 0.51, 0.75])
  group.add(new THREE.Mesh(parts.own(body.done()), parts.painted))
  const pinGeometry = parts.own(
    new THREE.LatheGeometry(
      [
        [0, -0.19],
        [0.026, -0.19],
        [0.042, -0.14],
        [0.058, -0.07],
        [0.05, 0.0],
        [0.03, 0.06],
        [0.024, 0.095],
        [0.031, 0.14],
        [0.024, 0.177],
        [0, 0.19],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      18,
    ),
  )
  const pins = new THREE.InstancedMesh(pinGeometry, parts.plain('#fbfaf5', 0.25), 10)
  const bands = new THREE.InstancedMesh(
    parts.own(new THREE.CylinderGeometry(0.0275, 0.0285, 0.018, 18).translate(0, 0.085, 0)),
    parts.plain('#d5443b', 0.4),
    10,
  )
  pins.frustumCulled = bands.frustumCulled = false
  group.add(pins, bands)
  const ballGeometry = parts.own(new THREE.IcosahedronGeometry(BALL, 3))
  const colors = [
    parts.plain('#3a2fd0', 0.15, 0.2),
    parts.plain('#d0342f', 0.15, 0.2),
    parts.plain('#1f9a6b', 0.15, 0.2),
  ]
  const waiting = new THREE.Group()
  colors.forEach((material, i) => {
    const mesh = new THREE.Mesh(ballGeometry.clone(), material.clone())
    mesh.position.set(-1.0, 0.525 + BALL, 0.52 + i * 0.235)
    waiting.add(mesh)
  })
  parts.still(waiting)
  group.add(waiting)
  const ball = new THREE.Mesh(ballGeometry, colors[0])
  ball.visible = false
  group.add(ball)
  const arrow = new THREE.Mesh(
    parts.own(new THREE.BoxGeometry(0.03, 0.006, 2.4).translate(0, 0, -1.2)),
    parts.glow('#7dff9a'),
  )
  arrow.visible = false
  group.add(arrow)
  const sign = createSign(parts, 1.7, 0.5, '#c78bff')
  sign.mesh.position.set(0, 2.05, -7.44)
  group.add(sign.mesh)
  // The same for the player, who stands nine metres from the pins.
  const near = createSign(parts, 0.5, 0.19, '#c78bff')
  near.mesh.position.set(-1.0, 1.05, 0.42)
  near.mesh.rotation.y = 0.35
  group.add(near.mesh)
  const target = new THREE.Mesh(parts.own(new THREE.BoxGeometry(1.7, 1.2, 9.6)), parts.unseen)
  target.position.set(0, 0.5, -4.4)
  group.add(target)

  const alley = createAlley()
  let rolls: number[] = []
  let running = false
  let note = ''
  let hold: number | null = null
  let state: 'ready' | 'held' | 'roll' | 'settle' = 'ready'
  let age = 0
  let hit = false
  const badges = new Set<string>()
  const grasp = createGrasp<true>()
  const matrix = new THREE.Matrix4()
  const place = new THREE.Vector3()
  const turn = new THREE.Quaternion()
  const one = new THREE.Vector3(1, 1, 1)
  const gone = new THREE.Matrix4().makeScale(0, 0, 0)

  function drawPins() {
    alley.pins.forEach(({ position, quaternion }, index) => {
      const shown = alley.inPlay.has(index)
      if (shown)
        matrix.compose(
          place.set(position.x, position.y, position.z),
          turn.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w),
          one,
        )
      pins.setMatrixAt(index, shown ? matrix : gone)
      bands.setMatrixAt(index, shown ? matrix : gone)
    })
    pins.instanceMatrix.needsUpdate = bands.instanceMatrix.needsUpdate = true
  }
  function start() {
    alley.takeBall()
    alley.sweep()
    alley.rack()
    drawPins()
    rolls = []
    badges.clear()
    running = true
    state = 'ready'
    ball.visible = false
    note = 'Ten frames. Knock all ten pins down.'
  }
  function back() {
    alley.takeBall()
    ball.visible = false
    state = 'ready'
  }
  function throwBall(at: [number, number, number], speed: [number, number, number]) {
    alley.roll(at, speed)
    ball.visible = true
    state = 'roll'
    age = 0
    hit = false
    host.noise('roll')
  }
  function count() {
    const before = bowlingState(rolls)
    const fell = alley.sweep()
    alley.takeBall()
    ball.visible = false
    state = 'ready'
    if (!running) return
    rolls.push(fell)
    const strike = fell === 10 && before.up === 10
    const spare = !strike && before.up < 10 && fell === before.up
    note = strike ? 'Strike!' : spare ? 'Spare!' : fell ? `${fell} pins` : 'Nothing this time.'
    host.noise(strike || spare ? 'good' : fell ? 'knock' : 'bad')
    if (strike) badges.add('strike')
    if (rolls.length > 2 && rolls.slice(-3).every((pins_) => pins_ === 10)) badges.add('turkey')
    const now = bowlingState(rolls)
    if (now.over) {
      const { total } = bowlingScore(rolls)
      running = false
      note = `${total} points.`
      if (total >= 150) badges.add('lane-king')
      host.noise('end')
      host.finish('bowling', total, [...badges])
    } else if (now.up === 10) alley.rack()
    drawPins()
  }
  /** Where the mouse points at the pins, left and right. */
  const goal = (ray: THREE.Ray) => {
    const at = onLevel(ray, 0.1)
    if (!at) return 0
    // The place on the lane, carried on in a line from the player to the pins.
    const far = at.z < -0.5 ? (at.x / (1.4 - at.z)) * (1.4 - PIN.z) : at.x
    return THREE.MathUtils.clamp(far, -0.75, 0.75)
  }
  alley.rack()
  drawPins()
  return {
    id: 'bowling',
    name: 'Bowling',
    help: {
      screen:
        'Point at the pins and hold the button. Let go in the green part for a straight, fast ball.',
      hands: 'Take a ball with the grip, swing your arm and let go.',
    },
    group,
    stand: { x: 0, z: 1.3, pitch: -0.12, fov: 46 },
    size: [
      { x: 0, z: LANE.end / 2, w: 0.82, d: -LANE.end / 2 },
      { x: -1.0, z: 0.75, w: 0.16, d: 0.38 },
    ],
    target,
    get running() {
      return running
    },
    start,
    stop() {
      running = false
      hold = null
      arrow.visible = false
    },
    press() {
      if (running && state === 'ready') hold = 0
    },
    release(ray) {
      if (hold === null) return
      const power = swing(hold)
      hold = null
      const x = goal(ray) * 0.25
      const off =
        Math.abs(power - 0.8) > 0.1 ? (Math.random() - 0.5) * Math.abs(power - 0.8) * 0.5 : 0
      const speed = 4.4 + power * 4.4
      const across = ((goal(ray) + off - x) / -PIN.z) * speed
      throwBall([x, LANE.top + BALL + 0.01, -0.15], [across, 0, -speed])
    },
    tick(seconds, { ray, hands }) {
      if (hold !== null) hold += seconds
      arrow.visible = Boolean(ray) && running && state === 'ready'
      if (ray && arrow.visible) {
        const to = goal(ray)
        arrow.position.set(to * 0.25, LANE.top + 0.004, -0.2)
        arrow.rotation.y = Math.atan2(-to * 0.75, -PIN.z)
      }
      const loose = grasp.update(hands, () => {
        if (!running) start()
        if (state !== 'ready') return null
        state = 'held'
        ball.visible = true
        return true
      })
      for (const hand of hands)
        if (grasp.held.has(hand.key))
          ball.position.set(0, -0.03, -0.06).applyQuaternion(hand.turn).add(hand.at)
      for (const { hand } of loose) {
        const fast = -(hand?.speed.z || 0)
        if (!hand || fast < 1) {
          back()
          continue
        }
        const { x, y, z } = ball.position
        const more = Math.min(1.5, 9 / fast)
        throwBall(
          [
            THREE.MathUtils.clamp(x, -0.42, 0.42),
            Math.max(LANE.top + BALL, Math.min(1, y)),
            Math.min(0.4, z),
          ],
          [hand.speed.x * more * 0.6, Math.min(0.5, hand.speed.y), hand.speed.z * more],
        )
      }
      if (state === 'roll' || state === 'settle') {
        age += seconds
        alley.step(seconds)
        const { position, quaternion } = alley.ball
        ball.position.set(position.x, position.y, position.z)
        ball.quaternion.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w)
        if (!hit && position.z < PIN.z + 0.3 && Math.abs(position.x) < LANE.half) {
          hit = true
          host.noise('pin')
        }
        if (position.z < PIN.z + 0.4) drawPins()
        if (state === 'roll' && (position.z < LANE.end - 0.1 || age > 9 || position.y < -1)) {
          state = 'settle'
          age = 0
          alley.takeBall()
          ball.visible = false
        } else if (state === 'settle' && age > 1.5) count()
      }
      const now = bowlingState(rolls)
      const { total } = bowlingScore(rolls)
      const small = running ? `Frame ${now.frame + 1}, ball ${now.roll + 1}` : note || 'Ten frames'
      const marks = bowlingMarks(rolls)
        .map((frame) => frame.join(''))
        .join(' ')
      sign.say(
        note.endsWith('!') ? note : 'BOWLING',
        String(total),
        marks || small,
        hold === null ? null : swing(hold),
      )
      near.say(note || 'BOWLING', String(total), small)
    },
    view: () => {
      const now = bowlingState(rolls)
      return {
        score: bowlingScore(rolls).total,
        time: null,
        note: running ? `${note} Frame ${now.frame + 1}, ball ${now.roll + 1}.` : note,
        power: hold === null ? null : swing(hold),
      }
    },
    dispose() {
      pins.dispose()
      bands.dispose()
      group.removeFromParent()
      parts.dispose()
    },
  }
}
