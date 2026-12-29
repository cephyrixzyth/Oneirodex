import * as THREE from 'three'
import { arcadeFileUrl, type ArcadeGame, type ArcadeThing } from '../../api/arcade'
import { canvasTexture, type Drawing } from '../cabinetArt'
import { screenMaterial, setPicture } from '../cabinetMaterials'
import { loadPicture } from '../cabinetRoom'
import { disposeTree } from '../hall'
import { copyModel, disposeCopy, loadModel } from '../modelFiles'
import { neonText } from './extraModels'
import {
  boxesGeometry,
  drawLabel,
  drawSpines,
  labelPlace,
  lidGeometry,
  SCREENS,
  slotOf,
  thingGeometry,
  type ScreenPlace,
} from './models'
import { MODEL_SIZES, plays, sizeOf, SHELF_GAMES } from './things'

/** A curved piece of glass, for tubes. */
function screenShape({ width, height, curved }: ScreenPlace) {
  const shape = new THREE.PlaneGeometry(width, height, curved ? 12 : 1, curved ? 9 : 1)
  if (curved) {
    const at = shape.getAttribute('position')
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i) / (width / 2)
      const y = at.getY(i) / (height / 2)
      at.setZ(i, 0.018 * (1 - (x * x + y * y) / 2))
    }
  }
  return shape
}

export interface Item {
  thing: ArcadeThing
  place: THREE.Group
  target: THREE.Mesh
  lid: THREE.Object3D | null
  opened: number
  led: THREE.Mesh | null
  /** The cartridge that sticks out of a console. */
  inside: THREE.Mesh | null
  screen: {
    at: ScreenPlace
    mesh: THREE.Mesh
    material: THREE.ShaderMaterial
    idle: Drawing
    text: string
  } | null
  glow: THREE.MeshBasicMaterial | null
  shelf: { games: ArcadeGame[]; boxes: THREE.Mesh | null; spines: Drawing | null } | null
  label: Drawing | null
  dispose(): void
}
export interface Shared {
  body: THREE.Material
  unseen: THREE.Material
  /** What is outside the windows. */
  view: THREE.Material
  /** A model has arrived and says how large it is. */
  measured: (id: string) => void
}

const LED_AT: Partial<Record<ArcadeThing['kind'], [number, number, number]>> = {
  console: [-0.1, 0.045, 0.136],
  handheld: [-0.052, 0.026, -0.036],
  vcr: [0.17, 0.045, 0.141],
  boombox: [0.21, 0.235, 0.071],
  drums: [0.19, 0.09, -0.13],
}
export const LED = { off: new THREE.Color('#3a0d10'), on: new THREE.Color('#5dff7a') }

/** What a thing looks like in the room. Nothing of it decides anything. */
export function createItem(root: THREE.Object3D, thing: ArcadeThing, shared: Shared): Item {
  const place = new THREE.Group()
  place.position.set(...thing.at)
  place.quaternion.set(...thing.turn)
  root.add(place)
  const scale = thing.size || 1
  const add = <T extends THREE.Object3D>(object: T) => {
    place.add(object)
    return object
  }
  let gone = false
  const body = add(new THREE.Mesh(thingGeometry(thing), shared.body))
  const [w, h, d] = sizeOf(thing)
  // A little larger than it is, so that small things are not hard to point at.
  // Furniture is pointed at where it really is: one looks over a couch.
  const more = Math.max(0, 0.05 - Math.min(w, h, d)) + 0.01
  const exact = ['couch', 'bed', 'table', 'lamp', 'plant', 'stool', 'rope', 'guitar'].includes(
    thing.kind,
  )
  const target = add(
    new THREE.Mesh(
      exact ? body.geometry : new THREE.BoxGeometry(w + more, h + more, d + more),
      shared.unseen,
    ),
  )
  if (!exact) target.position.y = h / 2
  target.visible = false
  target.userData.thing = thing.id

  const item: Item = {
    thing,
    place,
    target,
    lid: null,
    opened: 0,
    led: null,
    inside: null,
    screen: null,
    glow: null,
    shelf: thing.kind === 'shelf' ? { games: [], boxes: null, spines: null } : null,
    label: null,
    dispose() {
      gone = true
      item.label?.texture.dispose()
      item.screen?.idle.texture.dispose()
      item.shelf?.spines?.texture.dispose()
      if (own) disposeCopy(own)
      // The shared materials belong to the den, so they must outlive this thing.
      const mine: THREE.Mesh[] = []
      place.traverse((part) => {
        if (
          part instanceof THREE.Mesh &&
          (part.material === shared.body || part.material === shared.view || part === target)
        )
          mine.push(part)
      })
      mine.forEach((part) => {
        part.geometry.dispose()
        part.removeFromParent()
      })
      disposeTree(place)
    },
  }

  let own: THREE.Object3D | null = null
  if (thing.kind === 'model' && thing.file) {
    const { file } = thing
    void loadModel(file).then(
      (loaded) => {
        if (gone) return
        const across = loaded.box.getSize(new THREE.Vector3())
        const most = Math.max(across.x, across.y, across.z) || 1
        // Models are in metres; one that is a building or a speck gets a sensible size.
        const fit = (most > 3.5 || most < 0.08 ? 1 / most : 1) * scale
        const known = MODEL_SIZES.has(file)
        MODEL_SIZES.set(file, across.multiplyScalar(fit / scale).toArray())
        own = copyModel(loaded)
        const middle = loaded.box.getCenter(new THREE.Vector3())
        own.scale.multiplyScalar(fit)
        own.position.set(-middle.x * fit, -loaded.box.min.y * fit, -middle.z * fit)
        place.add(own)
        body.visible = false
        if (!known) shared.measured(thing.id)
      },
      () => {},
    )
  }
  if (thing.kind === 'neon') {
    const ink = thing.color || '#ff3fa4'
    const sign = add(
      new THREE.Mesh(
        new THREE.PlaneGeometry(1.38 * scale, 0.4 * scale),
        new THREE.MeshBasicMaterial({
          map: neonText(thing.text || 'Open', ink),
          transparent: true,
          depthWrite: false,
        }),
      ),
    )
    sign.position.set(0, 0.21 * scale, 0.012)
  }
  if (thing.kind === 'window') {
    const pane = add(new THREE.Mesh(new THREE.PlaneGeometry(1.6 * scale, 1.2 * scale), shared.view))
    pane.position.set(0, 0.65 * scale, -0.012)
  }

  const label = labelPlace(thing)
  if (label) {
    const drawing = canvasTexture(256, Math.round((256 * label.height) / label.width))
    const mesh = add(
      new THREE.Mesh(
        new THREE.PlaneGeometry(label.width * scale, label.height * scale),
        new THREE.MeshStandardMaterial({ map: drawing.texture, roughness: 0.5 }),
      ),
    )
    mesh.position.set(label.at[0] * scale, label.at[1] * scale, label.at[2] * scale)
    mesh.rotation.x = label.tilt
    item.label = drawing
    drawLabel(drawing, thing.game, undefined, thing.title)
    // The file of a tape is its film.
    const url =
      thing.kind === 'tape' || thing.kind === 'cassette'
        ? null
        : thing.file
          ? arcadeFileUrl(thing.file)
          : thing.game?.cover_url
    if (url)
      void loadPicture(url).then((picture) => {
        if (picture && !gone) drawLabel(drawing, thing.game, picture)
      })
  }
  const at = SCREENS[thing.kind]
  if (at) {
    const own: ScreenPlace = {
      ...at,
      width: at.width * scale,
      height: at.height * scale,
      at: [at.at[0] * scale, at.at[1] * scale, at.at[2] * scale],
    }
    const idle = canvasTexture(400, Math.round((400 * at.height) / at.width))
    const material = screenMaterial(idle.texture)
    setPicture(
      material,
      ({ tube_tv: 'tube', cinema: 'projector', handheld: 'lcd' } as const)[
        thing.kind as 'cinema'
      ] || 'clean',
    )
    const mesh = add(new THREE.Mesh(screenShape(own), material))
    mesh.position.set(...own.at)
    mesh.rotation.x = own.tilt
    item.screen = { at: own, mesh, material, idle, text: '-' }
  }
  const light = LED_AT[thing.kind]
  if (light) {
    const led = add(
      new THREE.Mesh(
        new THREE.SphereGeometry(thing.kind === 'handheld' ? 0.0025 : 0.005, 8, 6),
        new THREE.MeshBasicMaterial({ color: LED.off }),
      ),
    )
    led.position.set(...light)
    item.led = led
    const cover = lidGeometry(thing)
    if (cover) {
      const hinge = add(new THREE.Group())
      hinge.position.set(...cover.hinge)
      hinge.add(new THREE.Mesh(cover.geometry, shared.body))
      item.lid = hinge
      item.opened = cover.opened
    }
  }
  if (thing.kind === 'lamp') {
    item.glow = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd9a0') })
    const shade = add(
      new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.18, 0.26, 24, 1, true), item.glow),
    )
    item.glow.side = THREE.DoubleSide
    shade.position.y = 1.36
  }
  return item
}

/** Shows or hides the cartridge that is in a console. */
export function showInside(item: Item, body: THREE.Material) {
  const { game, file } = item.thing
  const slot = slotOf(item.thing)
  item.inside?.geometry.dispose()
  item.inside?.removeFromParent()
  item.inside = null
  if (!game || !slot.shown || !plays(item.thing)) return
  const mesh = new THREE.Mesh(
    thingGeometry({ ...item.thing, kind: 'media', color: undefined, file, size: undefined }),
    body,
  )
  mesh.position.set(...slot.at)
  mesh.rotation.set(...slot.tilt)
  item.place.add(mesh)
  item.inside = mesh
}

/** Fills a shelf; `out` are the games that lie about somewhere already. */
export function fillShelf(item: Item, games: ArcadeGame[], out: Set<string>) {
  const { shelf } = item
  if (!shelf) return
  if (shelf.games !== games) {
    shelf.spines?.texture.dispose()
    shelf.spines = drawSpines(games)
    shelf.games = games
  }
  const material = shelf.boxes?.material as THREE.MeshStandardMaterial | undefined
  shelf.boxes?.geometry.dispose()
  shelf.boxes?.removeFromParent()
  material?.dispose()
  shelf.boxes = null
  const geometry = boxesGeometry(games.slice(0, SHELF_GAMES).map(({ uuid }) => !out.has(uuid)))
  if (!geometry || !shelf.spines) return
  shelf.boxes = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ map: shelf.spines.texture, roughness: 0.5 }),
  )
  item.place.add(shelf.boxes)
}

/** What a TV says while nothing plays on it. */
export function drawQuiet(item: Item, text: string) {
  const { screen } = item
  if (!screen || screen.text === text) return
  screen.text = text
  const { context, texture, canvas } = screen.idle
  if (!context) return
  context.fillStyle = '#05070f'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#7fa4ff'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.font = '700 44px ui-monospace, monospace'
  text
    .split('\n')
    .forEach((line, i, all) =>
      context.fillText(
        line,
        canvas.width / 2,
        canvas.height / 2 + (i - (all.length - 1) / 2) * 54,
        canvas.width - 30,
      ),
    )
  texture.needsUpdate = true
}

/** Puts a running picture, or the quiet one, on a screen. */
export function showOn(item: Item, picture: { texture: THREE.Texture; aspect: number } | null) {
  const { screen } = item
  if (!screen) return
  const { map, fit, lines } = screen.material.uniforms
  const texture = picture?.texture || screen.idle.texture
  if (map.value === texture) return
  map.value = texture
  lines.value = 240
  const shape = screen.at.width / screen.at.height
  const aspect = picture?.aspect || shape
  if (aspect < shape) fit.value.set(aspect / shape, 1)
  else fit.value.set(1, shape / aspect)
}
