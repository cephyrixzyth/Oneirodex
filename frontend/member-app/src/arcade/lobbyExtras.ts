import * as THREE from 'three'
import { canvasTexture } from './cabinetArt'
import { extraBody } from './den/extraModels'
import { HALL, LOBBY } from './layout'
import type { RoomLook } from './looks'

const WINDOWS = [
  { x: HALL.width / 2 - 0.02, z: -1.9, yaw: -Math.PI / 2 },
  { x: -2.9, z: LOBBY.depth / 2 - 0.02, yaw: Math.PI },
  { x: 2.9, z: LOBBY.depth / 2 - 0.02, yaw: Math.PI },
]
/** Where the stairs stand: beside the door into the arcade. */
const [WINDOW_FRAME] = ['#c8ccd8']
export const STAIRS = { x: 3.1, z: -LOBBY.depth / 2 + 0.03, width: 1.3, height: 2.2 }

/** A flight of steps as one sees it from its foot, or from its top. */
function flight(look: RoomLook, up: boolean, name: string) {
  const { context, texture } = canvasTexture(384, 640)
  if (!context) return texture
  const [w, h] = [384, 640]
  const back = context.createLinearGradient(0, 0, 0, h)
  back.addColorStop(up ? 0 : 1, '#3b3f5c')
  back.addColorStop(up ? 1 : 0, '#0c0d16')
  context.fillStyle = back
  context.fillRect(0, 0, w, h)
  const steps = 9
  for (let i = 0; i < steps; i++) {
    // The far end is the narrow one.
    const part = i / steps
    const wide = w * (0.96 - part * 0.5)
    const tall = 52 - part * 26
    const y = up ? h - 40 - part * 380 : h * 0.62 + (1 - (1 - part) ** 2) * 190
    const light = up ? 0.28 + part * 0.5 : 0.62 - part * 0.5
    context.fillStyle = `rgb(${Math.round(150 * light)} ${Math.round(150 * light)} ${Math.round(190 * light)})`
    context.fillRect((w - wide) / 2, y - tall, wide, tall)
    context.fillStyle = look.neon[up ? 0 : 1]
    context.globalAlpha = 0.85 - part * 0.5
    context.fillRect((w - wide) / 2, y - tall, wide, 5)
    context.globalAlpha = 1
  }
  context.fillStyle = 'rgb(8 9 16 / 0.72)'
  context.fillRect(0, 24, w, 96)
  context.fillStyle = '#fff'
  context.textAlign = 'center'
  context.font = '800 44px system-ui, sans-serif'
  context.fillText(up ? '▲ UP' : '▼ DOWN', w / 2, 66)
  context.font = '500 28px system-ui, sans-serif'
  context.fillText(name, w / 2, 104, w - 30)
  return texture
}

/** Windows and stairs of a lobby. `up` and `down` name the floors there; empty for none. */
export function buildLobbyExtras(
  root: THREE.Object3D,
  look: RoomLook,
  options: { view: THREE.Material | null; up: string; down: string },
) {
  const group = new THREE.Group()
  root.add(group)
  const targets: THREE.Mesh[] = []
  if (options.view) {
    const frame = extraBody({
      id: 'w',
      kind: 'window',
      at: [0, 0, 0],
      turn: [0, 0, 0, 1],
      color: WINDOW_FRAME,
    })!
    const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 })
    const pane = new THREE.PlaneGeometry(1.6, 1.2)
    for (const { x, z, yaw } of WINDOWS) {
      const window = new THREE.Group()
      const glass = new THREE.Mesh(pane, options.view)
      glass.position.set(0, 0.65, -0.006)
      window.add(new THREE.Mesh(frame, paint), glass)
      window.position.set(x, 1.05, z)
      window.rotation.y = yaw
      group.add(window)
    }
  }
  const lit = new THREE.MeshBasicMaterial({
    color: new THREE.Color(look.neon[0]).multiplyScalar(1.8),
  })
  const post = new THREE.BoxGeometry(0.05, STAIRS.height, 0.06)
  const lintel = new THREE.BoxGeometry(STAIRS.width + 0.1, 0.05, 0.06)
  for (const [name, side] of [
    [options.up, 1],
    [options.down, -1],
  ] as const) {
    if (!name) continue
    const way = new THREE.Mesh(
      new THREE.PlaneGeometry(STAIRS.width, STAIRS.height),
      new THREE.MeshBasicMaterial({ map: flight(look, side > 0, name) }),
    )
    way.position.set(side * STAIRS.x, STAIRS.height / 2, STAIRS.z)
    way.userData.stairs = side
    group.add(way)
    targets.push(way)
    for (const edge of [-1, 1]) {
      const bar = new THREE.Mesh(post, lit)
      bar.position.set(side * STAIRS.x + (edge * STAIRS.width) / 2, STAIRS.height / 2, STAIRS.z)
      group.add(bar)
    }
    const top = new THREE.Mesh(lintel, lit)
    top.position.set(side * STAIRS.x, STAIRS.height + 0.02, STAIRS.z)
    group.add(top)
  }
  return {
    group,
    targets,
    /** Somebody walks into the stairs: 1 is up, -1 is down, 0 is neither. */
    at(x: number, z: number) {
      if (z > STAIRS.z + 0.42) return 0
      const hit = targets.find((way) => Math.abs(way.position.x - x) < STAIRS.width / 2 - 0.1)
      return hit ? (hit.userData.stairs as number) : 0
    },
  }
}
export type LobbyExtras = ReturnType<typeof buildLobbyExtras>
