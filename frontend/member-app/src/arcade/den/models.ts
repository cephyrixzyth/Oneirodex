import * as THREE from 'three'
import type { ArcadeGame, ArcadeThing, ThingKind } from '../../api/arcade'
import { canvasTexture, dice, drawCovering, fitFont, wrap, type Drawing } from '../cabinetArt'
import { gameHue, hslHex } from '../cabinetLook'
import { merge, painted } from '../cabinetShapes'
import { loaderOf, SHELF, SHELF_GAMES, THINGS, type Loader } from './things'

type Vector = [number, number, number]

/** Collects boxes and other simple bodies into one coloured shape. */
function kit() {
  const parts: THREE.BufferGeometry[] = []
  const put = (
    geometry: THREE.BufferGeometry,
    color: string,
    at: Vector,
    tilt: Vector = [0, 0, 0],
  ) => {
    geometry.rotateX(tilt[0])
    geometry.rotateY(tilt[1])
    geometry.rotateZ(tilt[2])
    geometry.translate(...at)
    parts.push(painted(geometry, color))
  }
  return {
    box: (size: Vector, color: string, at: Vector, tilt?: Vector) =>
      put(new THREE.BoxGeometry(...size), color, at, tilt),
    rod: (top: number, bottom: number, height: number, color: string, at: Vector, tilt?: Vector) =>
      put(new THREE.CylinderGeometry(top, bottom, height, 18), color, at, tilt),
    ball: (radius: number, color: string, at: Vector) =>
      put(new THREE.IcosahedronGeometry(radius, 2), color, at),
    done: () => merge(parts),
  }
}

const shade = (color: string, by: number) =>
  `#${new THREE.Color(color).offsetHSL(0, 0, by).getHexString()}`

/** The case of a console: our own design for each way of loading, in colours that follow the system. */
function consoleColors(platform: string, own?: string) {
  const next = dice(gameHue(platform) + 11)
  const shells = ['#d8d4cc', '#2b2c33', '#bdb9b4', '#3a3d4a', '#ece6da', '#1f2026']
  const shell = own || shells[Math.floor(next() * shells.length)]
  return { shell, trim: hslHex(gameHue(platform), 0.55, 0.45) }
}

/** The screen of a thing, in its own space. */
export interface ScreenPlace {
  width: number
  height: number
  at: Vector
  tilt: number
  curved?: boolean
}
export const SCREENS: Partial<Record<ThingKind, ScreenPlace>> = {
  tube_tv: { width: 0.5, height: 0.375, at: [-0.07, 0.34, 0.252], tilt: 0, curved: true },
  flat_tv: { width: 1.18, height: 0.664, at: [0, 0.41, 0.02], tilt: 0 },
  cinema: { width: 4, height: 2.25, at: [0, 1.125, 0.035], tilt: 0 },
  handheld: { width: 0.075, height: 0.0563, at: [0, 0.0265, -0.004], tilt: -Math.PI / 2 },
}
/** Where a cartridge or disc goes in, in the space of the console. */
export const SLOTS: Record<Loader | 'handheld', { at: Vector; tilt: Vector; shown: boolean }> = {
  top: { at: [0, 0.075, -0.03], tilt: [Math.PI / 2, 0, 0], shown: true },
  front: { at: [-0.05, 0.035, 0.05], tilt: [0, 0, 0], shown: false },
  disc: { at: [0, 0.075, -0.01], tilt: [0, 0, 0], shown: false },
  handheld: { at: [0, 0.006, -0.055], tilt: [0, 0, 0], shown: false },
}
export const slotOf = (thing: ArcadeThing) =>
  SLOTS[thing.kind === 'handheld' ? 'handheld' : loaderOf(thing.platform)]

function consoleBody(thing: ArcadeThing) {
  const { shell, trim } = consoleColors(thing.platform || '', thing.color)
  const dark = shade(shell, -0.16)
  const { box, rod, done } = kit()
  const loader = loaderOf(thing.platform)
  box([0.36, 0.055, 0.27], shell, [0, 0.0325, 0])
  box([0.362, 0.008, 0.272], trim, [0, 0.02, 0])
  for (const x of [-0.14, 0.14])
    for (const z of [-0.1, 0.1]) rod(0.012, 0.012, 0.006, '#17181c', [x, 0.003, z])
  if (loader === 'top') {
    box([0.32, 0.025, 0.14], dark, [0, 0.07, -0.05])
    box([0.14, 0.004, 0.034], '#08090c', [0, 0.083, -0.03])
    for (let i = 0; i < 6; i++) box([0.03, 0.004, 0.004], dark, [0.13, 0.061, 0.04 + i * 0.012])
  } else if (loader === 'front') {
    box([0.36, 0.025, 0.2], shell, [0, 0.0725, -0.035])
    box([0.2, 0.05, 0.004], '#08090c', [-0.05, 0.045, 0.134])
  } else {
    box([0.36, 0.012, 0.27], dark, [0, 0.066, 0])
    rod(0.075, 0.075, 0.004, '#0b0c10', [0, 0.073, -0.01])
  }
  // Power and eject; the lamp beside them is drawn on its own.
  box([0.035, 0.012, 0.018], '#c33a44', [
    -0.13,
    loader === 'top' ? 0.064 : 0.03,
    loader === 'top' ? 0.09 : 0.137,
  ])
  box([0.035, 0.012, 0.018], '#7d8190', [
    0.13,
    loader === 'top' ? 0.064 : 0.03,
    loader === 'top' ? 0.115 : 0.137,
  ])
  // Two sockets for the controllers.
  for (const x of [-0.035, 0.035]) box([0.045, 0.018, 0.006], '#121318', [x, 0.03, 0.135])
  return done()
}
/** The part that swings open: a flap in front or the cover over a disc. */
export function lidGeometry(thing: ArcadeThing) {
  const loader = loaderOf(thing.platform)
  if (thing.kind !== 'console' || loader === 'top') return null
  const { shell, trim } = consoleColors(thing.platform || '', thing.color)
  const { box, rod, done } = kit()
  if (loader === 'front') {
    box([0.2, 0.052, 0.006], shade(shell, -0.08), [0, -0.026, 0.003])
    box([0.2, 0.004, 0.008], trim, [0, -0.048, 0.004])
    return { geometry: done(), hinge: [-0.05, 0.072, 0.135] as Vector, opened: -1.9 }
  }
  rod(0.088, 0.088, 0.008, shade(shell, 0.04), [0, 0.004, 0.088])
  rod(0.03, 0.03, 0.002, trim, [0, 0.009, 0.088])
  return { geometry: done(), hinge: [0, 0.074, -0.098] as Vector, opened: -1.15 }
}

function handheldBody(thing: ArcadeThing) {
  const { shell, trim } = consoleColors(thing.platform || '', thing.color)
  const { box, rod, done } = kit()
  box([0.17, 0.022, 0.1], shell, [0, 0.012, 0])
  box([0.095, 0.002, 0.075], '#101117', [0, 0.0245, -0.004])
  const cross = '#1b1c22'
  box([0.03, 0.006, 0.01], cross, [-0.064, 0.025, -0.008])
  box([0.01, 0.006, 0.03], cross, [-0.064, 0.025, -0.008])
  rod(0.0065, 0.0065, 0.006, trim, [0.071, 0.025, -0.016])
  rod(0.0065, 0.0065, 0.006, trim, [0.057, 0.025, 0.002])
  for (const x of [-0.069, 0.069])
    box([0.03, 0.008, 0.012], shade(shell, -0.15), [x, 0.019, -0.048])
  return done()
}

const WOOD = '#6e4a30'
function furniture(kind: ThingKind, own?: string) {
  const { box, rod, ball, done } = kit()
  const main =
    own ||
    { couch: '#4b5a8a', bed: '#8a4b5e', crate: '#b98a4e', ball: '#e8693f' }[kind as 'couch'] ||
    WOOD
  const dark = shade(main, -0.07)
  switch (kind) {
    case 'tube_tv': {
      const shell = own || '#4d3a2c'
      box([0.74, 0.62, 0.3], shell, [0, 0.31, 0.1])
      box([0.56, 0.44, 0.22], shade(shell, -0.05), [0, 0.32, -0.14])
      box([0.56, 0.43, 0.006], '#0b0c10', [-0.07, 0.34, 0.25])
      box([0.11, 0.43, 0.006], shade(shell, -0.1), [0.285, 0.34, 0.251])
      rod(0.026, 0.026, 0.02, '#c9c4b8', [0.285, 0.5, 0.26], [Math.PI / 2, 0, 0])
      rod(0.026, 0.026, 0.02, '#c9c4b8', [0.285, 0.42, 0.26], [Math.PI / 2, 0, 0])
      for (let i = 0; i < 7; i++)
        box([0.08, 0.006, 0.006], '#0b0c10', [0.285, 0.19 + i * 0.02, 0.255])
      for (const side of [-1, 1])
        rod(0.003, 0.004, 0.42, '#b8bcc8', [side * 0.13, 0.8, -0.02], [0, 0, side * -0.55])
      rod(0.03, 0.05, 0.03, '#26262c', [0, 0.63, -0.02])
      break
    }
    case 'flat_tv':
      box([1.24, 0.72, 0.035], own || '#15161b', [0, 0.41, 0])
      box([0.08, 0.08, 0.03], '#1d1e25', [0, 0.05, -0.01])
      box([0.5, 0.014, 0.24], '#1d1e25', [0, 0.007, 0])
      break
    case 'cinema':
      box([4.16, 2.41, 0.05], own || '#101116', [0, 1.125, 0])
      break
    case 'shelf':
      for (const side of [-1, 1]) box([0.03, 1.5, 0.28], main, [side * 0.555, 0.75, 0])
      for (let i = 0; i < 5; i++) box([1.08, 0.025, 0.27], main, [0, 0.0125 + i * 0.36, 0.0])
      box([1.1, 1.5, 0.012], dark, [0, 0.75, -0.134])
      break
    case 'table':
      box([1.3, 0.04, 0.7], main, [0, 0.44, 0])
      for (const x of [-0.59, 0.59])
        for (const z of [-0.29, 0.29]) box([0.06, 0.42, 0.06], dark, [x, 0.21, z])
      break
    case 'stand':
      box([1.5, 0.04, 0.5], main, [0, 0.48, 0])
      box([1.5, 0.04, 0.5], main, [0, 0.06, 0])
      for (const x of [-0.73, 0, 0.73]) box([0.04, 0.42, 0.48], dark, [x, 0.27, 0])
      box([1.5, 0.42, 0.02], dark, [0, 0.27, -0.24])
      break
    case 'couch':
      box([1.9, 0.26, 0.8], dark, [0, 0.17, 0.04])
      for (const x of [-0.44, 0.44]) box([0.86, 0.13, 0.7], main, [x, 0.36, 0.09])
      box([2, 0.62, 0.2], main, [0, 0.49, -0.35])
      for (const x of [-0.93, 0.93]) box([0.14, 0.5, 0.86], main, [x, 0.31, 0.02])
      break
    case 'bed':
      box([1.5, 0.24, 2.1], WOOD, [0, 0.16, 0])
      box([1.44, 0.18, 2.0], '#e6e2ea', [0, 0.36, 0])
      box([1.48, 0.06, 1.3], main, [0, 0.44, 0.36])
      for (const x of [-0.36, 0.36]) box([0.56, 0.1, 0.36], '#f4f2f8', [x, 0.48, -0.76])
      box([1.5, 0.5, 0.05], WOOD, [0, 0.45, -1.03])
      break
    case 'lamp':
      rod(0.14, 0.15, 0.03, '#26262c', [0, 0.015, 0])
      rod(0.012, 0.012, 1.25, '#9a8a6a', [0, 0.64, 0])
      break
    case 'plant': {
      rod(0.15, 0.11, 0.28, own || '#b05a3c', [0, 0.14, 0])
      rod(0.135, 0.135, 0.01, '#2a1c14', [0, 0.28, 0])
      const next = dice(5)
      for (let i = 0; i < 16; i++) {
        const turn = (i / 16) * Math.PI * 5
        const lean = 0.25 + next() * 0.65
        const length = 0.45 + next() * 0.35
        box(
          [0.055, length, 0.006],
          hslHex(110 + next() * 40, 0.45, 0.2 + next() * 0.16),
          [
            (Math.sin(turn) * Math.sin(lean) * length) / 2,
            0.28 + (Math.cos(lean) * length) / 2,
            (Math.cos(turn) * Math.sin(lean) * length) / 2,
          ],
          [lean, turn, 0],
        )
      }
      break
    }
    case 'bin': {
      const shell = own || '#5b6275'
      box([0.36, 0.02, 0.36], shell, [0, 0.01, 0])
      for (const side of [-1, 1]) {
        box([0.02, 0.46, 0.36], shell, [side * 0.17, 0.23, 0])
        box([0.36, 0.46, 0.02], shell, [0, 0.23, side * 0.17])
      }
      break
    }
    case 'ball':
      ball(0.11, main, [0, 0.11, 0])
      box([0.222, 0.012, 0.012], '#fff', [0, 0.11, 0])
      box([0.012, 0.012, 0.222], '#fff', [0, 0.11, 0])
      break
    case 'crate':
      box([0.38, 0.28, 0.3], shade(main, -0.12), [0, 0.15, 0])
      for (const x of [-0.185, 0.185])
        for (const z of [-0.145, 0.145]) box([0.03, 0.3, 0.03], main, [x, 0.15, z])
      for (const y of [0.05, 0.15, 0.25]) box([0.4, 0.06, 0.32], main, [0, y, 0])
      break
    default:
      box(THINGS[kind].size, main, [0, THINGS[kind].size[1] / 2, 0])
  }
  return done()
}

/** The coloured body of a thing, its underside at 0. */
export function thingGeometry(thing: ArcadeThing): THREE.BufferGeometry {
  const { kind } = thing
  let geometry: THREE.BufferGeometry
  if (kind === 'console') geometry = consoleBody(thing)
  else if (kind === 'handheld') geometry = handheldBody(thing)
  else if (kind === 'media') {
    const { box, rod, done } = kit()
    if (loaderOf(thing.platform || thing.game?.platform) === 'disc') {
      box([0.12, 0.012, 0.1], '#20222b', [0, 0.011, 0])
      rod(0.048, 0.048, 0.002, '#cfd6e6', [0.004, 0.018, 0])
    } else {
      const color = thing.color || hslHex(gameHue(thing.game?.platform || ''), 0.12, 0.36)
      box([0.12, 0.018, 0.082], color, [0, 0.011, -0.009])
      box([0.096, 0.016, 0.02], shade(color, -0.1), [0, 0.011, 0.04])
      for (const x of [-0.052, 0.052])
        box([0.006, 0.02, 0.06], shade(color, 0.05), [x, 0.011, -0.01])
    }
    geometry = done()
  } else if (kind === 'book') {
    const { box, done } = kit()
    box([0.156, 0.01, 0.216], '#efeade', [0, 0.007, 0])
    box([0.16, 0.002, 0.22], '#30364d', [0, 0.001, 0])
    geometry = done()
  } else if (kind === 'poster') {
    const { box, done } = kit()
    box([0.72, 1.02, 0.014], thing.color || '#17181f', [0, 0.5, 0])
    geometry = done()
  } else geometry = furniture(kind, thing.color)
  const scale = thing.size || 1
  if (scale !== 1) geometry.scale(scale, scale, scale)
  return geometry
}

/** A flat label on a thing: a cartridge's sticker, a book's cover, a poster. */
export function labelPlace(
  thing: ArcadeThing,
): { width: number; height: number; at: Vector; tilt: number } | null {
  if (thing.kind === 'media') {
    return loaderOf(thing.platform || thing.game?.platform) === 'disc'
      ? { width: 0.092, height: 0.092, at: [0.004, 0.0195, 0], tilt: -Math.PI / 2 }
      : { width: 0.094, height: 0.066, at: [0, 0.0206, -0.012], tilt: -Math.PI / 2 }
  }
  if (thing.kind === 'book')
    return { width: 0.158, height: 0.218, at: [0, 0.0126, 0], tilt: -Math.PI / 2 }
  if (thing.kind === 'poster') return { width: 0.68, height: 0.98, at: [0, 0.5, 0.008], tilt: 0 }
  return null
}

/** A label drawn from the name, or somebody's own picture or the cover. */
export function drawLabel(
  { context, texture }: Drawing,
  game: Pick<ArcadeGame, 'name' | 'platform'> | undefined,
  picture?: HTMLImageElement,
) {
  if (!context) return
  const { width, height } = context.canvas
  const hue = gameHue(game?.name || 'poster')
  if (picture) drawCovering(context, picture)
  else {
    const glow = context.createLinearGradient(0, 0, width, height)
    glow.addColorStop(0, hslHex(hue, 0.7, 0.42))
    glow.addColorStop(1, hslHex((hue + 60) % 360, 0.7, 0.24))
    context.fillStyle = glow
    context.fillRect(0, 0, width, height)
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    const size = Math.round(width / 8)
    const lines = wrap(context, game?.name || 'Your own poster', width - 16, size, 4)
    context.fillStyle = '#fff'
    lines.forEach((line, i) =>
      context.fillText(
        line,
        width / 2,
        height / 2 + (i - (lines.length - 1) / 2) * size * 1.15,
        width - 12,
      ),
    )
  }
  texture.needsUpdate = true
}

const CELL = { width: 1.08 / SHELF.columns, height: 0.36 }
export const slotOnShelf = (index: number): Vector => [
  -0.54 + CELL.width * ((index % SHELF.columns) + 0.5),
  0.026 + CELL.height * (SHELF.rows - 1 - Math.floor(index / SHELF.columns)),
  0.02,
]
/** The game somebody points at on a shelf, from a point in its own space. */
export function shelfIndex(x: number, y: number) {
  const column = Math.floor((x + 0.54) / CELL.width)
  const row = SHELF.rows - 1 - Math.floor((y - 0.02) / CELL.height)
  if (column < 0 || column >= SHELF.columns || row < 0 || row >= SHELF.rows) return -1
  return row * SHELF.columns + column
}

/** All boxes on a shelf as one shape; what is taken out leaves a gap. */
export function boxesGeometry(shown: boolean[]) {
  const parts: THREE.BufferGeometry[] = []
  const { columns, rows } = SHELF
  shown.forEach((there, index) => {
    if (!there) return
    const box = new THREE.BoxGeometry(0.066, 0.26, 0.19)
    const uv = box.getAttribute('uv')
    const column = index % columns
    const row = Math.floor(index / columns)
    // The front has the spine's picture, the other sides the colour of its edge.
    for (let i = 0; i < uv.count; i++) {
      const front = i >= 16 && i < 20
      const u = front ? uv.getX(i) : 0.03
      const v = front ? uv.getY(i) : 0.02
      uv.setXY(i, (column + u) / columns, 1 - (row + 1 - v) / rows)
    }
    const [x, y, z] = slotOnShelf(index)
    box.translate(x, y + 0.13, z)
    parts.push(box)
  })
  return parts.length ? merge(parts) : null
}
export function drawSpines(games: ArcadeGame[]) {
  const drawing = canvasTexture(1024, 1024)
  const { context } = drawing
  if (!context) return drawing
  const w = 1024 / SHELF.columns
  const h = 1024 / SHELF.rows
  games.slice(0, SHELF_GAMES).forEach((game, index) => {
    const x = (index % SHELF.columns) * w
    const y = Math.floor(index / SHELF.columns) * h
    const hue = gameHue(game.name)
    context.fillStyle = hslHex(hue, 0.55, 0.3)
    context.fillRect(x, y, w, h)
    context.fillStyle = hslHex((hue + 50) % 360, 0.7, 0.55)
    context.fillRect(x, y, w, 14)
    context.save()
    context.translate(x + w / 2, y + 22)
    context.rotate(Math.PI / 2)
    context.textAlign = 'left'
    context.textBaseline = 'middle'
    context.fillStyle = '#fff'
    fitFont(context, game.name, h - 34, 34, 16)
    context.fillText(game.name, 0, 0, h - 34)
    context.restore()
  })
  return drawing
}
