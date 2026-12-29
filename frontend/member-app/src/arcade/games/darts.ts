import * as THREE from 'three'
import { canvasTexture } from '../cabinetArt'
import { kit } from '../kit'
import { createGrasp, createParts, createSign, onWall } from './kit'
import { DART_RINGS, dartScore } from './rules'
import type { Game, GameHost } from './types'

const BOARD = { y: 1.73, z: -2.37, r: 0.17 }
const DARTS = 9

interface Dart {
  mesh: THREE.Object3D
  state: 'held' | 'fly' | 'stuck'
  speed: THREE.Vector3
}

/** Nine darts, as many points as you can. */
export function createDarts(host: GameHost): Game {
  const parts = createParts()
  const group = new THREE.Group()
  const cabinet = kit()
  cabinet.box([0.62, 0.62, 0.05], '#3a2418', [0, BOARD.y, BOARD.z - 0.05])
  cabinet.box([0.66, 0.03, 0.07], '#d9a441', [0, BOARD.y + 0.325, BOARD.z - 0.045])
  cabinet.box([0.66, 0.03, 0.07], '#d9a441', [0, BOARD.y - 0.325, BOARD.z - 0.045])
  cabinet.box([0.9, 0.012, 0.06], '#f3efe4', [0, 0.006, -0.05])
  cabinet.rod(0.02, 0.03, 0.95, '#23252e', [0.5, 0.475, -0.1])
  cabinet.box([0.22, 0.03, 0.16], '#d9a441', [0.5, 0.96, -0.1])
  group.add(new THREE.Mesh(parts.own(cabinet.done()), parts.painted))
  const face = canvasTexture(512, 512)
  parts.own(face.texture)
  drawBoard(face.context)
  const board = new THREE.Mesh(
    parts.own(new THREE.CircleGeometry(BOARD.r * 1.28, 48)),
    parts.own(new THREE.MeshBasicMaterial({ map: face.texture })),
  )
  board.position.set(0, BOARD.y, BOARD.z)
  group.add(board)
  const sign = createSign(parts, 0.9, 0.4, '#ffb14a')
  sign.mesh.position.set(0, 2.32, BOARD.z - 0.02)
  group.add(sign.mesh)
  const target = new THREE.Mesh(parts.own(new THREE.BoxGeometry(1.2, 2.4, 0.3)), parts.unseen)
  target.position.set(0, 1.4, BOARD.z)
  group.add(target)
  const shape = kit()
  shape.rod(0.0016, 0.0003, 0.035, '#c9ced9', [0, 0, -0.045], [Math.PI / 2, 0, 0])
  shape.rod(0.004, 0.0034, 0.05, '#e0b24a', [0, 0, -0.005], [Math.PI / 2, 0, 0])
  shape.box([0.022, 0.0012, 0.03], '#e2483d', [0, 0, 0.045])
  shape.box([0.0012, 0.022, 0.03], '#e2483d', [0, 0, 0.045])
  const dartGeometry = parts.own(shape.done())
  const cross = new THREE.Mesh(
    parts.own(new THREE.RingGeometry(0.006, 0.0085, 24)),
    parts.glow('#7dff9a'),
  )
  cross.visible = false
  group.add(cross)

  let darts: Dart[] = []
  let running = false
  let thrown = 0
  let total = 0
  let turn = 0
  let note = ''
  let clear = 0
  let clock = 0
  const badges = new Set<string>()
  const grasp = createGrasp<Dart>()
  const ahead = new THREE.Vector3(0, 0, -1)
  const way = new THREE.Vector3()

  function make(state: Dart['state']) {
    const mesh = new THREE.Mesh(dartGeometry, parts.painted)
    group.add(mesh)
    const dart: Dart = { mesh, state, speed: new THREE.Vector3() }
    darts.push(dart)
    return dart
  }
  function sweep(all = false) {
    darts = darts.filter((dart) => {
      if (!all && dart.state !== 'stuck') return true
      dart.mesh.removeFromParent()
      return false
    })
  }
  function start() {
    sweep(true)
    running = true
    thrown = total = turn = clear = 0
    note = 'Nine darts. The 20 is on top.'
    badges.clear()
  }
  function land(dart: Dart, x: number, y: number) {
    const { points, name } = dartScore(x / BOARD.r, y / BOARD.r)
    dart.state = 'stuck'
    dart.mesh.position.set(x, BOARD.y + y, BOARD.z + 0.062)
    // Beside the board it falls down; the wall is not made of cork.
    if (Math.hypot(x, y) > BOARD.r * 1.7) dart.mesh.visible = false
    host.noise(points ? 'knock' : 'bad')
    count(points, name)
  }
  function count(points: number, name: string) {
    if (!running) return
    thrown++
    total += points
    turn += points
    note = points ? `${name}: ${points}` : name
    if (name === 'Bullseye') badges.add('bullseye')
    if (thrown % 3) return
    if (turn === 180) badges.add('ton-eighty')
    note += `. This round ${turn}.`
    turn = 0
    clear = 1.3
    if (thrown < DARTS) return
    running = false
    note = `${total} points with nine darts.`
    host.noise('end')
    host.finish('darts', total, [...badges])
  }
  /** Nobody holds still: the aim wanders, and it is up to you when to throw. */
  function aim(ray: THREE.Ray) {
    const at = onWall(ray, BOARD.z)
    if (!at) return null
    at.x += Math.sin(clock * 1.9) * 0.019 + Math.sin(clock * 3.1) * 0.006
    at.y += Math.cos(clock * 1.5) * 0.021 + Math.sin(clock * 2.7) * 0.006
    return at
  }
  return {
    id: 'darts',
    name: 'Darts',
    help: {
      screen: 'Point at the board. The ring wanders: click when it is where you want it.',
      hands: 'Squeeze the grip for a dart, and throw it at the board.',
    },
    group,
    stand: { x: 0, z: -0.9, pitch: 0.16, fov: 46 },
    size: [{ x: 0.5, z: -0.1, w: 0.12, d: 0.1 }],
    target,
    get running() {
      return running
    },
    start,
    stop() {
      running = false
      sweep(true)
      cross.visible = false
    },
    press(ray) {
      if (!running || clear > 0 || darts.some(({ state }) => state === 'fly')) return
      const at = aim(ray)
      if (!at) return
      const dart = make('fly')
      dart.mesh.position.set(0.18, 1.45, -0.95)
      dart.speed.copy(at).sub(dart.mesh.position).multiplyScalar(5)
      dart.speed.y += 9.81 * 0.1
    },
    release() {},
    tick(seconds, { ray, hands }) {
      clock += seconds
      if (clear > 0 && (clear -= seconds) <= 0) sweep()
      const at = ray && running && clear <= 0 ? aim(ray) : null
      cross.visible = Boolean(at)
      if (at) cross.position.set(at.x, at.y, BOARD.z + 0.02)
      const loose = grasp.update(hands, () => {
        if (!running) start()
        return clear > 0 ? null : make('held')
      })
      for (const hand of hands) {
        const dart = grasp.held.get(hand.key)
        if (!dart) continue
        dart.mesh.position.copy(hand.at)
        dart.mesh.quaternion.copy(hand.turn)
      }
      for (const { thing, hand } of loose) {
        thing.state = 'fly'
        thing.speed.copy(hand?.speed || way.set(0, 0, 0)).multiplyScalar(1.35)
      }
      for (const dart of darts) {
        if (dart.state !== 'fly') continue
        const { position, quaternion } = dart.mesh
        const before = position.z
        dart.speed.y -= 9.81 * seconds
        position.addScaledVector(dart.speed, seconds)
        if (dart.speed.lengthSq() > 0.01)
          quaternion.setFromUnitVectors(ahead, way.copy(dart.speed).normalize())
        if (before >= BOARD.z && position.z < BOARD.z) {
          const part = (before - BOARD.z) / (before - position.z)
          position.addScaledVector(dart.speed, -seconds * (1 - part))
          land(dart, position.x, position.y - BOARD.y)
        } else if (position.y < 0 || position.z > 3) {
          dart.state = 'stuck'
          dart.mesh.visible = false
          // One that slipped out of the hand does not count.
          if (position.z < -0.8) count(0, 'On the floor')
        }
      }
      sign.say('DARTS', String(total), running ? `${DARTS - thrown} left` : note || 'Nine darts')
    },
    view: () => ({ score: total, time: null, note, power: null }),
    dispose() {
      sweep(true)
      group.removeFromParent()
      parts.dispose()
    },
  }
}

function drawBoard(context: CanvasRenderingContext2D | null) {
  if (!context) return
  const middle = 256
  const outer = middle / 1.28
  context.fillStyle = '#14151c'
  context.beginPath()
  context.arc(middle, middle, middle, 0, 7)
  context.fill()
  const slice = Math.PI / 10
  const ring = (from: number, to: number, index: number, color: string) => {
    const start = -Math.PI / 2 - slice / 2 + index * slice
    context.fillStyle = color
    context.beginPath()
    context.arc(middle, middle, to * outer, start, start + slice)
    context.arc(middle, middle, from * outer, start + slice, start, true)
    context.fill()
  }
  const names = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5]
  names.forEach((name, index) => {
    const even = index % 2 === 0
    ring(DART_RINGS.outer, 1, index, even ? '#20222c' : '#f0e2c0')
    const [a, b] = DART_RINGS.triple
    ring(a, b, index, even ? '#d5443b' : '#2f9e62')
    ring(DART_RINGS.double[0], 1, index, even ? '#d5443b' : '#2f9e62')
    const turn = index * slice
    context.fillStyle = '#fff'
    context.font = '800 34px system-ui, sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(
      String(name),
      middle + Math.sin(turn) * outer * 1.14,
      middle - Math.cos(turn) * outer * 1.14,
    )
  })
  for (const [far, color] of [
    [DART_RINGS.outer, '#2f9e62'],
    [DART_RINGS.bull, '#d5443b'],
  ] as const) {
    context.fillStyle = color
    context.beginPath()
    context.arc(middle, middle, far * outer, 0, 7)
    context.fill()
  }
}
