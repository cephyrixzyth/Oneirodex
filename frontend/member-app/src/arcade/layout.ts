/** The arcade hall: where the walls and cabinets stand. Metres; +x right, +z towards the door. */
export const HALL = { width: 10.4, depth: 17, height: 3.7 }
export const CABINET = { width: 0.76, depth: 0.92, spacing: 1.2 }
export const CABINETS_PER_HALL = 24
/** Distance from the middle of a cabinet to where its player stands. */
export const PLAY_DISTANCE = 0.98
export const START = { x: 0, z: 6.6, yaw: 0 }
export const BOARD = { x: 2.9, z: 5, yaw: -0.5 }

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
export function playSpot(spot: Spot): Spot {
  return {
    x: spot.x + Math.sin(spot.yaw) * PLAY_DISTANCE,
    z: spot.z + Math.cos(spot.yaw) * PLAY_DISTANCE,
    // A camera with yaw 0 looks at -z, which is at a screen that faces +z.
    yaw: spot.yaw,
  }
}

export function blocks(spots: Spot[]): Block[] {
  const list = spots.map(({ x, z, yaw }) => {
    const sideways = Math.abs(Math.sin(yaw)) > 0.5
    const halfX = (sideways ? CABINET.depth : CABINET.width) / 2
    const halfZ = (sideways ? CABINET.width : CABINET.depth) / 2
    return { minX: x - halfX, maxX: x + halfX, minZ: z - halfZ, maxZ: z + halfZ }
  })
  list.push({
    minX: BOARD.x - 0.75,
    maxX: BOARD.x + 0.75,
    minZ: BOARD.z - 0.35,
    maxZ: BOARD.z + 0.35,
  })
  return list
}

const BODY = 0.24

export function isFree(x: number, z: number, solid: Block[], body = BODY) {
  if (Math.abs(x) > HALL.width / 2 - body || Math.abs(z) > HALL.depth / 2 - body) return false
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
