import type * as THREE from 'three'
import type { CabinetRoom, Face } from './cabinetRoom'
import { decorate, type Feast } from './festive'
import { disposeTree } from './hall'
import { buildLobbyExtras } from './lobbyExtras'
import type { RoomLook } from './looks'
import type { ArcadeSettings } from './settings'
import { createSlidingDoors } from './slidingDoors'
import { createSurprises } from './surprises'
import { createVisitors } from './visitors'

export interface Around {
  seconds: number
  now: number
  /** The head, from the middle of the room. */
  head: { x: number; z: number }
  /** Somebody is in this very room. */
  here: boolean
  calm: boolean
  /** Machines that members play at. */
  taken: (face: Face) => boolean
  /** Friends are here, so nobody else is. */
  party: boolean
}

/** Everything in a room besides its machines: doors, stairs, lights for a holiday, guests, a cat. */
export function createRoomExtras(
  room: CabinetRoom,
  options: {
    look: RoomLook
    depth: number
    hall: boolean
    rooms: number
    settings: ArcadeSettings
    view: THREE.Material
    up: string
    down: string
    feast: Feast | null
    date: Date
    most: number
    onArrive: () => void
    onDoor: () => void
  },
) {
  const { settings, depth } = options
  const lobby = room.index < 0
  const doors = lobby || !settings.doors ? null : createSlidingDoors(room.group, depth / 2)
  const ways = lobby ? buildLobbyExtras(room.group, options.look, options) : null
  const lights = options.feast ? decorate(room.group, options.feast, depth, lobby) : null
  const surprises = settings.surprises
    ? createSurprises(room.group, {
        index: room.index,
        rooms: options.rooms,
        depth,
        spots: options.hall ? room.spots.filter((_spot, i) => i < 14) : [],
        date: options.date,
      })
    : null
  const visitors = options.hall
    ? createVisitors(room.group, { depth, faces: () => room.faces, onArrive: options.onArrive })
    : null
  const wanted = Math.min(options.most, { none: 0, some: 3, many: 7 }[settings.visitors])
  return {
    visitors,
    ways,
    get targets(): THREE.Object3D[] {
      return [...(ways?.targets || []), ...(surprises?.targets || [])]
    },
    touch: (what: string) => surprises?.touch(what) || '',
    tick({ seconds, now, head, calm, taken, party }: Around) {
      if (doors) {
        const away = (x: number, z: number) => Math.hypot(x, z - depth / 2)
        if (doors.tick(seconds, away(head.x, head.z), calm)) options.onDoor()
      }
      lights?.tick(now, calm)
      surprises?.tick(now, calm)
      if (!visitors) return
      visitors.want(party ? 0 : Math.min(wanted, room.faces.filter(Boolean).length))
      visitors.tick(seconds, now, head, taken, calm)
    },
    dispose() {
      visitors?.clear()
      if (ways) disposeTree(ways.group)
      if (lights) disposeTree(lights.group)
      if (surprises) disposeTree(surprises.group)
      doors?.leaves.forEach(disposeTree)
    },
  }
}
export type RoomExtras = ReturnType<typeof createRoomExtras>
