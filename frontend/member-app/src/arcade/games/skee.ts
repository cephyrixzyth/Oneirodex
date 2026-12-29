import * as THREE from 'three'
import { canvasTexture } from '../cabinetArt'
import { kit } from '../kit'
import { createGrasp, createParts, createSign, onWall } from './kit'
import { SKEE_HOLES, skeeScore, swing } from './rules'
import type { Game, GameHost } from './types'

const LANE = { y: 0.44, end: -2.2, half: 0.35 }
const BALL = 0.045
const BALLS = 9
const RISE = 0.85
const FOOT = { y: 0.62, z: -2.45 }

/** Where a ball comes down on the board: how fast it was says how high. */
export function skeeLanding(x: number, drift: number, speed: number) {
  return { x: x + drift * 0.9, y: (speed - 2.6) * 0.27 }
}

/** Nine balls up the ramp. */
export function createSkee(host: GameHost): Game {
  const parts = createParts()
  const group = new THREE.Group()
  const body = kit()
  body.box([0.86, 0.4, 2.3], '#3a2a6b', [0, 0.2, -1.12])
  body.box([0.72, 0.02, 2.25], '#c98a4a', [0, LANE.y - 0.03, -1.1])
  body.box([0.72, 0.03, 0.3], '#a86c34', [0, LANE.y + 0.02, -2.28], [0.5, 0, 0])
  for (const x of [-0.4, 0.4]) {
    body.box([0.06, 0.14, 2.35], '#5b45a3', [x, LANE.y + 0.02, -1.15])
    body.box([0.05, 1.5, 1.05], '#3a2a6b', [x, 1.05, -2.9])
  }
  body.box([0.86, 0.5, 0.05], '#3a2a6b', [0, 0.36, -2.42])
  body.box([0.86, 2.0, 0.06], '#2a1f4e', [0, 1, -3.4])
  // The balls lie in a tray on the left, where a hand finds them.
  body.box([0.2, 0.06, 0.5], '#ffd84a', [-0.58, LANE.y + 0.18, -0.35])
  body.box([0.05, 0.58, 0.05], '#23252e', [-0.58, 0.3, -0.35])
  group.add(new THREE.Mesh(parts.own(body.done()), parts.painted))
  const face = canvasTexture(384, 512)
  parts.own(face.texture)
  drawRings(face.context)
  /** The board, with its lower middle at the foot; what is up on it is +y. */
  const slope = new THREE.Group()
  slope.position.set(0, FOOT.y, FOOT.z)
  slope.rotation.x = -RISE
  const width = 0.75
  const plane = new THREE.Mesh(
    parts.own(new THREE.PlaneGeometry(width, 1).translate(0, 0.5, 0)),
    parts.own(new THREE.MeshBasicMaterial({ map: face.texture })),
  )
  slope.add(plane)
  for (const { x, y, r } of SKEE_HOLES) {
    const ring = new THREE.Mesh(
      parts.own(new THREE.CylinderGeometry(r, r, 0.05, 36, 1, true).rotateX(Math.PI / 2)),
      parts.own(
        new THREE.MeshStandardMaterial({
          color: new THREE.Color('#f3efe4'),
          roughness: 0.5,
          side: THREE.DoubleSide,
        }),
      ),
    )
    ring.position.set(x, y, 0.025)
    slope.add(ring)
  }
  parts.still(slope)
  group.add(slope)
  const sign = createSign(parts, 0.86, 0.36, '#c78bff')
  sign.mesh.position.set(0, 1.86, -2.86)
  group.add(sign.mesh)
  const target = new THREE.Mesh(parts.own(new THREE.BoxGeometry(0.9, 2, 3.4)), parts.unseen)
  target.position.set(0, 1, -1.7)
  group.add(target)
  const ballGeometry = parts.own(new THREE.IcosahedronGeometry(BALL, 2))
  const ballMaterial = parts.plain('#e2483d', 0.35)
  const tray = parts.own(new THREE.InstancedMesh(ballGeometry, ballMaterial, BALLS))
  const place = new THREE.Matrix4()
  for (let i = 0; i < BALLS; i++) {
    place.setPosition(-0.62 + (i % 2) * 0.09, LANE.y + 0.25, -0.54 + Math.floor(i / 2) * 0.095)
    tray.setMatrixAt(i, place)
  }
  group.add(tray)
  const ball = new THREE.Mesh(ballGeometry, ballMaterial)
  ball.visible = false
  group.add(ball)
  const arrow = new THREE.Mesh(
    parts.own(new THREE.BoxGeometry(0.016, 0.004, 0.7).translate(0, 0, -0.35)),
    parts.glow('#7dff9a'),
  )
  arrow.visible = false
  group.add(arrow)

  let running = false
  let used = 0
  let score = 0
  let note = ''
  let hold: number | null = null
  let state: 'none' | 'held' | 'roll' | 'fly' | 'sink' = 'none'
  let age = 0
  let pace = 0
  let drift = 0
  const from = new THREE.Vector3()
  const to = new THREE.Vector3()
  const grasp = createGrasp<true>()
  function start() {
    running = true
    used = score = 0
    state = 'none'
    note = 'Nine balls. The small holes count most.'
    tray.count = BALLS
    ball.visible = false
  }
  function roll(x: number, speed: number, across: number) {
    state = 'roll'
    ball.visible = true
    pace = Math.min(8, speed)
    drift = across
    ball.position.set(THREE.MathUtils.clamp(x, -0.3, 0.3), LANE.y + BALL - 0.02, -0.1)
    host.noise('roll')
  }
  function take() {
    tray.count = BALLS - 1 - used
    used++
  }
  /** Where the mouse points on the board: left and right. */
  const across = (ray: THREE.Ray) => onWall(ray, -2.8)?.x ?? 0
  return {
    id: 'skee',
    name: 'Skeeball',
    help: {
      screen: 'Point left or right and hold the button: the longer the bar, the higher the ball.',
      hands: 'Take a ball with the grip and roll it up the lane.',
    },
    group,
    stand: { x: 0, z: 0.55, pitch: -0.24, fov: 58 },
    size: [
      { x: 0, z: -1.7, w: 0.45, d: 1.72 },
      { x: -0.58, z: -0.35, w: 0.1, d: 0.25 },
    ],
    target,
    get running() {
      return running
    },
    start,
    stop() {
      running = false
      hold = null
      ball.visible = arrow.visible = false
      state = 'none'
    },
    press() {
      if (running && state === 'none' && used < BALLS) hold = 0
    },
    release(ray) {
      if (hold === null) return
      const power = swing(hold)
      hold = null
      const goal = across(ray)
      take()
      const speed = 2.6 + power * 3.6
      roll(goal * 0.3, speed, goal * 0.78)
    },
    tick(seconds, { ray, hands }) {
      if (hold !== null) hold += seconds
      arrow.visible = Boolean(ray) && running && state === 'none'
      if (ray && arrow.visible) {
        const goal = across(ray)
        arrow.position.set(goal * 0.3, LANE.y - 0.012, -0.1)
        arrow.rotation.y = Math.atan2(-goal * 0.7, 2.2)
      }
      const loose = grasp.update(hands, () => {
        if (!running) start()
        if (state !== 'none' || used >= BALLS) return null
        take()
        state = 'held'
        ball.visible = true
        return true
      })
      for (const hand of hands) if (grasp.held.has(hand.key)) ball.position.copy(hand.at)
      for (const { hand } of loose) {
        const speed = -(hand?.speed.z || 0)
        if (hand && speed > 0.7) roll(hand.at.x, speed * 1.15, hand.speed.x / Math.max(1, speed))
        else {
          // Put down again: it goes back into the tray.
          used--
          tray.count = BALLS - used
          ball.visible = false
          state = 'none'
        }
      }
      age += seconds
      if (state === 'roll') {
        pace *= Math.exp(-seconds * 0.1)
        ball.position.z -= pace * seconds
        ball.position.x += drift * 0.45 * pace * seconds * 0.5
        if (Math.abs(ball.position.x) > LANE.half - BALL) {
          ball.position.x = Math.sign(ball.position.x) * (LANE.half - BALL)
          drift *= -0.6
        }
        ball.rotation.x -= (pace * seconds) / BALL
        if (ball.position.z < LANE.end) {
          const { x, y } = skeeLanding(ball.position.x, drift * 0.35, pace)
          state = 'fly'
          age = 0
          from.copy(ball.position)
          to.set(THREE.MathUtils.clamp(x, -0.34, 0.34), THREE.MathUtils.clamp(y, 0, 0.97), 0)
        }
      } else if (state === 'fly') {
        const part = Math.min(1, age / 0.42)
        const land = slope.localToWorld(to.clone().setZ(BALL))
        group.worldToLocal(land)
        ball.position.lerpVectors(from, land, part)
        ball.position.y += Math.sin(part * Math.PI) * 0.22
        if (part === 1) {
          const points = skeeScore(to.x, to.y)
          score += points
          note = points ? `${points} points` : 'Too slow. It rolled back.'
          host.noise(points >= 40 ? 'good' : 'knock')
          state = 'sink'
          age = 0
        }
      } else if (state === 'sink') {
        ball.position.y -= seconds * 0.35
        ball.position.z -= seconds * 0.1
        if (age > 0.35) {
          ball.visible = false
          state = 'none'
          if (used >= BALLS && running) {
            running = false
            note = `${score} points with nine balls.`
            host.noise('end')
            host.finish('skee', score, score >= 300 ? ['high-roller'] : [])
          }
        }
      }
      sign.say(
        'SKEEBALL',
        String(score),
        running ? `${BALLS - used} left` : note || 'Nine balls',
        hold === null ? null : swing(hold),
      )
    },
    view: () => ({ score, time: null, note, power: hold === null ? null : swing(hold) }),
    dispose() {
      group.removeFromParent()
      parts.dispose()
    },
  }
}

function drawRings(context: CanvasRenderingContext2D | null) {
  if (!context) return
  const { width: w, height: h } = context.canvas
  const metre = w / 0.75
  context.fillStyle = '#2f5fb5'
  context.fillRect(0, 0, w, h)
  context.fillStyle = '#244b92'
  for (let i = -8; i < 14; i++) {
    context.beginPath()
    context.moveTo(i * 60, h)
    context.lineTo(i * 60 + 30, h)
    context.lineTo(i * 60 + 230, 0)
    context.lineTo(i * 60 + 200, 0)
    context.fill()
  }
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  for (const { x, y, r, points } of [...SKEE_HOLES].reverse()) {
    const [px, py] = [w / 2 + x * metre, h - y * h]
    context.fillStyle = points === 20 ? '#1b2f5c' : '#090a12'
    context.beginPath()
    context.ellipse(px, py, r * metre, r * h, 0, 0, 7)
    context.fill()
    context.fillStyle = '#ffd84a'
    context.font = `800 ${points === 20 ? 26 : 22}px system-ui, sans-serif`
    context.fillText(String(points), px, points === 20 ? py + r * h * 0.72 : py)
  }
  context.fillStyle = '#fff'
  context.fillText('10', w / 2, h - 22)
}
