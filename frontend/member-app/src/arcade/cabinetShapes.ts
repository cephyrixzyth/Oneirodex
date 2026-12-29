import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Panel, Shape } from '../api/arcade'
import { CABINET, PLAY_DISTANCE } from './layout'

type Line = [number, number][]

/** Side view of the cabinet as [z, y]: feet, front, controls, screen, speaker, marquee, back. */
const SIDE: Line = [
  [-0.44, 0.02],
  [0.36, 0.02],
  [0.36, 0.86],
  [0.47, 0.92],
  [0.47, 0.99],
  [0.22, 1.12],
  [0.06, 1.66],
  [0.3, 1.74],
  [0.32, 1.98],
  [-0.38, 1.98],
  [-0.44, 1.9],
]
const INSIDE: Line = [
  [-0.42, 0.04],
  [0.33, 0.04],
  [0.33, 0.87],
  [0.44, 0.93],
  [0.44, 0.96],
  [0.18, 1.09],
  [0.02, 1.64],
  [0.27, 1.75],
  [0.29, 1.96],
  [-0.42, 1.96],
]
/** The same with a hollow behind the opening, for screens that curve or fold. */
const HOLLOW: Line = [
  [-0.42, 0.04],
  [0.33, 0.04],
  [0.33, 0.87],
  [0.44, 0.93],
  [0.44, 0.96],
  [0.18, 1.08],
  [-0.36, 1.08],
  [-0.38, 1.68],
  [0.27, 1.75],
  [0.29, 1.96],
  [-0.42, 1.96],
]
const TABLE_SIDE: Line = [
  [-0.36, 0.02],
  [0.36, 0.02],
  [0.36, 0.74],
  [-0.36, 0.74],
]

const DECK_TILT = 0.464

export interface ShapeInfo {
  /** How wide it stands. */
  width: number
  screen: {
    width: number
    height: number
    y: number
    z: number
    tilt: number
    fold: '' | 'dome' | 'triple'
  }
  bezel: { width: number; height: number } | null
  marquee: { width: number; height: number; y: number; z: number; tilt: number }
  /** Middle of the coin slot. */
  slot: THREE.Vector3
  /** Where the controls lie, and how steep. */
  deck: { y: number; z: number; tilt: number }
  /** From the middle of the cabinet to its player, and how far down they look. */
  stand: number
  pitch: number
}

const upright: ShapeInfo = {
  width: CABINET.width,
  screen: { width: 0.6, height: 0.45, y: 1.375, z: 0.123, tilt: -0.284, fold: '' },
  bezel: { width: 0.68, height: 0.56 },
  marquee: { width: 0.66, height: 0.19, y: 1.86, z: 0.297, tilt: -0.09 },
  slot: new THREE.Vector3(0.07, 0.62, 0.36),
  deck: { y: 1.035, z: 0.31, tilt: DECK_TILT },
  stand: PLAY_DISTANCE,
  pitch: -0.27,
}
const WIDE = 1.1
export const SHAPE_INFO: Record<Shape, ShapeInfo> = {
  upright,
  vertical: {
    ...upright,
    screen: { ...upright.screen, width: 0.405, height: 0.54, y: 1.375 },
  },
  cocktail: {
    ...upright,
    screen: { width: 0.52, height: 0.39, y: 0.752, z: -0.04, tilt: -Math.PI / 2, fold: '' },
    bezel: { width: 0.7, height: 0.7 },
    marquee: { width: 0.4, height: 0.115, y: 0.6, z: 0.365, tilt: 0 },
    slot: new THREE.Vector3(0.07, 0.4, 0.37),
    deck: { y: 0.67, z: 0.42, tilt: 0.12 },
    stand: 0.86,
    pitch: -0.82,
  },
  dome: {
    ...upright,
    width: WIDE,
    screen: { width: 0.98, height: 0.54, y: 1.39, z: 0.1, tilt: -0.12, fold: 'dome' },
    bezel: null,
    marquee: { ...upright.marquee, width: 0.98 },
    pitch: -0.2,
  },
  wide: {
    ...upright,
    width: WIDE,
    screen: { width: 1.0, height: 0.42, y: 1.38, z: 0.02, tilt: -0.12, fold: 'triple' },
    bezel: null,
    marquee: { ...upright.marquee, width: 0.98 },
    pitch: -0.2,
  },
}

function slab(points: Line, thickness: number, x: number) {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)))
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false })
  // Drawn in (z, y); turned so the thickness runs along x and the front is +z.
  geometry.rotateY(-Math.PI / 2)
  geometry.translate(x + thickness / 2, 0, 0)
  return geometry
}

export function painted(geometry: THREE.BufferGeometry, color: string) {
  const plain = geometry.index ? geometry.toNonIndexed() : geometry
  const { r, g, b } = new THREE.Color(color)
  const count = plain.getAttribute('position').count
  const colors = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) colors.set([r, g, b], i * 3)
  plain.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  if (plain !== geometry) geometry.dispose()
  return plain
}

export function merge(parts: THREE.BufferGeometry[]) {
  const merged = mergeGeometries(parts)
  parts.forEach((part) => part.dispose())
  return merged
}

/** Everything of a body that looks the same on every cabinet of its shape. */
export function bodyGeometry(shape: Shape) {
  const { width, slot } = SHAPE_INFO[shape]
  const inner = width - 0.08
  const parts: THREE.BufferGeometry[] = []
  const part = (geometry: THREE.BufferGeometry, color: string, x: number, y: number, z: number) => {
    geometry.translate(x, y, z)
    parts.push(painted(geometry, color))
  }
  if (shape === 'cocktail') {
    parts.push(painted(slab(TABLE_SIDE, inner, 0), '#14151c'))
    part(new THREE.BoxGeometry(width, 0.03, 0.78), '#1c1e28', 0, 0.732, 0)
    // The shelf the controls are on.
    part(new THREE.BoxGeometry(0.62, 0.05, 0.16), '#1c1e28', 0, 0.64, 0.42)
  } else {
    parts.push(painted(slab(width > CABINET.width ? HOLLOW : INSIDE, inner, 0), '#14151c'))
    for (let i = -3; i <= 3; i++) {
      const hole = new THREE.BoxGeometry(0.05, 0.012, 0.01)
      hole.rotateX(-1.15)
      part(hole, '#05060a', i * 0.075, 1.7, 0.165)
    }
  }
  // Coin door with two flaps under the slots.
  const door = slot.z - 0.02
  part(new THREE.BoxGeometry(0.34, 0.42, 0.02), '#2a2c35', 0, slot.y - 0.1, door)
  part(new THREE.BoxGeometry(0.09, 0.07, 0.02), '#8f9099', -0.07, slot.y - 0.2, door + 0.015)
  part(new THREE.BoxGeometry(0.09, 0.07, 0.02), '#8f9099', 0.07, slot.y - 0.2, door + 0.015)
  return merge(parts)
}

/** Both sides in one piece, with the art laid out from back to front and floor to top. */
export function sideGeometry(shape: Shape) {
  const { width } = SHAPE_INFO[shape]
  const line = shape === 'cocktail' ? TABLE_SIDE : SIDE
  const sides = merge([slab(line, 0.03, -width / 2 + 0.02), slab(line, 0.03, width / 2 - 0.02)])
  const zs = line.map(([z]) => z)
  const ys = line.map(([, y]) => y)
  const [left, right] = [Math.min(...zs), Math.max(...zs)]
  const [low, high] = [Math.min(...ys), Math.max(...ys)]
  const position = sides.getAttribute('position')
  const uv = sides.getAttribute('uv')
  for (let i = 0; i < position.count; i++) {
    const along = (position.getZ(i) - left) / (right - left)
    // On the far side the picture is seen from behind, so it is turned over.
    uv.setXY(i, position.getX(i) > 0 ? 1 - along : along, (position.getY(i) - low) / (high - low))
  }
  return sides
}

/** A screen as it hangs in the cabinet, with the picture across all of it. */
export function screenGeometry(shape: Shape) {
  const { width, height, fold } = SHAPE_INFO[shape].screen
  if (fold === 'dome') {
    const geometry = new THREE.PlaneGeometry(width, height, 28, 16)
    const position = geometry.getAttribute('position')
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i) / (width / 2)
      const y = position.getY(i) / (height / 2)
      position.setZ(i, -0.24 * (1 - Math.min(1, x * x * 0.85 + y * y * 0.35)))
    }
    geometry.computeVertexNormals()
    return geometry
  }
  if (fold === 'triple') {
    const part = width / 3
    return merge(
      [-1, 0, 1].map((side) => {
        const plane = new THREE.PlaneGeometry(part * 0.985, height)
        const uv = plane.getAttribute('uv')
        for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + side + 1) / 3)
        plane.rotateY(-side * 0.42)
        plane.translate(side * part * 0.955, 0, side ? 0.068 : 0)
        return plane
      }),
    )
  }
  return new THREE.PlaneGeometry(width, height)
}

/** Where buttons sit on the deck: [x, along the slope, colour]. */
export const SIX: [number, number, string][] = [
  [0.02, -0.02, '#e0b02c'],
  [0.095, -0.02, '#2f8fdc'],
  [0.17, -0.02, '#3aa655'],
  [0.02, 0.055, '#d8322f'],
  [0.095, 0.055, '#eceff4'],
  [0.17, 0.055, '#9a5bd0'],
]
/** Physical buttons of each panel, as places in the six. */
export const PANEL_BUTTONS: Record<Panel, number[]> = {
  six: [0, 1, 2, 3, 4, 5],
  four: [0, 1, 3, 4],
  two: [3, 4],
  one: [3],
  twin: [],
}

/** Stick and buttons, lying at the origin and facing up. */
export function panelGeometry(panel: Panel) {
  const parts: THREE.BufferGeometry[] = []
  const put = (geometry: THREE.BufferGeometry, color: string, x: number, along: number) => {
    geometry.translate(x, 0, along)
    parts.push(painted(geometry, color))
  }
  for (const x of panel === 'twin' ? [-0.17, 0.17] : [-0.19]) {
    const shaft = new THREE.CylinderGeometry(0.008, 0.008, 0.07, 10)
    shaft.translate(0, 0.035, 0)
    put(shaft, '#b8bac2', x, 0.02)
    const knob = new THREE.SphereGeometry(0.024, 16, 12)
    knob.translate(0, 0.085, 0)
    put(knob, x > 0 ? '#2f8fdc' : '#d8322f', x, 0.02)
    put(new THREE.CylinderGeometry(0.035, 0.037, 0.008, 18), '#30323c', x, 0.02)
  }
  for (const index of PANEL_BUTTONS[panel]) {
    const [x, along, color] = SIX[index]
    const button = new THREE.CylinderGeometry(0.018, 0.021, 0.018, 16)
    button.translate(0, 0.009, 0)
    put(button, color, x, along)
  }
  for (const x of [-0.05, 0.05]) {
    const start = new THREE.CylinderGeometry(0.013, 0.015, 0.012, 14)
    start.translate(0, 0.006, 0)
    put(start, '#eceff4', x, -0.09 + (panel === 'twin' ? 0.09 : 0))
  }
  return merge(parts)
}

/** The two lit coin slots, around the right one. */
export function lampGeometry() {
  return merge(
    [-0.14, 0].map((x) => {
      const slot = new THREE.BoxGeometry(0.055, 0.075, 0.012)
      slot.translate(x, 0, -0.004)
      return painted(slot, '#ff5a1f')
    }),
  )
}
