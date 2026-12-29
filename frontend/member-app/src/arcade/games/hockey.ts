import * as THREE from 'three'
import { kit } from '../kit'
import { createParts, createSign, onLevel } from './kit'
import type { Game, GameHost } from './types'

export const TABLE = { w: 0.56, l: 1.06, y: 0.8, goal: 0.19 }
const PUCK = 0.042
const MALLET = 0.055
const GOALS = 7
const FASTEST = 4.6

interface Disc {
  x: number
  z: number
  vx: number
  vz: number
}

/** The puck, two mallets and the robot. The player's side is +z. */
export function createRink(random: () => number) {
  const puck: Disc = { x: 0, z: 0.3, vx: 0, vz: 0 }
  const me: Disc = { x: 0, z: 0.8, vx: 0, vz: 0 }
  const robot: Disc = { x: 0, z: -0.8, vx: 0, vz: 0 }
  let mine = 0
  let theirs = 0
  let wait = 0
  let stuck = 0
  /** The robot never hits it quite in the middle. */
  let off = 0
  let change = 0

  function serve(side: number) {
    Object.assign(puck, { x: (random() - 0.5) * 0.2, z: side * 0.35, vx: 0, vz: 0 })
    wait = 0.7
    stuck = 0
  }
  function bump(mallet: Disc) {
    const [dx, dz] = [puck.x - mallet.x, puck.z - mallet.z]
    const away = Math.hypot(dx, dz) || 0.0001
    const reach = PUCK + MALLET
    if (away >= reach) return false
    const [nx, nz] = [dx / away, dz / away]
    puck.x = mallet.x + nx * reach
    puck.z = mallet.z + nz * reach
    const into = (puck.vx - mallet.vx) * nx + (puck.vz - mallet.vz) * nz
    if (into >= 0) return false
    puck.vx -= nx * into * 1.85
    puck.vz -= nz * into * 1.85
    const speed = Math.hypot(puck.vx, puck.vz)
    if (speed > FASTEST) {
      puck.vx *= FASTEST / speed
      puck.vz *= FASTEST / speed
    }
    return true
  }
  function go(mallet: Disc, x: number, z: number, seconds: number, most: number) {
    const [dx, dz] = [x - mallet.x, z - mallet.z]
    const far = Math.hypot(dx, dz)
    const step = Math.min(far, most * seconds)
    const part = far > 0.0001 ? step / far : 0
    const [fromX, fromZ] = [mallet.x, mallet.z]
    mallet.x += dx * part
    mallet.z += dz * part
    mallet.vx = (mallet.x - fromX) / seconds
    mallet.vz = (mallet.z - fromZ) / seconds
  }
  function think(seconds: number) {
    // Better when it is behind, kinder when it leads.
    const most = Math.min(2.7, 1.45 + 0.16 * (mine - theirs) + 0.05 * (mine + theirs))
    change -= seconds
    if (change < 0) {
      change = 0.5
      off = (random() - 0.5) * 0.09
    }
    const comes = puck.vz < -0.05
    let [x, z] = [puck.x * 0.55, -TABLE.l + 0.16]
    if (puck.z < -0.02 && puck.z > robot.z + 0.02 && !(comes && puck.vz < -2.4)) {
      x = puck.x
      z = puck.z
    } else if (comes) x = puck.x + puck.vx * Math.min(0.4, (robot.z - puck.z) / puck.vz)
    else if (puck.z < robot.z) z = -TABLE.l + MALLET
    go(
      robot,
      keep(x + off, TABLE.w),
      Math.max(-TABLE.l + MALLET, Math.min(-MALLET, z)),
      seconds,
      most,
    )
  }
  const keep = (value: number, half: number) =>
    Math.max(-half + MALLET, Math.min(half - MALLET, value))

  return {
    puck,
    me,
    robot,
    get mine() {
      return mine
    },
    get theirs() {
      return theirs
    },
    start() {
      mine = theirs = 0
      serve(1)
    },
    /** Says what could be heard: a wall or a mallet, or a goal. */
    step(seconds: number, wish: { x: number; z: number } | null) {
      let heard: '' | 'hit' | 'mine' | 'theirs' = ''
      const parts = Math.max(1, Math.ceil(seconds / 0.004))
      const part = seconds / parts
      for (let i = 0; i < parts; i++) {
        if (wish)
          go(
            me,
            keep(wish.x, TABLE.w),
            Math.max(MALLET, Math.min(TABLE.l - MALLET, wish.z)),
            part,
            7,
          )
        else me.vx = me.vz = 0
        think(part)
        if (wait > 0) {
          wait -= part
          // Whoever gets there first may play on at once.
          if (!bump(me)) continue
          wait = 0
        }
        const slow = Math.exp(-part * 0.28)
        puck.vx *= slow
        puck.vz *= slow
        puck.x += puck.vx * part
        puck.z += puck.vz * part
        if (Math.abs(puck.x) > TABLE.w - PUCK) {
          puck.x = Math.sign(puck.x) * (TABLE.w - PUCK)
          puck.vx *= -0.88
          heard ||= 'hit'
        }
        if (Math.abs(puck.z) > TABLE.l - PUCK) {
          if (Math.abs(puck.x) < TABLE.goal) {
            if (Math.abs(puck.z) > TABLE.l + PUCK) {
              const won = puck.z < 0
              if (won) mine++
              else theirs++
              serve(won ? -1 : 1)
              return won ? 'mine' : 'theirs'
            }
          } else {
            puck.z = Math.sign(puck.z) * (TABLE.l - PUCK)
            puck.vz *= -0.88
            heard ||= 'hit'
          }
        }
        if (bump(me) || bump(robot)) heard ||= 'hit'
      }
      // A puck that lies still where nobody gets at it is served again.
      stuck =
        Math.hypot(puck.vx, puck.vz) < 0.03 && Math.abs(puck.z) < MALLET * 1.5 ? stuck + seconds : 0
      if (stuck > 1.5) serve(1)
      return heard
    },
  }
}

/** Air hockey against a robot, first to seven. */
export function createHockey(host: GameHost): Game {
  const parts = createParts()
  const group = new THREE.Group()
  const { w, l, y, goal } = TABLE
  const body = kit()
  body.box([w * 2 + 0.12, 0.2, l * 2 + 0.12], '#274b9f', [0, y - 0.11, 0])
  body.box([w * 1.3, y - 0.2, l * 1.2], '#1b2a55', [0, (y - 0.2) / 2, 0])
  for (const side of [-1, 1]) {
    body.box([0.05, 0.07, l * 2 + 0.12], '#e9edf7', [side * (w + 0.027), y + 0.02, 0])
    for (const half of [-1, 1])
      body.box([w - goal, 0.07, 0.05], '#e9edf7', [
        half * ((w + goal) / 2),
        y + 0.02,
        side * (l + 0.027),
      ])
    body.box([goal * 2, 0.02, 0.05], '#ffd84a', [0, y + 0.045, side * (l + 0.027)])
  }
  // The robot stands at the far end.
  body.rod(0.16, 0.22, 0.8, '#8a93ad', [0, 0.4, -l - 0.42])
  body.box([0.42, 0.42, 0.28], '#aeb8d2', [0, 1.02, -l - 0.42])
  body.box([0.32, 0.24, 0.26], '#c9d2ea', [0, 1.4, -l - 0.42])
  body.box([0.24, 0.09, 0.02], '#14182a', [0, 1.42, -l - 0.285])
  body.rod(0.008, 0.008, 0.14, '#8a93ad', [0, 1.58, -l - 0.42])
  group.add(new THREE.Mesh(parts.own(body.done()), parts.painted))
  const ice = new THREE.Mesh(
    parts.own(new THREE.PlaneGeometry(w * 2, l * 2).rotateX(-Math.PI / 2)),
    parts.plain('#eef4ff', 0.25),
  )
  ice.position.y = y
  group.add(ice)
  const line = parts.glow('#d5443b')
  const stripe = new THREE.Mesh(
    parts.own(new THREE.PlaneGeometry(w * 2, 0.012).rotateX(-Math.PI / 2)),
    line,
  )
  const circle = new THREE.Mesh(
    parts.own(new THREE.RingGeometry(0.14, 0.15, 40).rotateX(-Math.PI / 2)),
    line,
  )
  stripe.position.y = circle.position.y = y + 0.002
  group.add(stripe, circle)
  const eyes = [-0.05, 0.05].map((x) => {
    const eye = new THREE.Mesh(
      parts.own(new THREE.CircleGeometry(0.022, 16)),
      parts.glow('#7dfcff'),
    )
    eye.position.set(x, 1.42, -l - 0.272)
    group.add(eye)
    return eye
  })
  const lamp = new THREE.Mesh(
    parts.own(new THREE.IcosahedronGeometry(0.022, 2)),
    parts.glow('#ff5a5a'),
  )
  lamp.position.set(0, 1.66, -l - 0.42)
  group.add(lamp)
  const puck = new THREE.Mesh(
    parts.own(new THREE.CylinderGeometry(PUCK, PUCK, 0.014, 32)),
    parts.plain('#e2483d', 0.35),
  )
  const mallet = (color: string) => {
    const { rod, ball, done } = kit()
    rod(MALLET, MALLET, 0.02, color, [0, 0.01, 0])
    rod(0.018, 0.03, 0.04, color, [0, 0.04, 0])
    ball(0.022, color, [0, 0.062, 0])
    const mesh = new THREE.Mesh(parts.own(done()), parts.painted)
    group.add(mesh)
    return mesh
  }
  const [mine, theirs] = [mallet('#ff9a3d'), mallet('#3aa0ff')]
  // The robot's arm reaches for its mallet.
  const arm = new THREE.Mesh(
    parts.own(new THREE.CylinderGeometry(0.022, 0.022, 1, 10).translate(0, 0.5, 0)),
    parts.plain('#8a93ad', 0.4, 0.4),
  )
  arm.position.set(0.2, 1.08, -l - 0.36)
  group.add(arm, puck)
  const sign = createSign(parts, 0.9, 0.36, '#7dd3ff')
  sign.mesh.position.set(0, 2.05, -l - 0.42)
  group.add(sign.mesh)
  const target = new THREE.Mesh(
    parts.own(new THREE.BoxGeometry(w * 2.2, 1.6, l * 2 + 0.9)),
    parts.unseen,
  )
  target.position.set(0, 0.8, -0.3)
  group.add(target)

  const rink = createRink(Math.random)
  const up = new THREE.Vector3(0, 1, 0)
  const reach = new THREE.Vector3()
  let running = false
  let note = ''
  let clock = 0
  function start() {
    running = true
    note = 'First to seven goals.'
    rink.start()
  }
  return {
    id: 'hockey',
    name: 'Air hockey',
    help: {
      screen: 'Your mallet follows the mouse. Keep the puck out of your goal.',
      hands: 'Put your hand down on the table and push the mallet.',
    },
    group,
    stand: { x: 0, z: l + 0.62, pitch: -0.56, fov: 60 },
    size: [
      { x: 0, z: 0, w: w + 0.06, d: l + 0.06 },
      { x: 0, z: -l - 0.42, w: 0.22, d: 0.22 },
    ],
    target,
    get running() {
      return running
    },
    start,
    stop() {
      running = false
    },
    press() {},
    release() {},
    tick(seconds, { ray, hands }) {
      clock += seconds
      let wish: { x: number; z: number } | null = null
      if (ray) wish = onLevel(ray, y + 0.03)
      const hand = hands.find(
        ({ at, grip }) =>
          Math.abs(at.x) < w + 0.1 &&
          at.z > -0.1 &&
          at.z < l + 0.15 &&
          at.y < y + (grip ? 0.5 : 0.2),
      )
      if (hand) {
        wish = { x: hand.at.x, z: hand.at.z - 0.03 }
        if (!running && hand.took) start()
      }
      if (running && seconds > 0) {
        const heard = rink.step(seconds, wish)
        if (heard === 'hit') {
          host.noise('knock', 0.35)
          const { me, puck: at } = rink
          if (Math.hypot(at.x - me.x, at.z - me.z) < PUCK + MALLET + 0.02) hand?.buzz(0.5, 25)
        } else if (heard) {
          note = heard === 'mine' ? 'Goal!' : 'The robot scores.'
          host.noise(heard === 'mine' ? 'good' : 'bad')
        }
        if (rink.mine >= GOALS || rink.theirs >= GOALS) {
          running = false
          const won = rink.mine > rink.theirs
          note = won ? 'You won!' : 'The robot won this time.'
          host.noise('end')
          host.finish('hockey', Math.max(0, rink.mine - rink.theirs), [
            ...(won ? ['ice-cool'] : []),
            ...(won && !rink.theirs ? ['shut-out'] : []),
          ])
        }
      }
      puck.position.set(rink.puck.x, y + 0.009, rink.puck.z)
      mine.position.set(rink.me.x, y + 0.002, rink.me.z)
      theirs.position.set(rink.robot.x, y + 0.002, rink.robot.z)
      reach.set(rink.robot.x, y + 0.07, rink.robot.z).sub(arm.position)
      arm.scale.y = reach.length()
      arm.quaternion.setFromUnitVectors(up, reach.normalize())
      const blink = clock % 3.4 < 0.12 ? 0.15 : 1
      eyes.forEach((eye, i) => {
        eye.scale.y = blink
        eye.position.x = (i ? 0.05 : -0.05) + rink.puck.x * 0.05
      })
      sign.say('YOU     ROBOT', `${rink.mine} : ${rink.theirs}`, note || 'First to seven')
    },
    view: () => ({
      score: running || rink.mine + rink.theirs ? rink.mine : 0,
      time: null,
      note: `${note}${rink.mine + rink.theirs ? ` ${rink.mine} to ${rink.theirs}.` : ''}`.trim(),
      power: null,
    }),
    dispose() {
      group.removeFromParent()
      parts.dispose()
    },
  }
}
