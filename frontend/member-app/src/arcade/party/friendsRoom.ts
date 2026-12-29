import * as THREE from 'three'
import type { Face } from '../cabinetRoom'
import type { Den } from '../den/den'
import { createFigure, type Figure } from './figure'
import type { Friend, Party } from './party'

interface House {
  /** Where a room stands on this floor; null when it is on another one. */
  offset: (key: string) => number | null
  /** A cabinet, when its room is built right now. */
  face: (key: string, spot: number) => Face | null
  den: (key: string) => Den | null
  /** The cabinet somebody plays at right here. */
  mine: () => Face | null
  /** The machine is free again. */
  rest: (face: Face) => void
  calm: boolean
}

/** Friends as the room shows them: their figures, and the games they play. */
export function createFriendsRoom(root: THREE.Object3D, party: Party, house: House) {
  const figures = new Map<number, { figure: Figure; key: string }>()
  const shown = new Map<number, { face: Face; texture: THREE.CanvasTexture | null; size: string }>()
  const lent = new Map<number, { den: Den; thing: string }>()
  const spot = new THREE.Vector3()

  function dropFigure(seat: number) {
    figures.get(seat)?.figure.dispose()
    figures.delete(seat)
  }
  function dropPicture(seat: number) {
    const show = shown.get(seat)
    if (!show) return
    shown.delete(seat)
    show.texture?.dispose()
    if (house.mine() !== show.face) {
      show.face.rest()
      house.rest(show.face)
    }
  }
  function takeBack(seat: number) {
    const loan = lent.get(seat)
    if (!loan) return
    lent.delete(seat)
    loan.den.lend(loan.thing, null)
  }

  function figure(friend: Friend, seconds: number, now: number, ears: THREE.Vector3) {
    const { pose } = friend
    const offset = pose ? house.offset(pose.key) : null
    if (!pose || offset === null) {
      dropFigure(friend.seat)
      return null
    }
    const key = `${friend.name} ${friend.color} ${friend.hat} ${friend.headset}`
    let known = figures.get(friend.seat)
    if (known?.key !== key) {
      dropFigure(friend.seat)
      known = { figure: createFigure(friend), key }
      figures.set(friend.seat, known)
      root.add(known.figure.group)
    }
    const move = ([x, y, z]: number[]) => [x, y, z + offset]
    known.figure.tick(
      seconds,
      now,
      { at: move(pose.at), turn: pose.turn, hands: pose.hands.map(move) },
      friend.loud,
      house.calm,
    )
    const { head, group } = known.figure
    // Nobody wants to look at the inside of a friend.
    group.visible = head.position.distanceTo(ears) > 0.5
    return head.position
  }
  /** Shows a friend's game where they play it. Returns where its sound comes from. */
  function machine(friend: Friend, now: number): THREE.Vector3 | null {
    const { playing, picture } = friend
    const offset = playing ? house.offset(playing.key) : null
    const face = playing && playing.spot !== null ? house.face(playing.key, playing.spot) : null
    if (shown.get(friend.seat)?.face !== face) dropPicture(friend.seat)
    const den = playing?.thing && playing.game ? house.den(playing.key) : null
    const loan = lent.get(friend.seat)
    if (loan && (loan.den !== den || loan.thing !== playing?.thing)) takeBack(friend.seat)
    if (!playing || offset === null) return null
    if (den && playing.thing && playing.game) {
      if (!den.has(playing.thing)) return null
      if (!den.lends(playing.thing)) den.lend(playing.thing, party.open(friend.seat, playing.game))
      lent.set(friend.seat, { den, thing: playing.thing })
      return den.glowAt(playing.thing)
    }
    if (!face) return null
    let show = shown.get(friend.seat)
    if (!show) {
      show = { face, texture: null, size: '' }
      shown.set(friend.seat, show)
      house.rest(face)
    }
    picture.draw(now)
    const { canvas } = picture
    if (canvas.width) {
      const size = `${canvas.width}x${canvas.height}`
      if (show.size !== size) {
        show.texture?.dispose()
        show.texture = new THREE.CanvasTexture(canvas)
        show.texture.colorSpace = THREE.SRGBColorSpace
        show.texture.generateMipmaps = false
        show.texture.minFilter = THREE.LinearFilter
        show.size = size
        if (house.mine() !== face) face.show(show.texture, canvas.width / canvas.height, 240)
      } else if (
        show.texture &&
        house.mine() !== face &&
        face.material.uniforms.map.value !== show.texture
      )
        // Somebody here stopped watching; the picture goes on.
        face.show(show.texture, canvas.width / canvas.height, 240)
      if (show.texture) show.texture.needsUpdate = true
    }
    return spot.set(face.spot.x, face.info.screen.y, face.spot.z + offset)
  }

  return {
    tick(seconds: number, now: number, ears: THREE.Vector3) {
      const friends = party.friends()
      for (const seat of [...figures.keys()])
        if (!friends.some((friend) => friend.seat === seat)) dropFigure(seat)
      for (const seat of new Set([...shown.keys(), ...lent.keys()]))
        if (!friends.some((friend) => friend.seat === seat)) {
          dropPicture(seat)
          takeBack(seat)
        }
      for (const friend of friends) {
        const head = figure(friend, seconds, now, ears)
        const screen = machine(friend, now)
        party.hear(friend.seat, head, screen, ears)
      }
    },
    /** Who plays at a cabinet. */
    at(face: Face): Friend | null {
      for (const [seat, show] of shown)
        if (show.face === face)
          return party.friends().find((friend) => friend.seat === seat) || null
      return null
    },
    /** Cabinets that friends play on. */
    busy: (face: Face) => [...shown.values()].some((show) => show.face === face),
    friendOf: (thing: string) => [...lent].find(([, loan]) => loan.thing === thing)?.[0] ?? null,
    /** The rooms are built anew. */
    clear() {
      for (const seat of [...shown.keys()]) {
        shown.get(seat)?.texture?.dispose()
        shown.delete(seat)
      }
      lent.clear()
    },
    dispose() {
      for (const seat of [...figures.keys()]) dropFigure(seat)
      for (const seat of [...shown.keys()]) dropPicture(seat)
      for (const seat of [...lent.keys()]) takeBack(seat)
    },
  }
}
export type FriendsRoom = ReturnType<typeof createFriendsRoom>
