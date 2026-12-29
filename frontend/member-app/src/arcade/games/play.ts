import * as THREE from 'three'
import type { HandState } from '../hands'
import type { Block, Spot } from '../layout'
import type { ArcadeSettings } from '../settings'
import { createBowling } from './bowling'
import { createDarts } from './darts'
import { createHockey } from './hockey'
import { createHoops } from './hoops'
import { createMoles } from './moles'
import { createPunch } from './punch'
import { createSkee } from './skee'
import type { Game, GameHand, GameHost, GameId, GameView, Noise } from './types'

/** The game room: bowling along one wall, everything else along the other. */
export const GAMES_DEPTH = 14
export const GAMES_BOARD: Spot = { x: 2.2, z: 3.1, yaw: -0.5 }
/** The two shooters stand by the door. */
export const SHOOTER_SPOTS: Spot[] = [
  { x: -4.62, z: 4.6, yaw: Math.PI / 2 },
  { x: -4.62, z: 3, yaw: Math.PI / 2 },
]
const LEFT = Math.PI / 2
const PLACES: { make: (host: GameHost) => Game; x: number; z: number; yaw: number }[] = [
  { make: createBowling, x: 4.15, z: 3.7, yaw: 0 },
  { make: createHockey, x: 2.1, z: -3.1, yaw: 0 },
  { make: createDarts, x: -2.75, z: 1.1, yaw: LEFT },
  { make: createHoops, x: -2.9, z: -0.9, yaw: LEFT },
  { make: createMoles, x: -4.2, z: -2.6, yaw: LEFT },
  { make: createPunch, x: -4.25, z: -4.1, yaw: LEFT },
  { make: createSkee, x: -1.75, z: -5.7, yaw: LEFT },
]
/** Somebody this close to where a game is played, plays it. */
const NEAR = 1.5
/** A speed is measured over about this long: single frames jump too much. */
const MOMENT = 0.07

interface Track {
  at: THREE.Vector3[]
  time: number[]
  grip: boolean
}

export function createGames(
  root: THREE.Object3D,
  host: {
    settings: () => ArcadeSettings
    noise: (kind: Noise, loud?: number) => void
    finish: (id: GameId, score: number, badges: string[]) => void
    best: (id: GameId) => number
    /** Somebody walks up to a game on a screen, or away from it (null). */
    onFocus: (spot: (Spot & { pitch: number }) | null) => void
  },
) {
  const { settings, noise, finish } = host
  const places = PLACES.map(({ make, x, z, yaw }) => {
    const game = make({ settings, noise, finish })
    game.group.position.set(x, 0, z)
    game.group.rotation.y = yaw
    game.target.userData.play = game.id
    root.add(game.group)
    return { game, x, z, yaw }
  })
  type Place = (typeof places)[number]
  /** From the space of a game to the room. */
  const inRoom = ({ x, z, yaw }: Place, at: { x: number; z: number }) => ({
    x: x + at.x * Math.cos(yaw) + at.z * Math.sin(yaw),
    z: z - at.x * Math.sin(yaw) + at.z * Math.cos(yaw),
  })
  const solid: Block[] = places.flatMap((place) =>
    place.game.size.map(({ x, z, w, d }) => {
      const middle = inRoom(place, { x, z })
      const sideways = place.yaw !== 0
      const [halfX, halfZ] = sideways ? [d, w] : [w, d]
      return {
        minX: middle.x - halfX,
        maxX: middle.x + halfX,
        minZ: middle.z - halfZ,
        maxZ: middle.z + halfZ,
      }
    }),
  )
  let focus: Place | null = null
  /** The game the hands belong to in a headset. */
  let active: Place | null = null
  const tracks = new Map<number, Track>()
  const ray = new THREE.Ray()
  const back = new THREE.Matrix4()
  const turn = new THREE.Quaternion()
  const spot = new THREE.Vector3()
  let clock = 0

  const standAt = (place: Place) => ({
    ...inRoom(place, place.game.stand),
    yaw: place.yaw,
    pitch: place.game.stand.pitch,
  })
  function local(place: Place, from: THREE.Ray) {
    place.game.group.updateWorldMatrix(true, false)
    return ray.copy(from).applyMatrix4(back.copy(place.game.group.matrixWorld).invert())
  }
  function handsIn(place: Place, hands: HandState[]): GameHand[] {
    const { group } = place.game
    group.updateWorldMatrix(true, false)
    back.copy(group.matrixWorld).invert()
    group.getWorldQuaternion(turn).invert()
    return hands.map((hand) => {
      const key = Number(hand.right)
      hand.pointer.updateWorldMatrix(true, false)
      const at = new THREE.Vector3().setFromMatrixPosition(hand.pointer.matrixWorld)
      at.applyMatrix4(back)
      let track = tracks.get(key)
      if (!track) {
        track = { at: [], time: [], grip: hand.grip }
        tracks.set(key, track)
      }
      track.at.push(at)
      track.time.push(clock)
      while (track.time.length > 2 && clock - track.time[1] > MOMENT) {
        track.at.shift()
        track.time.shift()
      }
      const passed = clock - track.time[0]
      const speed = new THREE.Vector3()
      if (passed > 0) speed.subVectors(at, track.at[0]).divideScalar(passed)
      const before = track.grip
      track.grip = hand.grip
      const { vibration } = settings()
      return {
        key,
        at: at.clone(),
        turn: hand.pointer.getWorldQuaternion(new THREE.Quaternion()).premultiply(turn),
        speed,
        grip: hand.grip,
        took: hand.grip && !before,
        let: !hand.grip && before,
        buzz: (strength, milliseconds) => hand.buzz(strength * vibration, milliseconds),
      }
    })
  }
  function setFocus(id: GameId | null) {
    const next = places.find(({ game }) => game.id === id) || null
    if (next === focus) return
    focus?.game.stop()
    focus = next
    host.onFocus(next && standAt(next))
  }
  /** The place whose player stands here, in room coordinates. */
  function placeNear(x: number, z: number, reach: number) {
    let best: Place | null = null
    let least = reach
    for (const place of places) {
      const at = standAt(place)
      const away = Math.hypot(at.x - x, at.z - z)
      if (away < least) {
        least = away
        best = place
      }
    }
    return best
  }

  return {
    solid,
    targets: places.map(({ game }) => game.target),
    list: places.map(({ game }) => ({ id: game.id, name: game.name })),
    get focus() {
      return focus?.game.id || null
    },
    /** How wide to look at the game at hand. */
    get fov() {
      return focus?.game.stand.fov || 60
    },
    get active() {
      return Boolean(active)
    },
    standFor(id: GameId) {
      const place = places.find(({ game }) => game.id === id)
      return place && standAt(place)
    },
    /** Walks up to a game and starts it. */
    begin(id: GameId, inHeadset = false) {
      const place = places.find(({ game }) => game.id === id)
      if (!place) return
      if (!inHeadset) setFocus(id)
      if (!place.game.running) place.game.start()
    },
    press(from: THREE.Ray) {
      if (!focus) return
      if (focus.game.running) focus.game.press(local(focus, from))
      else focus.game.start()
    },
    release(from: THREE.Ray) {
      focus?.game.release(local(focus, from))
    },
    leave: () => setFocus(null),
    /** Whether two bare fingers belong to a game: near one, and not turned away from it. */
    wants(pointer: THREE.Object3D) {
      if (!active) return false
      pointer.updateWorldMatrix(true, false)
      active.game.group.getWorldQuaternion(turn).invert()
      spot.set(0, 0, -1).applyQuaternion(pointer.getWorldQuaternion(new THREE.Quaternion()))
      return spot.applyQuaternion(turn).z < 0
    },
    /**
     * `from` is where somebody points on a screen, `hands` are there in a
     * headset; `head` is in room coordinates.
     */
    tick(
      seconds: number,
      from: THREE.Ray | null,
      hands: HandState[] | null,
      head: { x: number; z: number },
    ) {
      clock += seconds
      const now = hands ? placeNear(head.x, head.z, NEAR) : null
      if (now !== active) {
        tracks.clear()
        active = now
      }
      if (hands) focus = null
      for (const place of places) {
        const { game } = place
        if (game.running && place !== focus && place !== active) {
          const { x, z } = standAt(place)
          if (Math.hypot(x - head.x, z - head.z) > NEAR * 2) game.stop()
        }
        game.tick(seconds, {
          ray: from && place === focus ? local(place, from) : null,
          hands: hands && place === active ? handsIn(place, hands) : [],
        })
      }
    },
    view(inVr: boolean): (GameView & { help: string }) | null {
      const place = focus || active
      if (!place) return null
      const { game } = place
      return {
        id: game.id,
        name: game.name,
        running: game.running,
        best: host.best(game.id),
        help: inVr ? game.help.hands : game.help.screen,
        ...game.view(),
      }
    },
    stop() {
      setFocus(null)
      for (const { game } of places) game.stop()
      active = null
      tracks.clear()
    },
    dispose() {
      for (const { game } of places) game.dispose()
    },
  }
}
export type Games = ReturnType<typeof createGames>
