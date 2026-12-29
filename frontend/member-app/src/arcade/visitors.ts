import * as THREE from 'three'
import { HATS, TINTS } from '../api/arcadeParty'
import type { Face } from './cabinetRoom'
import { playSpot } from './layout'
import { createFigure, type Figure } from './party/figure'

/** The middle of the aisles, and where one gets from one to the other. */
const AISLE = 2.55
const CROSS = [3.4, -5.7]
const PACE = 0.95
const EYES = 1.5

type Point = [number, number]
/** The way through a hall from one place to another: along the aisles, round the middle row. */
export function wayThrough([x, z]: Point, [toX, toZ]: Point): Point[] {
  const side = x < 0 ? -1 : 1
  const toSide = toX < 0 ? -1 : 1
  const way: Point[] = []
  if (side !== toSide) {
    const cross =
      Math.abs(z - CROSS[0]) + Math.abs(toZ - CROSS[0]) <
      Math.abs(z - CROSS[1]) + Math.abs(toZ - CROSS[1])
        ? CROSS[0]
        : CROSS[1]
    way.push([side * AISLE, z], [side * AISLE, cross], [toSide * AISLE, cross])
  } else if (Math.abs(z - toZ) > 0.3) way.push([side * AISLE, z])
  way.push([toSide * AISLE, toZ], [toX, toZ])
  return way
}

interface Guest {
  figure: Figure
  at: Point
  yaw: number
  way: Point[]
  /** The cabinet they walk to or stand at. */
  spot: number
  playing: boolean
  until: number
  /** On their way out. */
  leaves: boolean
  seed: number
}

/** Other people in the arcade: they walk about, play a while, and make room. */
export function createVisitors(
  root: THREE.Object3D,
  options: { depth: number; faces: () => (Face | null)[]; onArrive: () => void },
) {
  const guests: Guest[] = []
  let count = 0
  let first = true
  let next = 0
  const random = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]
  const door: Point = [0.35, options.depth / 2 - 0.5]

  function choose(now: number, guest: Guest, taken: (face: Face) => boolean) {
    const free = options
      .faces()
      .filter(
        (face): face is Face =>
          Boolean(face?.game) &&
          !taken(face!) &&
          !guests.some((other) => other !== guest && other.spot === face!.index),
      )
    guest.playing = false
    if (!free.length || (!guest.leaves && Math.random() < 0.22)) {
      guest.leaves = true
      guest.spot = -1
      guest.way = wayThrough(guest.at, [door[0], CROSS[0]]).concat([door])
      return
    }
    const face = random(free)
    const place = playSpot(face.spot, face.info.stand)
    guest.spot = face.index
    guest.until = now + 9000 + Math.random() * 30_000
    guest.way = wayThrough(guest.at, [place.x, place.z])
  }
  function arrive(now: number, taken: (face: Face) => boolean) {
    const figure = createFigure({
      name: '',
      color: random(TINTS),
      hat: random(HATS),
      headset: false,
    })
    const guest: Guest = {
      figure,
      at: [...door],
      yaw: 0,
      way: [],
      spot: -1,
      playing: false,
      until: 0,
      leaves: false,
      seed: Math.random() * 100,
    }
    guests.push(guest)
    root.add(figure.group)
    choose(now, guest, taken)
    if (first && guest.spot >= 0) {
      // The place is not empty when somebody comes in.
      guest.at = guest.way[guest.way.length - 1]
      guest.way = []
    } else if (!first) options.onArrive()
  }
  function drop(guest: Guest) {
    guest.figure.dispose()
    guests.splice(guests.indexOf(guest), 1)
  }

  const eyes = new THREE.Euler(0, 0, 0, 'YXZ')
  const turned = new THREE.Quaternion()
  return {
    /** How many there should be; none of them while friends are here. */
    want(many: number) {
      count = many
      if (!many) {
        for (const guest of [...guests]) drop(guest)
        first = true
      }
    },
    /** A guest who stands at this machine and plays. */
    at: (spot: number) => guests.some((guest) => guest.playing && guest.spot === spot),
    /** Somebody waits for that machine: finish soon, or step aside at once. */
    ask(spot: number, now: number, atOnce: boolean) {
      const guest = guests.find((other) => other.spot === spot)
      if (!guest) return
      guest.until = Math.min(guest.until, atOnce ? now : now + 5000 + Math.random() * 6000)
      if (!guest.playing) guest.until = now
    },
    get size() {
      return guests.length
    },
    tick(
      seconds: number,
      now: number,
      head: { x: number; z: number },
      taken: (face: Face) => boolean,
      calm: boolean,
    ) {
      if (guests.length < count && now > next) {
        next = now + (first ? 0 : 5000 + Math.random() * 14_000)
        arrive(now, taken)
        if (guests.length >= count) first = false
      }
      for (const guest of [...guests]) {
        const { figure, at } = guest
        const face = guest.spot >= 0 ? options.faces()[guest.spot] : null
        const [goal] = guest.way
        if (goal) {
          const [dx, dz] = [goal[0] - at[0], goal[1] - at[1]]
          const far = Math.hypot(dx, dz)
          // Nobody walks through somebody: they wait a moment, or go round behind them.
          const [hx, hz] = [head.x - at[0], head.z - at[1]]
          const near = Math.hypot(hx, hz)
          const blocked = near < 0.8 && far > 0.01 && (hx * dx + hz * dz) / far > 0.2
          if (far < 0.05) guest.way.shift()
          else if (!blocked) {
            const step = Math.min(far, PACE * seconds)
            guest.at = [at[0] + (dx / far) * step, at[1] + (dz / far) * step]
            const wish = Math.atan2(-dx, -dz)
            guest.yaw +=
              Math.atan2(Math.sin(wish - guest.yaw), Math.cos(wish - guest.yaw)) *
              Math.min(1, seconds * 6)
          }
          if ((face && taken(face)) || (guest.spot >= 0 && !face)) choose(now, guest, taken)
        } else if (guest.leaves) {
          drop(guest)
          continue
        } else if (!face || taken(face) || now > guest.until) {
          guest.leaves = false
          choose(now, guest, taken)
        } else {
          guest.playing = true
          const wish = face.spot.yaw
          guest.yaw +=
            Math.atan2(Math.sin(wish - guest.yaw), Math.cos(wish - guest.yaw)) *
            Math.min(1, seconds * 6)
        }
        const looks = guest.playing ? -0.24 : 0
        turned.setFromEuler(eyes.set(looks, guest.yaw, 0))
        const walk =
          guest.way.length && !calm ? Math.abs(Math.sin(now / 190 + guest.seed)) * 0.025 : 0
        const [x, z] = guest.at
        const { deck } = face?.info || {}
        const reach = (side: number) => {
          const ahead = guest.playing && face && deck ? face.info.stand - deck.z - 0.04 : 0.12
          const tap =
            guest.playing && !calm ? Math.sin(now / (side < 0 ? 110 : 170) + guest.seed) * 0.012 : 0
          const height = guest.playing && deck ? deck.y + 0.07 + tap : 0.86
          const wide = side * (guest.playing ? 0.14 : 0.24)
          return [
            x - Math.sin(guest.yaw) * ahead + Math.cos(guest.yaw) * wide,
            height,
            z - Math.cos(guest.yaw) * ahead - Math.sin(guest.yaw) * wide,
          ]
        }
        figure.tick(
          seconds,
          now + guest.seed * 1000,
          {
            at: [x, EYES + walk, z],
            turn: turned.toArray() as number[],
            hands: [reach(-1), reach(1)],
          },
          0,
          calm,
        )
      }
    },
    clear() {
      for (const guest of [...guests]) drop(guest)
    },
  }
}
export type Visitors = ReturnType<typeof createVisitors>
