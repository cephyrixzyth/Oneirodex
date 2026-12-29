import * as THREE from 'three'
import type { ArcadeGame, ArcadeThing } from '../../api/arcade'
import type { CabinetPlayer, PlayerState } from '../cabinetPlayer'
import { canvasTexture } from '../cabinetArt'
import type { Block, Spot } from '../layout'
import type { ArcadeSettings } from '../settings'
import { openBook, PAGE, type Book } from './books'
import { createItem, drawQuiet, fillShelf, LED, showInside, showOn, type Item } from './items'
import { createMachines } from './machines'
import { shelfIndex, slotOf, slotOnShelf } from './models'
import { createPhysics } from './physics'
import {
  fits,
  footprint,
  isTv,
  newId,
  plays,
  sizeOf,
  THINGS,
  tidy,
  yawOf,
  yawTurn,
  SHELF_GAMES,
} from './things'

export interface DenThingView {
  id: string
  kind: ArcadeThing['kind']
  platform: string
  game: ArcadeGame | null
  tv: string
  on: boolean
  state: PlayerState | null
  message: string
  volume: number
  frozen: boolean
  open: boolean
  color: string
  /** Of a shelf: which part of its games, and of how many. */
  page: number
  pages: number
}
export interface DenView {
  things: DenThingView[]
  /** The console or handheld somebody plays. */
  focus: string
  /** What is in the hand, on a screen. */
  held: string
  chosen: string
  /** A plug waits for its TV. */
  wiring: string
  moving: string
  book: { title: string; page: number; pages: number } | null
  /** Something to tell, in a sentence. */
  note: string
  canUndo: boolean
}

export type DenAction =
  | 'use'
  | 'power'
  | 'eject'
  | 'lid'
  | 'cable'
  | 'freeze'
  | 'bin'
  | 'undo'
  | 'hold'
  | 'throw'
  | 'drop'
  | 'move'
  | 'turn'
  | 'next-page'
  | 'last-page'
  | 'close-book'
  | 'louder'
  | 'quieter'
  | 'insert'
  | 'plug'
  | 'volume'
  | 'shelf-on'
  | 'shelf-back'

export interface DenHost {
  settings: () => ArcadeSettings
  /** The head, in the world. */
  head: () => THREE.Object3D
  /** The games of a system, for a shelf. */
  games: (platform: string, page: number) => Promise<{ games: ArcadeGame[]; pages: number }>
  engineFor: (uuid: string) => string
  gunFor: (game: ArcadeGame) => string
  onChange: (things: ArcadeThing[]) => void
  /** Somebody starts or stops playing; the room moves the player there. */
  onFocus: (id: string | null) => void
  thud: (loud: number) => void
}

interface Grip {
  id: string
  pointer: THREE.Object3D
  /** From the hand to the thing. */
  rest: THREE.Matrix4
  /** Taken with the trigger: it stays until the next press. */
  sticky: boolean
  trail: { time: number; at: THREE.Vector3; turn: THREE.Quaternion }[]
}

const FURNITURE = ['shelf', 'table', 'stand', 'couch', 'bed', 'lamp', 'plant']
const SETTLE_MS = 1200

/** A living room: consoles, TVs, shelves full of games, and things to pick up and throw. */
export function createDen(
  root: THREE.Group,
  options: { depth: number; most: number },
  host: DenHost,
) {
  const items = new Map<string, Item>()
  const physics = createPhysics(options.depth)
  const machines = createMachines(host.settings)
  const shared = {
    body: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.04 }),
    unseen: new THREE.MeshBasicMaterial(),
  }
  const cableMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#17181d'),
    roughness: 0.7,
  })
  const plugMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f0b429'),
    roughness: 0.4,
  })
  const plugGeometry = new THREE.BoxGeometry(0.05, 0.03, 0.03)
  const cables = new Map<string, { line: THREE.Mesh; plug: THREE.Mesh; key: string }>()
  const grips = new Map<number, Grip>()
  const shelves = new Map<string, { games: ArcadeGame[]; pages: number }>()
  /** Lids that close by themselves in a moment. */
  const closing = new Map<string, number>()
  const undo: ArcadeThing[] = []
  let focus: string | null = null
  let held: string | null = null
  let chosen = ''
  let wiring: string | null = null
  let moving: string | null = null
  let note = ''
  let noteUntil = 0
  let changedAt = 0
  let disposed = false
  let solid: Block[] = []
  let sent = ''
  let reading: { id: string; book: Book | null; page: number } | null = null
  let sheet: { mesh: THREE.Mesh; canvas: HTMLCanvasElement; texture: THREE.Texture } | null = null

  const say = (text: string) => {
    note = text
    noteUntil = performance.now() + 6000
  }
  const list = () => [...items.values()].map(({ thing }) => thing)
  /** As it is kept: consoles are switched off when somebody comes back. */
  const plain = () =>
    list().map((thing) => (plays(thing) && thing.on ? { ...thing, on: undefined } : thing))
  const touch = () => (changedAt = performance.now())

  // -- things come and go -------------------------------------------------------
  function put(thing: ArcadeThing) {
    const item = createItem(root, thing, shared)
    items.set(thing.id, item)
    physics.add(thing)
    if (plays(thing)) showInside(item, shared.body)
    if (item.lid && thing.open) item.lid.rotation.x = item.opened
    if (thing.kind === 'shelf') stock(item)
    return item
  }
  function take(id: string) {
    const item = items.get(id)
    if (!item) return
    if (focus === id) setFocus(null)
    if (held === id) held = null
    if (chosen === id) chosen = ''
    if (reading?.id === id) closeBook()
    for (const [hand, grip] of grips) if (grip.id === id) grips.delete(hand)
    machines.drop(id)
    dropCable(id)
    physics.remove(id)
    item.dispose()
    items.delete(id)
  }
  function redo(id: string) {
    const item = items.get(id)
    if (!item) return
    const { thing } = item
    item.dispose()
    items.delete(id)
    put(thing)
  }
  function setThings(things: ArcadeThing[]) {
    const next = JSON.stringify(things)
    if (next === sent && items.size) return
    sent = next
    const wanted = new Set(things.map(({ id }) => id))
    for (const id of [...items.keys()]) if (!wanted.has(id)) take(id)
    for (const thing of things) {
      const known = items.get(thing.id)
      if (known && JSON.stringify(known.thing) === JSON.stringify(thing)) continue
      const wasOn = known && machines.has(thing.id) && known.thing.game?.uuid === thing.game?.uuid
      if (known) {
        if (!wasOn) take(thing.id)
        else {
          known.dispose()
          items.delete(thing.id)
        }
      }
      put({ ...thing, on: wasOn ? true : plays(thing) ? undefined : thing.on })
    }
    measure()
    restock()
  }
  function measure() {
    solid = list()
      .filter(({ kind }) => FURNITURE.includes(kind))
      .map(footprint)
  }
  /** Games that lie about or are in a console are not on the shelf. */
  const out = () =>
    new Set(
      list().flatMap(({ kind, game }) =>
        game && kind !== 'book' && kind !== 'poster' ? [game.uuid] : [],
      ),
    )
  function stock(item: Item) {
    const platform = item.thing.platform || ''
    const page = item.thing.page || 0
    const key = shelfKey(item)
    const known = shelves.get(key)
    if (known) {
      fillShelf(item, known.games, out())
      return
    }
    host.games(platform, page + 1).then(
      ({ games, pages }) => {
        shelves.set(key, { games: games.slice(0, SHELF_GAMES), pages })
        if (!disposed) restock()
      },
      () => {},
    )
  }
  const shelfKey = ({ thing }: Item) => `${thing.platform || ''} ${thing.page || 0}`
  function restock() {
    for (const item of items.values()) if (item.shelf && shelves.has(shelfKey(item))) stock(item)
  }

  // -- playing --------------------------------------------------------------------
  function setFocus(id: string | null) {
    if (focus === id) return
    focus = id
    const grip = [...grips.values()].find((hand) => hand.id === id)
    // Nobody has to squeeze all through a game.
    if (grip) grip.sticky = true
    else if (id && items.get(id)?.thing.kind === 'handheld') held = id
    else if (!id && held && items.get(held)?.thing.kind === 'handheld') held = null
    host.onFocus(id)
  }
  function power(id: string, on = !items.get(id)?.thing.on) {
    // Who switched it on, switches it off.
    if (machines.player(id)?.friend) return
    const item = items.get(id)
    if (!item || !plays(item.thing)) return
    if (!on) {
      machines.drop(id)
      item.thing.on = undefined
      if (focus === id) setFocus(null)
      return
    }
    const { game } = item.thing
    if (!game) {
      say(`Put a game in first.`)
      return
    }
    if (item.thing.kind === 'console' && !tvOf(item)) {
      say('This console is not plugged into a TV.')
      return
    }
    if (item.lid) closing.set(id, performance.now())
    item.thing.on = true
    machines.start(id, game, host.engineFor(game.uuid) || undefined, host.gunFor(game))
  }
  const tvOf = (item: Item) => (item.thing.tv ? items.get(item.thing.tv) : undefined)
  function insert(id: string, mediaId: string) {
    const item = items.get(id)
    const media = items.get(mediaId)?.thing
    if (!item || !media?.game) return false
    if (!fits(item.thing.platform, media.game.platform)) {
      say(`${media.game.name} does not fit into this one.`)
      return false
    }
    if (item.thing.game) eject(id)
    const { game, file } = media
    take(mediaId)
    power(id, false)
    item.thing.game = game
    item.thing.file = file
    if (item.lid) {
      item.thing.open = true
      closing.set(id, performance.now() + 700)
    }
    showInside(item, shared.body)
    host.thud(0.5)
    say(`${game.name} is in. Press the power button.`)
    touch()
    restock()
    return true
  }
  const local = new THREE.Vector3()
  function eject(id: string): string | null {
    const item = items.get(id)
    const game = item?.thing.game
    if (!item || !game) {
      say('There is no game in it.')
      return null
    }
    power(id, false)
    const { file } = item.thing
    item.thing.game = undefined
    item.thing.file = undefined
    if (item.lid) item.thing.open = true
    showInside(item, shared.body)
    const [x, y, z] = item.place
      .localToWorld(local.set(0, 0.2, 0.05))
      .sub(root.position)
      .toArray()
    const media: ArcadeThing = {
      id: newId(list()),
      kind: 'media',
      at: [x, y, z],
      turn: [...item.thing.turn],
      game,
      ...(file ? { file } : {}),
    }
    put(media)
    physics.letGo(media, [0, 1.4, 0], [1.5, 0, 0])
    touch()
    return media.id
  }
  function toggleLid(id: string) {
    const item = items.get(id)
    if (!item?.lid) return
    if (item.thing.open) item.thing.open = undefined
    else {
      item.thing.open = true
      closing.delete(id)
    }
    touch()
  }
  function connect(id: string, tv: string) {
    const item = items.get(id)
    if (!item) return
    item.thing.tv = tv
    wiring = null
    say('Plugged in.')
    host.thud(0.3)
    touch()
  }

  // -- hands ------------------------------------------------------------------------
  const carriable = (thing: ArcadeThing) => THINGS[thing.kind].mass > 0 && !thing.frozen
  function fromShelf(id: string, wanted: number): string | null {
    const item = items.get(id)
    if (!item || wanted < 0) return null
    const gone = out()
    // The box next to a gap is meant too; they are only a finger wide.
    const index = [wanted, wanted + 1, wanted - 1].find((at) => {
      const game = item.shelf?.games[at]
      return game && !gone.has(game.uuid)
    })
    const game = index === undefined ? undefined : item.shelf?.games[index]
    if (index === undefined || !game) {
      say('That place on the shelf is empty.')
      return null
    }
    const [x, y, z] = slotOnShelf(index)
    const at = item.place.localToWorld(local.set(x, y + 0.1, z + 0.2)).sub(root.position)
    const media: ArcadeThing = {
      id: newId(list()),
      kind: 'media',
      at: [at.x, at.y, at.z],
      turn: [...item.thing.turn],
      game,
    }
    put(media)
    restock()
    touch()
    return media.id
  }
  function pick(
    id: string,
    hand: number | null,
    pointer?: THREE.Object3D,
    near = false,
    sticky = false,
  ) {
    const item = items.get(id)
    if (!item) return
    chosen = id
    physics.hold(id)
    if (hand === null || !pointer) {
      held = id
      return
    }
    // Out of the other hand, into this one.
    for (const [other, grip] of grips) if (grip.id === id) grips.delete(other)
    pointer.updateWorldMatrix(true, false)
    item.place.updateWorldMatrix(true, false)
    const rest = near
      ? pointer.matrixWorld.clone().invert().multiply(item.place.matrixWorld)
      : new THREE.Matrix4().compose(
          new THREE.Vector3(0, -0.01, -0.09),
          new THREE.Quaternion().setFromEuler(
            new THREE.Euler(item.thing.kind === 'handheld' ? 0.9 : 0.6, 0, 0),
          ),
          new THREE.Vector3(1, 1, 1),
        )
    grips.set(hand, { id, pointer, rest, sticky, trail: [] })
  }
  /** Inserts, bins or puts back what is let go of near the right thing. */
  function handOver(id: string, reach: number) {
    const item = items.get(id)
    if (!item || item.thing.kind !== 'media') return false
    const at = new THREE.Vector3(...item.thing.at)
    for (const other of items.values()) {
      if (!plays(other.thing)) continue
      const slot = other.place.localToWorld(local.set(...slotOf(other.thing).at)).sub(root.position)
      if (slot.distanceTo(at) < reach && fits(other.thing.platform, item.thing.game?.platform))
        return insert(other.thing.id, id)
    }
    return false
  }
  const thrown = new Map<string, number>()
  const box = new THREE.Box3()
  /** What is between the fingers: a cartridge in its slot, a box on a shelf, or a thing. */
  function within(pointer: THREE.Object3D) {
    pointer.updateWorldMatrix(true, false)
    const hand = new THREE.Vector3().setFromMatrixPosition(pointer.matrixWorld)
    let best: { item: Item; what: 'game' | 'box' | 'thing'; index: number } | null = null
    let least = 0.07
    for (const item of items.values()) {
      const { thing } = item
      if (item.inside && thing.game) {
        const top = item.place.localToWorld(local.set(...slotOf(thing).at))
        if (top.distanceTo(hand) < 0.09) return { item, what: 'game' as const, index: 0 }
      }
      const away = box.setFromObject(item.target).distanceToPoint(hand)
      if (away >= least) continue
      if (thing.kind === 'shelf') {
        const at = item.place.worldToLocal(local.copy(hand))
        best = { item, what: 'box', index: shelfIndex(at.x, at.y) }
        least = away
      } else if (carriable(thing)) {
        best = { item, what: 'thing', index: 0 }
        least = away
      }
    }
    return best
  }
  function letGo(hand: number) {
    const grip = grips.get(hand)
    if (!grip) return
    grips.delete(hand)
    const item = items.get(grip.id)
    if (!item) return
    touch()
    if (focus === grip.id) setFocus(null)
    if (handOver(grip.id, 0.16)) return
    const first = grip.trail[0]
    const last = grip.trail[grip.trail.length - 1]
    const seconds = first && last ? (last.time - first.time) / 1000 : 0
    if (seconds < 0.01) {
      physics.letGo(item.thing)
      return
    }
    const speed = last.at.clone().sub(first.at).divideScalar(seconds)
    const spin = new THREE.Vector3()
    const turn = last.turn.clone().multiply(first.turn.clone().invert())
    if (turn.w < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w)
    const angle = 2 * Math.acos(Math.min(1, turn.w))
    if (angle > 0.01)
      spin
        .set(turn.x, turn.y, turn.z)
        .normalize()
        .multiplyScalar(angle / seconds)
    thrown.set(grip.id, performance.now())
    physics.letGo(item.thing, speed.toArray(), spin.toArray())
  }
  function pose(item: Item, position: THREE.Vector3, turn: THREE.Quaternion) {
    item.thing.at = [position.x, position.y, position.z]
    item.thing.turn = [turn.x, turn.y, turn.z, turn.w]
    item.place.position.copy(position)
    item.place.quaternion.copy(turn)
    physics.carry(item.thing)
  }

  const matrix = new THREE.Matrix4()
  const position = new THREE.Vector3()
  const turn = new THREE.Quaternion()
  const size = new THREE.Vector3()
  function carry(now: number) {
    for (const grip of grips.values()) {
      const item = items.get(grip.id)
      if (!item) continue
      grip.pointer.updateWorldMatrix(true, false)
      matrix.multiplyMatrices(grip.pointer.matrixWorld, grip.rest).decompose(position, turn, size)
      position.sub(root.position)
      pose(item, position, turn)
      grip.trail.push({ time: now, at: position.clone(), turn: turn.clone() })
      while (grip.trail.length > 2 && now - grip.trail[0].time > 90) grip.trail.shift()
    }
    const item = held ? items.get(held) : undefined
    if (!item) return
    // On a screen the thing floats before the eyes; what is read or played comes closer.
    const head = host.head()
    head.updateWorldMatrix(true, false)
    const close = reading?.id === held || focus === held
    const { kind } = item.thing
    const offset = close
      ? kind === 'handheld'
        ? [0, -0.012, -0.2]
        : [0, 0, -0.34]
      : [0.2, -0.17, -0.5 - sizeOf(item.thing)[2] / 2]
    position.set(offset[0], offset[1], offset[2]).applyMatrix4(head.matrixWorld).sub(root.position)
    head.getWorldQuaternion(turn)
    const flat = kind === 'media' || kind === 'handheld' || kind === 'book'
    turn.multiply(
      new THREE.Quaternion().setFromEuler(
        new THREE.Euler(close ? Math.PI / 2 : flat ? 0.9 : 0, 0, 0),
      ),
    )
    pose(item, position, turn)
  }
  function lay(id: string, at: THREE.Vector3) {
    const item = items.get(id)
    if (!item) return
    held = null
    const yaw = yawOf(item.thing.turn)
    item.thing.at = [at.x, at.y + 0.02, at.z]
    item.thing.turn = yawTurn(yaw)
    physics.letGo(item.thing)
    touch()
  }
  function toBin(id: string) {
    const thing = items.get(id)?.thing
    if (!thing) return
    undo.push({ ...thing, on: undefined })
    if (undo.length > 20) undo.shift()
    say(
      `${thing.game?.name || THINGS[thing.kind].label} is in the bin. You can still take it back out.`,
    )
    take(id)
    measure()
    restock()
    touch()
  }

  // -- books ----------------------------------------------------------------------
  function closeBook() {
    reading?.book?.close()
    reading = null
    if (sheet) sheet.mesh.visible = false
  }
  function read(id: string) {
    const thing = items.get(id)?.thing
    if (!thing) return
    closeBook()
    const mine = { id, book: null as Book | null, page: 0 }
    reading = mine
    openBook(thing).then(
      (book) => {
        if (reading !== mine || disposed) {
          book.close()
          return
        }
        mine.book = book
        mine.page = book.start
        void turnPage(0)
      },
      (error: Error) => {
        if (reading === mine) closeBook()
        say(error.message)
      },
    )
  }
  let drawing = Promise.resolve()
  function turnPage(step: number) {
    const now = reading
    if (!now?.book) return Promise.resolve()
    const { book } = now
    now.page = Math.min(book.pages - 1, Math.max(0, now.page + step))
    const { page } = now
    if (step) book.keep(page)
    if (!sheet) {
      const { canvas, texture } = canvasTexture(PAGE.width, PAGE.height)
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(0.16, 0.22),
        new THREE.MeshBasicMaterial({ map: texture }),
      )
      mesh.rotation.x = -Math.PI / 2
      mesh.position.y = 0.0135
      sheet = { mesh, canvas, texture }
    }
    const paper = sheet
    const item = items.get(now.id)
    item?.place.add(paper.mesh)
    // One after the other: two pages may not draw on one canvas.
    drawing = drawing
      .then(async () => {
        if (reading !== now || now.page !== page) return
        await book.draw(page, paper.canvas)
        paper.texture.needsUpdate = true
        paper.mesh.visible = true
      })
      .catch(() => say('This page could not be drawn.'))
    return drawing
  }

  // -- cables ---------------------------------------------------------------------
  function dropCable(id: string) {
    const cable = cables.get(id)
    if (!cable) return
    cable.line.geometry.dispose()
    cable.line.removeFromParent()
    cable.plug.removeFromParent()
    cables.delete(id)
  }
  function strings() {
    for (const item of items.values()) {
      if (item.thing.kind !== 'console') continue
      const { id } = item.thing
      const tv = tvOf(item)
      if (!tv) {
        dropCable(id)
        continue
      }
      const key = [...item.thing.at, ...item.thing.turn, ...tv.thing.at, ...tv.thing.turn]
        .map((value) => value.toFixed(2))
        .join()
      let cable = cables.get(id)
      if (cable?.key === key) continue
      const [w, , d] = sizeOf(tv.thing)
      const from = item.place.localToWorld(new THREE.Vector3(0, 0.03, -0.135)).sub(root.position)
      const plug = tv.place
        .localToWorld(
          new THREE.Vector3(w / 2 + 0.03, 0.1, tv.thing.kind === 'cinema' ? 0.05 : d / 4),
        )
        .sub(root.position)
      const low = Math.min(from.y, plug.y, 0.015)
      const curve = new THREE.CatmullRomCurve3([
        from,
        new THREE.Vector3(from.x * 0.7 + plug.x * 0.3, low + 0.01, from.z * 0.7 + plug.z * 0.3),
        new THREE.Vector3(from.x * 0.2 + plug.x * 0.8, low + 0.01, from.z * 0.2 + plug.z * 0.8),
        plug,
      ])
      const geometry = new THREE.TubeGeometry(curve, 20, 0.005, 5)
      if (cable) {
        cable.line.geometry.dispose()
        cable.line.geometry = geometry
      } else {
        cable = {
          line: new THREE.Mesh(geometry, cableMaterial),
          plug: new THREE.Mesh(plugGeometry, plugMaterial),
          key,
        }
        cable.plug.userData.plug = id
        root.add(cable.line, cable.plug)
        cables.set(id, cable)
      }
      cable.key = key
      cable.plug.position.copy(plug)
      cable.plug.quaternion.copy(tv.place.quaternion)
    }
  }

  // -- pointing ---------------------------------------------------------------------
  /** What a click or the trigger does to a thing. `at` is a point in the room. */
  function apply(id: string, at: THREE.Vector3, hand: number | null, pointer?: THREE.Object3D) {
    const item = items.get(id)
    if (!item) return
    const { thing } = item
    const inHand = hand === null ? held : grips.get(hand)?.id || null
    if (moving) {
      place(moving, at)
      return
    }
    if (wiring) {
      if (isTv(thing)) connect(wiring, id)
      else {
        wiring = null
        say('That is not a TV.')
      }
      return
    }
    if (inHand && inHand !== id) {
      const carried = items.get(inHand)?.thing
      if (carried?.kind === 'media' && plays(thing)) {
        insert(id, inHand)
        return
      }
      if (thing.kind === 'bin') {
        toBin(inHand)
        return
      }
      if (carried?.kind === 'media' && thing.kind === 'shelf') {
        take(inHand)
        restock()
        touch()
        return
      }
      if (hand === null) lay(inHand, at)
      else letGo(hand)
      return
    }
    chosen = id
    const inside = item.place.worldToLocal(local.copy(at).add(root.position))
    if (plays(thing)) {
      if (thing.kind === 'console' && item.lid && inside.y > 0.06 && !thing.on) toggleLid(id)
      else if (thing.on) setFocus(id)
      else if (thing.game) {
        power(id, true)
        if (thing.on) setFocus(id)
      } else if (thing.kind === 'handheld') pick(id, hand, pointer, false, true)
      else say('Take a game from the shelf and put it in.')
    } else if (isTv(thing)) {
      const plugged = list().filter(({ tv, kind }) => tv === id && kind === 'console')
      const on = plugged.filter(({ on: lit }) => lit)
      const next = newest(on) || plugged.find(({ game }) => game)
      if (!next)
        say(
          plugged.length
            ? 'Put a game into its console first.'
            : 'Nothing is plugged into this TV.',
        )
      else {
        if (!next.on) power(next.id, true)
        if (next.on) setFocus(next.id)
      }
    } else if (thing.kind === 'shelf') {
      const taken = fromShelf(id, shelfIndex(inside.x, inside.y))
      if (taken) pick(taken, hand, pointer, false, true)
    } else if (thing.kind === 'lamp') {
      thing.on = thing.on ? undefined : true
      touch()
    } else if (thing.kind === 'book') {
      if (reading?.id === id) void turnPage(1)
      else {
        pick(id, hand, pointer, false, true)
        read(id)
      }
    } else if (carriable(thing)) pick(id, hand, pointer, false, true)
  }
  const newest = (things: ArcadeThing[]) =>
    [...things].sort((a, b) => machines.since(b.id) - machines.since(a.id))[0]

  /** Moves furniture, or anything else, to a point somebody chose. */
  function place(id: string, at: THREE.Vector3) {
    moving = null
    const item = items.get(id)
    if (!item) return
    const { thing } = item
    const [w, , d] = sizeOf(thing)
    const yaw = yawOf(thing.turn)
    if (THINGS[thing.kind].wall) {
      // Against the nearest wall, looking into the room.
      const half = { x: 5.2, z: options.depth / 2 }
      const sides = [
        {
          away: half.x - Math.abs(at.x),
          x: Math.sign(at.x) * (half.x - 0.03),
          z: at.z,
          yaw: (-Math.sign(at.x) * Math.PI) / 2,
        },
        {
          away: half.z - Math.abs(at.z),
          x: at.x,
          z: Math.sign(at.z) * (half.z - 0.03),
          yaw: at.z > 0 ? Math.PI : 0,
        },
      ].sort((a, b) => a.away - b.away)[0]
      const height = sizeOf(thing)[1]
      thing.at = [sides.x, Math.min(3.6 - height, Math.max(0.3, at.y - height / 2)), sides.z]
      thing.turn = yawTurn(sides.yaw)
    } else {
      const reach = Math.hypot(w, d) / 2
      const keep = (value: number, most: number) =>
        Math.max(-most + reach * 0.7, Math.min(most - reach * 0.7, value))
      thing.at = [keep(at.x, 5.2), at.y + 0.01, keep(at.z, options.depth / 2)]
      thing.turn = yawTurn(yaw)
    }
    redo(id)
    measure()
    restock()
    touch()
  }

  function command(action: DenAction, id = chosen, extra?: ArcadeGame | string | number) {
    const item = items.get(id)
    switch (action) {
      case 'undo': {
        const back = undo.pop()
        if (!back) return
        put(back)
        measure()
        restock()
        touch()
        return
      }
      case 'drop':
        if (held) {
          const [x, , z] = items.get(held)?.thing.at || [0, 0, 0]
          const thing = items.get(held)?.thing
          if (reading) closeBook()
          setFocus(null)
          if (thing) lay(thing.id, new THREE.Vector3(x, thing.at[1], z))
          held = null
        }
        return
      case 'throw': {
        const thing = held ? items.get(held)?.thing : null
        if (!thing || !held) return
        const ahead = new THREE.Vector3(0, 0.22, -1)
          .applyQuaternion(host.head().getWorldQuaternion(turn))
          .multiplyScalar(5.5)
        thrown.set(held, performance.now())
        held = null
        closeBook()
        physics.letGo(thing, ahead.toArray(), [4, 1, 0])
        touch()
        return
      }
      case 'next-page':
        void turnPage(1)
        return
      case 'last-page':
        void turnPage(-1)
        return
      case 'close-book':
        closeBook()
        return
    }
    if (!item) return
    const { thing } = item
    chosen = id
    switch (action) {
      case 'use':
        item.place.getWorldPosition(position).sub(root.position)
        apply(id, position, null)
        return
      case 'hold':
        if (thing.kind === 'book') apply(id, new THREE.Vector3(...thing.at), null)
        else if (carriable(thing)) pick(id, null)
        return
      case 'power':
        power(id)
        return
      case 'eject':
        eject(id)
        return
      case 'lid':
        toggleLid(id)
        return
      case 'cable':
        if (thing.kind !== 'console') return
        wiring = id
        say('Now choose the TV it should go to.')
        return
      case 'freeze':
        thing.frozen = thing.frozen ? undefined : true
        redo(id)
        touch()
        return
      case 'bin':
        toBin(id)
        return
      case 'move':
        moving = id
        say('Choose a place in the room.')
        return
      case 'insert': {
        if (!plays(thing) || typeof extra !== 'object') return
        // From wherever it lies, or off the shelf.
        const lying = list().find(({ kind, game }) => kind === 'media' && game?.uuid === extra.uuid)
        if (lying) insert(id, lying.id)
        else {
          const media: ArcadeThing = {
            id: newId(list()),
            kind: 'media',
            at: [...thing.at],
            turn: [...thing.turn],
            game: extra,
          }
          put(media)
          if (!insert(id, media.id)) take(media.id)
        }
        return
      }
      case 'plug': {
        const tv = items.get(String(extra))
        if (thing.kind === 'console' && tv && isTv(tv.thing)) connect(id, tv.thing.id)
        return
      }
      case 'volume':
        thing.volume = Math.min(1, Math.max(0, Number(extra) || 0))
        touch()
        return
      case 'shelf-on':
      case 'shelf-back': {
        const pages = shelves.get(shelfKey(item))?.pages || 1
        const next = (thing.page || 0) + (action === 'shelf-on' ? 1 : -1)
        thing.page = ((next % pages) + pages) % pages || undefined
        stock(item)
        touch()
        return
      }
      case 'turn':
        thing.turn = yawTurn(yawOf(thing.turn) + Math.PI / 4)
        redo(id)
        measure()
        restock()
        touch()
        return
      case 'louder':
      case 'quieter':
        thing.volume = Math.min(
          1,
          Math.max(0, tidy((thing.volume ?? 0.7) + (action === 'louder' ? 0.1 : -0.1))),
        )
        touch()
    }
  }

  // -- every frame --------------------------------------------------------------------
  const ear = new THREE.Vector3()
  function loud(id: string) {
    const item = items.get(id)
    const screen = item?.thing.kind === 'handheld' ? item : item && tvOf(item)
    if (!screen) return 0
    const away = screen.place.getWorldPosition(position).distanceTo(ear)
    const near = Math.max(0, 1 - Math.max(0, away - 1.6) / 7)
    return host.settings().volume * (screen.thing.volume ?? 0.7) * near * near
  }
  function tick(now: number, elapsed: number, most = options.most) {
    if (disposed) return
    const seconds = Math.min(0.1, elapsed / 1000)
    host.head().getWorldPosition(ear)
    carry(now)
    let bump = 0
    const busy = physics.tick(seconds, (id, at, way, speed) => {
      const item = items.get(id)
      if (!item) return
      const before = item.place.position.y
      item.thing.at = [tidy(at[0]), tidy(at[1]), tidy(at[2])]
      item.thing.turn = way
      item.place.position.set(...at)
      item.place.quaternion.set(...way)
      if (before - at[1] > 0.02 && speed < 1) bump = Math.max(bump, 0.4)
      const since = thrown.get(id)
      if (since === undefined) return
      if (now - since > 2500) thrown.delete(id)
      else if (item.thing.kind === 'media' && now - since > 60) later.push(id)
    })
    if (bump) host.thud(bump)
    // Not while the physics counts its bodies.
    for (const id of later.splice(0)) if (handOver(id, 0.13)) thrown.delete(id)
    if (busy) {
      if (changedAt) changedAt = now
      for (const bin of items.values()) {
        if (bin.thing.kind !== 'bin') continue
        const [bx, by, bz] = bin.thing.at
        for (const { thing } of [...items.values()]) {
          if (!THINGS[thing.kind].mass || thing.id === held) continue
          const [x, y, z] = thing.at
          if (Math.abs(x - bx) < 0.14 && Math.abs(z - bz) < 0.14 && y > by && y < by + 0.22) {
            toBin(thing.id)
          }
        }
      }
    }
    if (
      busy ||
      grips.size ||
      held ||
      cables.size !== list().filter(({ tv }) => tv).length ||
      changedAt
    )
      strings()

    machines.tick(now, elapsed, focus, most, loud)
    for (const item of items.values()) {
      const { thing, screen } = item
      if (item.lid) {
        if (closing.has(thing.id) && now > (closing.get(thing.id) || 0)) {
          closing.delete(thing.id)
          thing.open = undefined
        }
        const wish = thing.open ? item.opened : 0
        item.lid.rotation.x += (wish - item.lid.rotation.x) * Math.min(1, seconds * 10)
      }
      if (item.led)
        (item.led.material as THREE.MeshBasicMaterial).color.copy(thing.on ? LED.on : LED.off)
      if (item.glow) item.glow.color.set(thing.on ? '#ffe9c4' : '#4a4238')
      if (!screen) continue
      screen.material.uniforms.time.value = (now / 1000) % 10
      const source =
        thing.kind === 'handheld'
          ? thing.on
            ? thing
            : undefined
          : newest(list().filter((other) => other.tv === thing.id && other.on))
      const picture = source ? machines.picture(source.id) : null
      const player = source ? machines.player(source.id) : null
      drawQuiet(
        item,
        !source
          ? thing.kind === 'handheld'
            ? thing.game
              ? 'POWER TO PLAY'
              : 'NO GAME'
            : 'NO SIGNAL'
          : player?.state() === 'failed'
            ? 'NO PICTURE'
            : player?.state() === 'time-up'
              ? 'TIME IS UP'
              : `${source.game?.name || ''}\n…`,
      )
      showOn(item, player?.state() === 'running' ? picture : null)
    }
    if (note && now > noteUntil) note = ''
    if (changedAt && !busy && !grips.size && now - changedAt > SETTLE_MS) {
      changedAt = 0
      const things = plain()
      sent = JSON.stringify(things)
      host.onChange(things)
    }
  }
  const later: string[] = []

  return {
    setThings,
    use: apply,
    command,
    tick,
    get solid() {
      return solid
    },
    get focus() {
      return focus
    },
    setFocus,
    has: (id: string) => items.has(id),
    lends: (id: string) => Boolean(machines.player(id)?.friend),
    /** A console that a friend plays: their picture is on this TV too. Null when they stop. */
    lend(id: string, player: CabinetPlayer | null) {
      const item = items.get(id)
      if (player && item) {
        machines.lend(id, player)
        item.thing.on = true
      } else if (machines.player(id)?.friend) {
        if (focus === id) setFocus(null)
        machines.drop(id)
        if (item) item.thing.on = undefined
      }
    },
    player: () => (focus ? machines.player(focus) : null),
    picture: () => (focus ? machines.picture(focus)?.canvas || null : null),
    wake: machines.wake,
    pause: machines.pause,
    /** Starts the console at hand again with another engine. */
    tryCore(core?: string) {
      const game = focus ? items.get(focus)?.thing.game : null
      if (focus && game && !machines.player(focus)?.friend)
        machines.start(
          focus,
          game,
          core || host.engineFor(game.uuid) || undefined,
          host.gunFor(game),
        )
    },
    /** The screen a light gun is aimed at. */
    gunScreen() {
      const item = focus ? items.get(focus) : undefined
      const screen = item && (item.thing.kind === 'console' ? tvOf(item) : item)?.screen
      return screen
        ? {
            mesh: screen.mesh,
            fit: screen.material.uniforms.fit.value as THREE.Vector2,
            curved: item?.thing.kind === 'console' && tvOf(item)?.thing.kind === 'tube_tv',
          }
        : null
    },
    /** Where to stand to play, and how to look; null for something in the hand. */
    placeFor(id: string): (Spot & { pitch: number; width: number; away: number }) | null {
      const item = items.get(id)
      const tv = item && item.thing.kind === 'console' ? tvOf(item) : null
      if (!tv?.screen) return null
      const { at, width } = tv.screen.at
      const middle = tv.place.localToWorld(new THREE.Vector3(...at)).sub(root.position)
      const yaw = yawOf(tv.thing.turn)
      const away = Math.min(4.6, width * 0.9 + 0.45)
      const reach = (value: number, most: number) => Math.max(-most, Math.min(most, value))
      return {
        x: reach(middle.x + Math.sin(yaw) * away, 4.9),
        z: reach(middle.z + Math.cos(yaw) * away, options.depth / 2 - 0.3),
        yaw,
        pitch: Math.atan2(middle.y - 1.62, away),
        width,
        away,
      }
    },
    /** Light from the screen that is played, in front of it. */
    glowAt(id: string) {
      const item = items.get(id)
      const tv = item && tvOf(item)
      if (!tv?.screen) return null
      const [x, y, z] = tv.screen.at.at
      return tv.place.localToWorld(new THREE.Vector3(x, y + 0.1, z + 0.4))
    },
    /** How bright the room is: dim once every lamp in it is off. */
    get light() {
      const lamps = list().filter(({ kind }) => kind === 'lamp')
      return !lamps.length || lamps.some(({ on }) => on) ? 1 : 0.3
    },
    /** What a ray may meet; a hand does not point at what it holds itself. */
    targets: (hand?: number) => {
      const mine = hand === undefined ? held : grips.get(hand)?.id
      return [
        ...[...items.values()]
          .filter(({ thing }) => thing.id !== mine || (held && reading?.id === held))
          .map(({ target }) => target),
        ...[...cables.values()].map(({ plug }) => plug),
      ]
    },
    /** The trigger, with something in that hand. True when it did something. */
    trigger(hand: number, aimed: boolean) {
      const grip = grips.get(hand)
      const thing = grip && items.get(grip.id)?.thing
      if (!grip || !thing) return false
      if (reading?.id === grip.id) void turnPage(1)
      else if (plays(thing) && thing.game) apply(grip.id, new THREE.Vector3(...thing.at), hand)
      else if (!aimed) letGo(hand)
      else return false
      return true
    },
    /** A click on what is not a thing: the floor or a wall. True when it did something. */
    ground(at: THREE.Vector3) {
      if (moving) place(moving, at)
      else if (wiring) wiring = null
      else if (held && focus !== held) {
        closeBook()
        lay(held, at)
      } else return false
      return true
    },
    unplug(id: string) {
      command('cable', id)
    },
    get arranging() {
      return Boolean(moving)
    },
    get holding() {
      return held
    },
    near: (pointer: THREE.Object3D) => Boolean(within(pointer)),
    /** The grip closes near something, or points at something small. True when it holds a thing. */
    grab(hand: number, pointer: THREE.Object3D, ray: THREE.Raycaster) {
      const had = grips.get(hand)
      if (had) {
        had.sticky = false
        return true
      }
      const close = within(pointer)
      if (close) {
        const { item, what } = close
        const { id } = item.thing
        const taken = what === 'game' ? eject(id) : what === 'box' ? fromShelf(id, close.index) : id
        if (taken) {
          pick(taken, hand, pointer, what === 'thing')
          return true
        }
      }
      const hit = ray.intersectObjects(this.targets(hand), false)[0]
      const id = hit?.object.userData.thing as string | undefined
      const thing = id ? items.get(id)?.thing : null
      if (!id || !thing || hit.distance > 4) return false
      if (thing.kind === 'shelf') {
        const item = items.get(id)!
        const inside = item.place.worldToLocal(local.copy(hit.point))
        const taken = fromShelf(id, shelfIndex(inside.x, inside.y))
        if (!taken) return false
        pick(taken, hand, pointer)
        return true
      }
      if (!carriable(thing)) return false
      pick(id, hand, pointer)
      return true
    },
    release(hand: number) {
      const grip = grips.get(hand)
      if (grip && !grip.sticky) {
        if (reading?.id === grip.id) closeBook()
        letGo(hand)
      }
    },
    view(): DenView {
      return {
        things: [...items.values()].map((item) => {
          const { thing } = item
          const player = machines.player(thing.id)
          return {
            id: thing.id,
            kind: thing.kind,
            platform: thing.platform || '',
            game: thing.game || null,
            tv: thing.tv || '',
            on: Boolean(thing.on),
            state: player?.state() || null,
            message: player?.message() || '',
            volume: thing.volume ?? 0.7,
            frozen: Boolean(thing.frozen),
            open: Boolean(thing.open),
            color: thing.color || '',
            page: (thing.page || 0) + 1,
            pages: item.shelf ? shelves.get(shelfKey(item))?.pages || 1 : 1,
          }
        }),
        focus: focus || '',
        held: held || '',
        chosen,
        wiring: wiring || '',
        moving: moving || '',
        book: reading?.book
          ? { title: reading.book.title, page: reading.page + 1, pages: reading.book.pages }
          : null,
        note,
        canUndo: undo.length > 0,
      }
    },
    dispose() {
      if (disposed) return
      if (changedAt) host.onChange(plain())
      disposed = true
      closeBook()
      machines.clear()
      for (const id of [...cables.keys()]) dropCable(id)
      for (const item of items.values()) item.dispose()
      items.clear()
      physics.dispose()
      if (sheet) {
        sheet.mesh.geometry.dispose()
        sheet.texture.dispose()
        ;(sheet.mesh.material as THREE.Material).dispose()
      }
      plugGeometry.dispose()
      for (const material of [shared.body, shared.unseen, cableMaterial, plugMaterial])
        material.dispose()
    },
  }
}
export type Den = ReturnType<typeof createDen>
