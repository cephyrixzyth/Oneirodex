import * as THREE from 'three'
import { beveledBox, roomBuilder } from './roomGeometry'

export interface RoomPiece {
  kind: 'figure' | 'poster' | 'plant' | 'lamp' | 'table' | 'beanbag' | 'crate' | 'rug'
  /** Metres from the middle of the room; the catalog wall is at the far end (z below 0). */
  x: number
  z: number
  /** Degrees. At 0 it faces the middle of the room from the catalog wall. */
  turn: number
  game?: { uuid: string; name: string; cover_url: string | null } | null
}

const COATS = [
  '#b8574a',
  '#4a7fb8',
  '#6b9a5b',
  '#c29a45',
  '#8a63ad',
  '#4fa3a0',
  '#b86a93',
  '#8b8f99',
]

/** The same game always gets the same figure. */
export function coatOf(uuid: string): number {
  let sum = 0
  for (const char of uuid) sum = (sum * 31 + char.charCodeAt(0)) >>> 0
  return sum % COATS.length
}

type Builder = ReturnType<typeof roomBuilder>

/** A round base with a small painted figure: a hero, a pilot or a wizard, by its game. */
function figure({ mesh, material }: Builder, uuid: string) {
  const coat = coatOf(uuid)
  const paint = material(COATS[coat], 0.05, 0.4)
  const trim = material(COATS[(coat + 3) % COATS.length], 0.1, 0.4)
  const skin = material('#d9ae8c', 0, 0.6)
  const dark = material('#22282b', 0.2, 0.5)
  mesh('figure-stand', new THREE.CylinderGeometry(0.26, 0.3, 0.72, 24), dark, 0, 0.36, 0)
  mesh('figure-base', new THREE.CylinderGeometry(0.2, 0.22, 0.04, 24), trim, 0, 0.74, 0)
  for (const side of [-1, 1]) {
    mesh('figure-leg', new THREE.CapsuleGeometry(0.035, 0.13, 4, 10), dark, side * 0.05, 0.85, 0)
    mesh(
      'figure-arm',
      new THREE.CapsuleGeometry(0.028, 0.14, 4, 10),
      paint,
      side * 0.13,
      1.06,
      0.02,
      0,
      0,
      side * (coat % 2 && side > 0 ? 2.5 : 0.35),
    )
  }
  mesh('figure-body', new THREE.CapsuleGeometry(0.085, 0.13, 6, 14), paint, 0, 1.05, 0)
  mesh('figure-head', new THREE.SphereGeometry(0.085, 20, 14), skin, 0, 1.27, 0)
  if (coat % 3 === 0)
    mesh('figure-hat', new THREE.ConeGeometry(0.11, 0.2, 18), trim, 0, 1.41, 0, 0, 0, 0.12)
  else if (coat % 3 === 1)
    mesh(
      'figure-helmet',
      new THREE.SphereGeometry(0.1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      trim,
      0,
      1.28,
      0,
    )
  else mesh('figure-cape', beveledBox(0.2, 0.3, 0.015, 0.006), trim, 0, 1.02, -0.1, 0.14)
}

function furniture(kind: RoomPiece['kind'], builder: Builder) {
  const { mesh, material, box } = builder
  if (kind === 'plant') {
    mesh('pot', new THREE.CylinderGeometry(0.2, 0.15, 0.34, 20), material('#a5603f'), 0, 0.17, 0)
    const leaf = new THREE.SphereGeometry(0.3, 10, 6)
    leaf.scale(0.22, 1, 0.06)
    leaf.translate(0, 0.3, 0)
    const green = material('#4f8a55', 0, 0.75)
    for (let i = 0; i < 11; i += 1) {
      const lean = 0.25 + (i % 3) * 0.28
      const around = i * 2.4
      const item = mesh('leaf', leaf, green, 0, 0.32, 0)
      item.rotation.order = 'YXZ'
      item.rotation.set(lean, around, 0)
    }
  } else if (kind === 'lamp') {
    mesh(
      'lamp-foot',
      new THREE.CylinderGeometry(0.17, 0.19, 0.04, 24),
      material('#2a2d30', 0.6),
      0,
      0.02,
    )
    mesh(
      'lamp-pole',
      new THREE.CylinderGeometry(0.014, 0.014, 1.5, 10),
      material('#b39a63', 0.7),
      0,
      0.77,
    )
    mesh(
      'lamp-shade',
      new THREE.CylinderGeometry(0.13, 0.23, 0.3, 24),
      material('#ffdba1', 0, 0.8, 0.9),
      0,
      1.6,
    )
  } else if (kind === 'table') {
    mesh(
      'table-top',
      new THREE.CylinderGeometry(0.42, 0.42, 0.04, 32),
      material('#6d4a32'),
      0,
      0.52,
    )
    mesh(
      'table-leg',
      new THREE.CylinderGeometry(0.04, 0.05, 0.5, 12),
      material('#2a2d30', 0.5),
      0,
      0.26,
    )
    mesh(
      'table-foot',
      new THREE.CylinderGeometry(0.24, 0.26, 0.03, 24),
      material('#2a2d30', 0.5),
      0,
      0.015,
    )
    box('table-pad', 0.17, 0.035, 0.1, 0.1, 0.56, 0.05, '#3d4a63')
  } else if (kind === 'beanbag') {
    const bag = new THREE.SphereGeometry(0.46, 24, 16)
    bag.scale(1, 0.62, 1)
    mesh('beanbag', bag, material('#7a4f8f', 0, 0.9), 0, 0.27, 0)
    const back = new THREE.SphereGeometry(0.33, 20, 14)
    back.scale(1.05, 1, 0.7)
    mesh('beanbag-back', back, material('#7a4f8f', 0, 0.9), 0, 0.52, -0.17)
  } else if (kind === 'crate') {
    for (const y of [0.06, 0.2, 0.34])
      for (const side of [-1, 1]) {
        box('crate-side', 0.62, 0.1, 0.025, 0, y, side * 0.2, '#9a7348', 0, 0.006)
        box('crate-end', 0.025, 0.1, 0.4, side * 0.3, y, 0, '#8a6540', 0, 0.006)
      }
    // Game boxes standing in it, spines up.
    for (let i = 0; i < 9; i += 1)
      box(
        'crate-game',
        0.045,
        0.34 + (i % 3) * 0.03,
        0.27,
        -0.24 + i * 0.06,
        0.2,
        0,
        COATS[i % 8],
        0,
        0.005,
      )
  } else if (kind === 'rug') {
    const rug = new THREE.CircleGeometry(0.95, 48)
    const ring = new THREE.RingGeometry(0.7, 0.78, 48)
    mesh('rug', rug, material('#7c3f3f', 0, 0.95), 0, 0.022, 0, -Math.PI / 2)
    mesh('rug-ring', ring, material('#d4b483', 0, 0.95), 0, 0.026, 0, -Math.PI / 2)
  }
}

/** A cover from this server, on a board; other addresses are never asked. */
function cover(
  { mesh, material, box }: Builder,
  url: string | null | undefined,
  loader: THREE.TextureLoader,
  painted: () => void,
  [w, h, y, z]: [number, number, number, number],
) {
  box('cover-board', w + 0.05, h + 0.05, 0.03, 0, y, z, '#5a4632', 0.1, 0.012)
  const picture = mesh('cover', new THREE.PlaneGeometry(w, h), material('#39454a'), 0, y, z + 0.018)
  if (!url || url.endsWith('default_cover.jpg')) return
  const address = new URL(url, location.href)
  if (address.origin !== location.origin) return
  loader.load(address.href, (texture) => {
    // The room may have been arranged again while the picture was on its way.
    if (!picture.parent) return texture.dispose()
    texture.colorSpace = THREE.SRGBColorSpace
    picture.material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6 })
    painted()
  })
}

export function buildRoomPieces(
  pieces: RoomPiece[],
  loader: THREE.TextureLoader,
  painted: () => void,
): THREE.Group {
  const root = new THREE.Group()
  root.name = 'own-pieces'
  const targets: THREE.Object3D[] = []
  for (const piece of pieces) {
    const group = new THREE.Group()
    group.name = `own-${piece.kind}`
    const builder = roomBuilder(group)
    if (piece.kind === 'figure') {
      figure(builder, piece.game?.uuid || '')
      if (piece.game) cover(builder, piece.game.cover_url, loader, painted, [0.2, 0.28, 0.42, 0.29])
    } else if (piece.kind === 'poster') {
      builder.box('poster-leg', 0.04, 1.1, 0.04, 0, 0.55, -0.03, '#5a4632', 0.1, 0.01)
      builder.box('poster-foot', 0.5, 0.03, 0.3, 0, 0.015, -0.02, '#5a4632', 0.1, 0.01)
      cover(builder, piece.game?.cover_url, loader, painted, [0.68, 0.96, 1.3, 0.01])
    } else furniture(piece.kind, builder)
    group.position.set(piece.x, 0, piece.z)
    group.rotation.y = THREE.MathUtils.degToRad(piece.turn)
    if (piece.game) {
      for (const part of group.children) {
        part.userData.action = piece.game.uuid
        targets.push(part)
      }
    }
    root.add(group)
  }
  root.userData.targets = targets
  return root
}
