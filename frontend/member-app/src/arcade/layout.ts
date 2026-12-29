/** The arcade hall: where the walls and cabinets stand. Metres; +x right, +z towards the door. */
export const HALL = { width: 10.4, depth: 17, height: 3.7 }
export const CABINET = { width: 0.76, depth: 0.92, spacing: 1.2 }
export const CABINETS_PER_HALL = 24
/** Every floor starts with a lobby: the lift, the board and a machine to practise on. */
export const LOBBY = { depth: 8 }
export const WALL = 0.2
export const DOOR = { width: 1.9, height: 2.5 }
/** Distance from the middle of a cabinet to where its player stands. */
export const PLAY_DISTANCE = 0.98
export const START = { x: 0, z: 2.7, yaw: 0 }
/** A living room is smaller than a hall of cabinets. */
export const DEN_DEPTH = 8
/** Just inside the door of a room. */
export const entry = (depth: number) => ({ x: 0, z: depth / 2 - 1.2, yaw: 0 })
export const BOARD = { x: 2.9, z: 5, yaw: -0.5 }
export const DEN_BOARD = { x: -3.5, z: 2.9, yaw: 0.6 }
export const LOBBY_BOARD = { x: 2.5, z: -0.4, yaw: -0.55 }
export const LIFT = { x: -5.2, z: -0.6, yaw: Math.PI / 2 }
export const PRACTICE_SPOT = { x: 4.62, z: 2.3, yaw: -Math.PI / 2 }

export interface Spot {
  x: number
  z: number
  /** The way the screen faces: 0 is +z. */
  yaw: number
}
export interface Block {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export function cabinetSpots(): Spot[] {
  const spots: Spot[] = []
  const wall = HALL.width / 2 - CABINET.depth / 2 - 0.12
  for (let row = 0; row < 7; row++) {
    const z = 2.4 - row * CABINET.spacing
    spots.push({ x: -wall, z, yaw: Math.PI / 2 }, { x: wall, z, yaw: -Math.PI / 2 })
  }
  for (let row = 0; row < 5; row++) {
    const z = 1.2 - row * CABINET.spacing
    spots.push(
      { x: -CABINET.depth / 2 - 0.06, z, yaw: -Math.PI / 2 },
      { x: CABINET.depth / 2 + 0.06, z, yaw: Math.PI / 2 },
    )
  }
  return spots
}

/** Where the player stands, and which way they look, to play the cabinet. */
export function playSpot(spot: Spot, distance = PLAY_DISTANCE): Spot {
  return {
    x: spot.x + Math.sin(spot.yaw) * distance,
    z: spot.z + Math.cos(spot.yaw) * distance,
    // A camera with yaw 0 looks at -z, which is at a screen that faces +z.
    yaw: spot.yaw,
  }
}

/** What stands in the way in a room whose middle is at `offset`. Empty spots are free floor. */
export function blocks(
  spots: Spot[],
  options: { offset?: number; board?: Spot; stands?: boolean[]; widths?: number[] } = {},
): Block[] {
  const { offset = 0, board = BOARD, stands, widths } = options
  const list: Block[] = []
  spots.forEach(({ x, z, yaw }, index) => {
    if (stands && !stands[index]) return
    const sideways = Math.abs(Math.sin(yaw)) > 0.5
    const width = widths?.[index] || CABINET.width
    const halfX = (sideways ? CABINET.depth : width) / 2
    const halfZ = (sideways ? width : CABINET.depth) / 2
    list.push({
      minX: x - halfX,
      maxX: x + halfX,
      minZ: offset + z - halfZ,
      maxZ: offset + z + halfZ,
    })
  })
  list.push({
    minX: board.x - 0.75,
    maxX: board.x + 0.75,
    minZ: offset + board.z - 0.35,
    maxZ: offset + board.z + 0.35,
  })
  return list
}

/** Nothing but the floor of somebody's own room. */

/** The rooms of a floor, one behind the other: -1 is the lobby, 0 the first room behind it. */
export function createRow(depths: number[]) {
  const middles: number[] = []
  let back = -LOBBY.depth / 2
  for (const depth of depths) {
    middles.push(back - WALL - depth / 2)
    back -= WALL + depth
  }
  const middle = (index: number) => (index < 0 ? 0 : middles[index])
  const depth = (index: number) => (index < 0 ? LOBBY.depth : depths[index])
  return {
    /** Where the middle of a room is. */
    middle,
    depth,
    /** The room somebody at z is in. */
    at(z: number) {
      let index = -1
      while (index + 1 < depths.length && z < middle(index) - depth(index) / 2 - WALL / 2) index++
      return index
    },
    /** The way through is a door in the middle of each wall. */
    walls(): Block[] {
      const half = HALL.width / 2
      const front = LOBBY.depth / 2
      const far = 50
      const list = [
        { minX: half, maxX: far, minZ: back - far, maxZ: far },
        { minX: -far, maxX: -half, minZ: back - far, maxZ: far },
        { minX: -half, maxX: half, minZ: front, maxZ: far },
        { minX: -half, maxX: half, minZ: back - far, maxZ: back },
      ]
      depths.forEach((_depth, index) => {
        const minZ = middle(index) + depth(index) / 2
        list.push(
          { minX: -half, maxX: -DOOR.width / 2, minZ, maxZ: minZ + WALL },
          { minX: DOOR.width / 2, maxX: half, minZ, maxZ: minZ + WALL },
        )
      })
      return list
    },
  }
}
export type Row = ReturnType<typeof createRow>

const BODY = 0.24

export function isFree(x: number, z: number, solid: Block[], body = BODY) {
  return !solid.some(
    (b) => x > b.minX - body && x < b.maxX + body && z > b.minZ - body && z < b.maxZ + body,
  )
}

/** Moves by (dx, dz) and slides along whatever is in the way. */
export function slide(x: number, z: number, dx: number, dz: number, solid: Block[]) {
  // Small steps, so a slow frame does not jump through a cabinet.
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.1))
  for (let i = 0; i < steps; i++) {
    const nextX = x + dx / steps
    const nextZ = z + dz / steps
    // Someone who is already inside (a headset walked there) may always walk out.
    const stuck = !isFree(x, z, solid)
    if (stuck || isFree(nextX, z, solid)) x = nextX
    if (stuck || isFree(x, nextZ, solid)) z = nextZ
  }
  return { x, z }
}

/** The cabinet somebody at (x, z) is standing at, or -1. */
export function nearestCabinet(x: number, z: number, spots: Spot[], reach = 1.25) {
  let best = -1
  let distance = reach
  spots.forEach((spot, index) => {
    const stand = playSpot(spot)
    const away = Math.hypot(stand.x - x, stand.z - z)
    if (away < distance) {
      distance = away
      best = index
    }
  })
  return best
}

/** Where a thrown arc lands, for teleporting: origin and direction in world space. */
export function teleportArc(
  origin: [number, number, number],
  direction: [number, number, number],
  speed = 6.5,
) {
  const points: [number, number, number][] = []
  let [x, y, z] = origin
  let fall = direction[1] * speed
  const step = 1 / 30
  for (let i = 0; i < 90; i++) {
    points.push([x, y, z])
    if (y <= 0) break
    x += direction[0] * speed * step
    z += direction[2] * speed * step
    y += fall * step
    fall -= 9.8 * step
  }
  const last = points[points.length - 1]
  last[1] = Math.max(0, last[1])
  return { points, landed: last[1] === 0, x: last[0], z: last[2] }
}
