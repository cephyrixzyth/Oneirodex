import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CABINET, type Spot } from './layout'

/** Side view of the cabinet as [z, y]: feet, front, controls, screen, speaker, marquee, back. */
const SIDE: [number, number][] = [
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
const INSIDE: [number, number][] = [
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

export const SCREEN = { width: 0.6, height: 0.45, y: 1.375, z: 0.123, tilt: -0.284 }
const DECK_TILT = 0.464
/** Middle of the coin slot, on the cabinet. */
export const COIN_SLOT = new THREE.Vector3(0.07, 0.62, 0.36)

function slab(points: [number, number][], thickness: number, x: number) {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)))
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false })
  // Drawn in (z, y); turned so the thickness runs along x and the front is +z.
  geometry.rotateY(-Math.PI / 2)
  geometry.translate(x + thickness / 2, 0, 0)
  return geometry
}

function painted(geometry: THREE.BufferGeometry, color: string) {
  const plain = geometry.index ? geometry.toNonIndexed() : geometry
  const { r, g, b } = new THREE.Color(color)
  const count = plain.getAttribute('position').count
  const colors = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) colors.set([r, g, b], i * 3)
  plain.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  if (plain !== geometry) geometry.dispose()
  return plain
}

function merge(parts: THREE.BufferGeometry[]) {
  const merged = mergeGeometries(parts)
  parts.forEach((part) => part.dispose())
  return merged
}

/** Everything that looks the same on every cabinet, in one mesh. */
function bodyGeometry() {
  const parts = [painted(slab(INSIDE, 0.68, 0), '#14151c')]
  const part = (geometry: THREE.BufferGeometry, color: string, x: number, y: number, z: number) => {
    geometry.translate(x, y, z)
    parts.push(painted(geometry, color))
  }
  // Coin door with two slots.
  part(new THREE.BoxGeometry(0.34, 0.42, 0.02), '#2a2c35', 0, 0.52, 0.34)
  part(new THREE.BoxGeometry(0.09, 0.07, 0.02), '#8f9099', -0.07, 0.42, 0.355)
  part(new THREE.BoxGeometry(0.09, 0.07, 0.02), '#8f9099', 0.07, 0.42, 0.355)
  // Speaker holes under the marquee.
  for (let i = -3; i <= 3; i++) {
    const hole = new THREE.BoxGeometry(0.05, 0.012, 0.01)
    hole.rotateX(-1.15)
    part(hole, '#05060a', i * 0.075, 1.7, 0.165)
  }
  // Controls, laid on the sloped deck.
  const deck = (geometry: THREE.BufferGeometry, color: string, x: number, along: number) => {
    geometry.rotateX(DECK_TILT)
    part(
      geometry,
      color,
      x,
      1.035 - along * Math.sin(DECK_TILT),
      0.31 + along * Math.cos(DECK_TILT),
    )
  }
  const shaft = new THREE.CylinderGeometry(0.008, 0.008, 0.07, 10)
  shaft.translate(0, 0.035, 0)
  deck(shaft, '#b8bac2', -0.19, 0.02)
  const knob = new THREE.SphereGeometry(0.024, 16, 12)
  knob.translate(0, 0.085, 0)
  deck(knob, '#d8322f', -0.19, 0.02)
  deck(new THREE.CylinderGeometry(0.035, 0.037, 0.008, 18), '#30323c', -0.19, 0.02)
  const colors = ['#e0b02c', '#2f8fdc', '#3aa655', '#d8322f', '#eceff4', '#9a5bd0']
  colors.forEach((color, i) => {
    const button = new THREE.CylinderGeometry(0.018, 0.021, 0.018, 16)
    button.translate(0, 0.009, 0)
    deck(button, color, 0.02 + (i % 3) * 0.075, i < 3 ? -0.02 : 0.055)
  })
  for (const x of [-0.05, 0.05]) {
    const start = new THREE.CylinderGeometry(0.013, 0.015, 0.012, 14)
    start.translate(0, 0.006, 0)
    deck(start, '#eceff4', x, -0.09)
  }
  return merge(parts)
}

/** Small lamps: the coin slots and a line of light around the marquee. */
function lampGeometry() {
  const parts: THREE.BufferGeometry[] = []
  for (const x of [-0.07, 0.07]) {
    const slot = new THREE.BoxGeometry(0.055, 0.075, 0.012)
    slot.translate(x, 0.62, 0.356)
    parts.push(painted(slot, '#ff5a1f'))
  }
  return merge(parts)
}

/** A steady colour for each game, so a cabinet looks the same on every visit. */
export function gameHue(text: string) {
  let hash = 2166136261
  for (const letter of text) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619)
  return (hash >>> 0) % 360
}

export function drawMarquee(context: CanvasRenderingContext2D, name: string, hue: number) {
  const { width, height } = context.canvas
  const shine = context.createLinearGradient(0, 0, width, height)
  shine.addColorStop(0, `hsl(${hue} 85% 30%)`)
  shine.addColorStop(0.5, `hsl(${(hue + 25) % 360} 90% 45%)`)
  shine.addColorStop(1, `hsl(${(hue + 60) % 360} 85% 28%)`)
  context.fillStyle = shine
  context.fillRect(0, 0, width, height)
  context.fillStyle = 'rgb(255 255 255 / 10%)'
  for (let x = -height; x < width; x += 46) {
    context.beginPath()
    context.moveTo(x, height)
    context.lineTo(x + height, 0)
    context.lineTo(x + height + 16, 0)
    context.lineTo(x + 16, height)
    context.fill()
  }
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  let size = 74
  const font = () => {
    context.font = `800 ${size}px system-ui, sans-serif`
  }
  font()
  while (size > 24 && context.measureText(name).width > width - 40) {
    size -= 4
    font()
  }
  let text = name
  while (text.length > 4 && context.measureText(text + '…').width > width - 40 && size <= 24)
    text = text.slice(0, -1)
  if (text !== name) text = text.trimEnd() + '…'
  context.lineWidth = 8
  context.lineJoin = 'round'
  context.strokeStyle = 'rgb(0 0 0 / 65%)'
  context.strokeText(text, width / 2, height / 2)
  context.fillStyle = '#fff'
  context.fillText(text, width / 2, height / 2)
}

/** The screen of a cabinet nobody plays: the cover, and what to do. */
export function drawIdle(
  context: CanvasRenderingContext2D,
  lines: { title: string; prompt: string },
  hue: number,
  cover?: CanvasImageSource & { width: number; height: number },
) {
  const { width, height } = context.canvas
  context.fillStyle = `hsl(${hue} 55% 8%)`
  context.fillRect(0, 0, width, height)
  context.textAlign = 'center'
  context.textBaseline = 'alphabetic'
  if (cover && cover.width && cover.height) {
    const fit = Math.min((width - 24) / cover.width, (height - 62) / cover.height)
    const w = cover.width * fit
    const h = cover.height * fit
    context.drawImage(cover, (width - w) / 2, 10 + (height - 62 - h) / 2, w, h)
  } else {
    context.fillStyle = `hsl(${hue} 90% 70%)`
    wrap(context, lines.title, width - 40, 34, 4).forEach((line, i, all) =>
      context.fillText(line, width / 2, height / 2 - 10 + (i - (all.length - 1) / 2) * 38),
    )
  }
  context.font = '700 24px ui-monospace, monospace'
  context.fillStyle = '#ffd84a'
  context.fillText(lines.prompt, width / 2, height - 18)
}

export function wrap(
  context: CanvasRenderingContext2D,
  text: string,
  width: number,
  size: number,
  most: number,
) {
  context.font = `700 ${size}px system-ui, sans-serif`
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const longer = line ? line + ' ' + word : word
    if (line && context.measureText(longer).width > width) {
      lines.push(line)
      line = word
    } else line = longer
  }
  if (line) lines.push(line)
  return lines.length > most ? [...lines.slice(0, most - 1), lines[most - 1] + '…'] : lines
}

export function canvasTexture(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return { canvas, context: canvas.getContext('2d'), texture }
}

/** All cabinet bodies in three draws, plus one screen and one marquee each. */
export function buildCabinets(root: THREE.Group, spots: Spot[]) {
  const materials = {
    body: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 }),
    side: new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.05 }),
    lamp: new THREE.MeshBasicMaterial({ vertexColors: true }),
    off: new THREE.MeshBasicMaterial({ color: new THREE.Color('#05060a') }),
  }
  const sides = merge([
    slab(SIDE, 0.03, -CABINET.width / 2 + 0.02),
    slab(SIDE, 0.03, CABINET.width / 2 - 0.02),
  ])
  const instanced = [
    new THREE.InstancedMesh(bodyGeometry(), materials.body, spots.length),
    new THREE.InstancedMesh(sides, materials.side, spots.length),
    new THREE.InstancedMesh(lampGeometry(), materials.lamp, spots.length),
  ]
  const [, sideMesh] = instanced
  const screenGeometry = new THREE.PlaneGeometry(1, 1)
  const marqueeGeometry = new THREE.PlaneGeometry(0.66, 0.19)
  marqueeGeometry.rotateX(-0.09)
  const cabinets = spots.map((spot, index) => {
    const place = new THREE.Group()
    place.position.set(spot.x, 0, spot.z)
    place.rotation.y = spot.yaw
    root.add(place)
    place.updateMatrix()
    instanced.forEach((mesh) => mesh.setMatrixAt(index, place.matrix))
    sideMesh.setColorAt(index, new THREE.Color('#2b2d38'))
    const back = new THREE.Mesh(screenGeometry, materials.off)
    back.scale.set(SCREEN.width + 0.05, SCREEN.height + 0.05, 1)
    back.position.set(0, SCREEN.y, SCREEN.z - 0.004)
    back.rotation.x = SCREEN.tilt
    const screen = new THREE.Mesh(screenGeometry, materials.off as THREE.Material)
    screen.scale.set(SCREEN.width, SCREEN.height, 1)
    screen.position.set(0, SCREEN.y, SCREEN.z)
    screen.rotation.x = SCREEN.tilt
    const marquee = new THREE.Mesh(marqueeGeometry, materials.off as THREE.Material)
    marquee.position.set(0, 1.86, 0.297)
    // Something easy to point at: the whole cabinet.
    const target = new THREE.Mesh(
      new THREE.BoxGeometry(CABINET.width, 2, CABINET.depth),
      materials.off,
    )
    target.position.y = 1
    target.visible = false
    target.userData.cabinet = index
    place.add(back, screen, marquee, target)
    return { spot, place, screen, marquee, target }
  })
  instanced.forEach((mesh) => {
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
    root.add(mesh)
  })
  return {
    cabinets,
    materials,
    paint(index: number, hue: number | null) {
      const color = new THREE.Color()
      if (hue === null) color.set('#2b2d38')
      else color.setHSL(hue / 360, 0.62, 0.34)
      sideMesh.setColorAt(index, color)
      if (sideMesh.instanceColor) sideMesh.instanceColor.needsUpdate = true
    },
  }
}
