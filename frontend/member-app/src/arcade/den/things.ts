import type { ArcadeThing, ThingKind } from '../../api/arcade'

export interface ThingInfo {
  label: string
  /** Width, height and depth in metres. */
  size: [number, number, number]
  /** Kilograms; 0 stands still and is only moved on purpose. */
  mass: number
  wall?: boolean
}

export const THINGS: Record<ThingKind, ThingInfo> = {
  tube_tv: { label: 'Tube TV', size: [0.74, 0.62, 0.5], mass: 24 },
  flat_tv: { label: 'Flat TV', size: [1.24, 0.76, 0.24], mass: 12 },
  cinema: { label: 'Cinema screen', size: [4, 2.25, 0.06], mass: 0, wall: true },
  console: { label: 'Console', size: [0.36, 0.09, 0.27], mass: 1.6 },
  handheld: { label: 'Handheld', size: [0.17, 0.026, 0.1], mass: 0.3 },
  media: { label: 'Game', size: [0.12, 0.022, 0.1], mass: 0.12 },
  shelf: { label: 'Shelf of games', size: [1.14, 1.5, 0.28], mass: 0 },
  table: { label: 'Table', size: [1.3, 0.46, 0.7], mass: 0 },
  stand: { label: 'TV stand', size: [1.5, 0.5, 0.5], mass: 0 },
  couch: { label: 'Couch', size: [2, 0.8, 0.9], mass: 0 },
  bed: { label: 'Bed', size: [1.5, 0.55, 2.1], mass: 0 },
  lamp: { label: 'Lamp', size: [0.36, 1.5, 0.36], mass: 0 },
  plant: { label: 'Plant', size: [0.4, 1.1, 0.4], mass: 0 },
  poster: { label: 'Poster', size: [0.7, 1, 0.02], mass: 0, wall: true },
  book: { label: 'Manual', size: [0.16, 0.014, 0.22], mass: 0.25 },
  bin: { label: 'Bin', size: [0.36, 0.46, 0.36], mass: 0 },
  ball: { label: 'Ball', size: [0.22, 0.22, 0.22], mass: 0.4 },
  crate: { label: 'Crate', size: [0.4, 0.3, 0.32], mass: 2 },
  vcr: { label: 'Tape player', size: [0.4, 0.1, 0.28], mass: 2.4 },
  tape: { label: 'Tape', size: [0.188, 0.026, 0.104], mass: 0.2 },
  boombox: { label: 'Boom box', size: [0.52, 0.27, 0.15], mass: 2.6 },
  cassette: { label: 'Cassette', size: [0.102, 0.013, 0.065], mass: 0.08 },
  jukebox: { label: 'Jukebox', size: [0.92, 1.56, 0.6], mass: 0 },
  counter: { label: 'Bar counter', size: [2.2, 1.08, 0.6], mass: 0 },
  stool: { label: 'Bar stool', size: [0.38, 0.78, 0.38], mass: 0 },
  rope: { label: 'Velvet rope', size: [1.5, 0.98, 0.3], mass: 0 },
  neon: { label: 'Neon sign', size: [1.4, 0.42, 0.05], mass: 0, wall: true },
  window: { label: 'Window', size: [1.7, 1.3, 0.05], mass: 0, wall: true },
  guitar: { label: 'Guitar', size: [0.36, 1.04, 0.12], mass: 2.2 },
  drums: { label: 'Drum machine', size: [0.46, 0.09, 0.32], mass: 1.8 },
  model: { label: 'Own 3D model', size: [0.6, 0.6, 0.6], mass: 0 },
}
export const TVS: ThingKind[] = ['tube_tv', 'flat_tv', 'cinema']
export const isTv = ({ kind }: { kind: ThingKind }) => TVS.includes(kind)
export const plays = ({ kind }: { kind: ThingKind }) => kind === 'console' || kind === 'handheld'
/** What goes into a player of tapes or cassettes. */
export const LOADS: Partial<Record<ThingKind, ThingKind>> = { vcr: 'tape', boombox: 'cassette' }
/** Its picture is on the TV it is plugged into. */
export const hasPlug = ({ kind }: { kind: ThingKind }) => kind === 'console' || kind === 'vcr'
/** Can be switched on, and is off when somebody comes back. */
export const runs = (thing: { kind: ThingKind }) =>
  plays(thing) || isTv(thing) || thing.kind in LOADS || thing.kind === 'jukebox'
export const isInstrument = ({ kind }: { kind: ThingKind }) => kind === 'guitar' || kind === 'drums'

/** What own models measure, once they have arrived. */
export const MODEL_SIZES = new Map<number, [number, number, number]>()
export function sizeOf(
  thing: Pick<ArcadeThing, 'kind' | 'size' | 'file'>,
): [number, number, number] {
  const size =
    (thing.kind === 'model' && MODEL_SIZES.get(thing.file || 0)) || THINGS[thing.kind].size
  const scale = thing.size || 1
  return [size[0] * scale, size[1] * scale, size[2] * scale]
}

/** How a console opens: a cartridge from above, one behind a flap in front, or a disc. */
export type Loader = 'top' | 'front' | 'disc'
export function loaderOf(platform = ''): Loader {
  if (platform === 'PSX') return 'disc'
  return ['NES', 'SEGA_MS', 'ATARI_7800'].includes(platform) ? 'front' : 'top'
}
/** Games that fit: some handhelds also take the cartridges of the one before. */
export function fits(console_: string | undefined, game: string | undefined) {
  if (!console_ || !game) return false
  const [a, b] = [console_.toUpperCase(), game.toUpperCase()]
  if (a === b) return true
  const also: Record<string, string[]> = { GBC: ['GB'], GBA: ['GB', 'GBC'], NGPC: ['NGP'] }
  return also[a]?.includes(b) || false
}

export function newId(things: { id: string }[]) {
  const used = new Set(things.map(({ id }) => id))
  for (;;) {
    const id = `t${Math.random().toString(36).slice(2, 9)}`
    if (!used.has(id)) return id
  }
}

export const yawTurn = (yaw: number): ArcadeThing['turn'] => [
  0,
  Math.sin(yaw / 2),
  0,
  Math.cos(yaw / 2),
]
/** Which way a thing looks, seen from above. */
export const yawOf = ([x, y, z, w]: ArcadeThing['turn']) =>
  Math.atan2(2 * (w * y + x * z), 1 - 2 * (y * y + x * x))

/** The rectangle a standing thing covers on the floor plan. */
export function footprint(thing: Pick<ArcadeThing, 'kind' | 'size' | 'file' | 'at' | 'turn'>) {
  const [w, , d] = sizeOf(thing)
  const yaw = yawOf(thing.turn)
  const [c, s] = [Math.abs(Math.cos(yaw)), Math.abs(Math.sin(yaw))]
  const halfX = (w * c + d * s) / 2
  const halfZ = (w * s + d * c) / 2
  const [x, , z] = thing.at
  return { minX: x - halfX, maxX: x + halfX, minZ: z - halfZ, maxZ: z + halfZ }
}

/** How high something put down at (x, z) comes to lie: on the highest thing under its middle. */
export function restHeight(things: ArcadeThing[], moved: string, x: number, z: number) {
  let height = 0
  for (const thing of things) {
    if (thing.id === moved || THINGS[thing.kind].wall || thing.kind === 'bin') continue
    const box = footprint(thing)
    if (x < box.minX || x > box.maxX || z < box.minZ || z > box.maxZ) continue
    // A couch and a bed are sat on, not on their back.
    const seat = { couch: 0.42, bed: 0.45 }[thing.kind as 'bed'] ?? sizeOf(thing)[1]
    height = Math.max(height, thing.at[1] + seat)
  }
  return height
}

/** Rounded, so that lying still is not a change. */
export const tidy = (value: number) => Math.round(value * 1000) / 1000

export const SHELF = { columns: 12, rows: 4 }
/** How many games one shelf shows at a time. */
export const SHELF_GAMES = SHELF.columns * SHELF.rows
