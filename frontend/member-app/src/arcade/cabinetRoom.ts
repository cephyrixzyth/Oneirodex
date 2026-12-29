import * as THREE from 'three'
import type { ArcadeCabinet, ArcadeGame, Panel, Shape } from '../api/arcade'
import { arcadeFileUrl } from '../api/arcade'
import {
  canvasTexture,
  drawBezel,
  drawIdle,
  drawMarquee,
  drawSide,
  type Drawing,
} from './cabinetArt'
import { cabinetLook, gameHue, type CabinetLook } from './cabinetLook'
import { marqueeMaterial, screenMaterial, setMarquee, setPicture } from './cabinetMaterials'
import {
  bodyGeometry,
  lampGeometry,
  panelGeometry,
  screenGeometry,
  SHAPE_INFO,
  sideGeometry,
  type ShapeInfo,
} from './cabinetShapes'
import { wearModel } from './cabinetModel'
import { buildLift, buildShell, disposeTree, type ShellPlan } from './hall'
import { blocks, type Block, type Spot } from './layout'

export interface Face {
  index: number
  spot: Spot
  cabinet: ArcadeCabinet
  look: CabinetLook
  info: ShapeInfo
  /** Which of its games is on. */
  choice: number
  game: ArcadeGame | null
  place: THREE.Group
  screen: THREE.Mesh
  material: THREE.ShaderMaterial
  marquee: THREE.ShaderMaterial
  idle: Drawing
  sign: Drawing
  side: Drawing
  bezel: Drawing | null
  target: THREE.Mesh
  /** The picture on its screen while nobody plays: a cover, then pictures of the game. */
  picture?: HTMLImageElement
  prompt: string
  redraw(prompt: string, force?: boolean): void
  /** Shows what is drawn for a quiet machine. */
  rest(): void
  /** Shows a picture of this shape; `lines` is its height in lines. */
  show(texture: THREE.Texture, aspect: number, lines: number): void
}

const pictures = new Map<string, Promise<HTMLImageElement | undefined>>()
/** Covers from elsewhere may only be drawn when their server allows it. */
export function loadPicture(url: string) {
  let wanted = pictures.get(url)
  if (!wanted) {
    if (pictures.size > 300) pictures.clear()
    wanted = new Promise((resolve) => {
      const image = new Image()
      image.crossOrigin = 'anonymous'
      image.onload = () => resolve(image)
      image.onerror = () => resolve(undefined)
      image.src = url
    })
    pictures.set(url, wanted)
  }
  return wanted
}

/** Own models that could not be opened: those cabinets are drawn as usual. */
const broken = new Set<number>()

const FINISH = {
  painted: { roughness: 0.36, metalness: 0.05 },
  wood: { roughness: 0.62, metalness: 0 },
  metal: { roughness: 0.24, metalness: 0.7 },
  worn: { roughness: 0.75, metalness: 0.05 },
}

/** One room of a floor with everything in it; -1 is the lobby. */
export function createCabinetRoom(
  scene: THREE.Object3D,
  options: {
    index: number
    /** Where its middle is on the floor. */
    offset: number
    spots: Spot[]
    board: Spot
    shell: ShellPlan | null
    glass: boolean
  },
) {
  const { index: roomIndex, spots, offset, board } = options
  const group = new THREE.Group()
  group.position.z = offset
  scene.add(group)
  const shell = options.shell && buildShell(group, options.shell)
  const lift = options.shell?.lobby ? buildLift(group, options.shell.look) : null
  let stands: THREE.Group | null = null
  let faces: (Face | null)[] = spots.map(() => null)
  let queue: (() => void)[] = []
  let disposed = false
  let solid: Block[] = []
  let revision = 0
  measure()

  function measure() {
    solid = blocks(spots, {
      offset,
      board,
      stands: faces.map(Boolean),
      widths: faces.map((face) => face?.info.width || 0),
    })
  }

  function clear() {
    queue = []
    for (const face of faces) {
      if (!face) continue
      for (const drawing of [face.idle, face.sign, face.side, face.bezel])
        drawing?.texture.dispose()
    }
    if (stands) disposeTree(stands)
    stands = null
  }

  function setCabinets(cabinets: ArcadeCabinet[]) {
    const kept = new Map(faces.map((face) => [face?.cabinet.games[0]?.uuid, face?.choice || 0]))
    clear()
    revision++
    const mine = revision
    stands = new THREE.Group()
    group.add(stands)
    const off = new THREE.MeshBasicMaterial({ color: new THREE.Color('#05060a') })
    const shared = {
      body: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.55,
        metalness: 0.15,
      }),
      lamp: new THREE.MeshBasicMaterial({ vertexColors: true }),
      glass: new THREE.MeshStandardMaterial({
        color: new THREE.Color('#ffffff'),
        roughness: 0.06,
        metalness: 0,
        transparent: true,
        opacity: 0.045,
        depthWrite: false,
      }),
      scratched: new THREE.MeshStandardMaterial({
        map: scratches(),
        roughness: 0.3,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    }
    const shapes = new Map<Shape, { side: THREE.BufferGeometry; screen: THREE.BufferGeometry }>()
    const geometry = (shape: Shape) => {
      let made = shapes.get(shape)
      if (!made) {
        made = { side: sideGeometry(shape), screen: screenGeometry(shape) }
        shapes.set(shape, made)
      }
      return made
    }
    const instances = new Map<
      string,
      { make: () => THREE.BufferGeometry; material: THREE.Material; at: THREE.Matrix4[] }
    >()
    const instance = (
      key: string,
      make: () => THREE.BufferGeometry,
      material: THREE.Material,
      at: THREE.Matrix4,
    ) => {
      const entry = instances.get(key) || { make, material, at: [] }
      entry.at.push(at)
      instances.set(key, entry)
    }

    faces = spots.map(() => null)
    for (const cabinet of cabinets) {
      const spot = spots[cabinet.spot]
      if (!spot || faces[cabinet.spot]) continue
      const face = makeFace(cabinet, spot, geometry, off)
      faces[cabinet.spot] = face
      stands.add(face.place)
      const { matrix } = face.place
      const { shape, panel, glass } = face.look
      const { info } = face
      if (cabinet.model && !broken.has(cabinet.model)) {
        const { model } = cabinet
        void wearModel(face, cabinet, () => !disposed && mine === revision).then(
          (worn) => {
            if (!worn) return
            measure()
            face.redraw(face.prompt, true)
          },
          () => {
            broken.add(model)
            if (!disposed && mine === revision) setCabinets(cabinets)
          },
        )
        continue
      }
      instance(`body ${shape}`, () => bodyGeometry(shape), shared.body, matrix)
      instance(
        `panel ${panel}`,
        () => panelGeometry(panel as Panel),
        shared.body,
        matrix
          .clone()
          .multiply(new THREE.Matrix4().makeTranslation(0, info.deck.y, info.deck.z))
          .multiply(new THREE.Matrix4().makeRotationX(info.deck.tilt)),
      )
      instance(
        'lamps',
        lampGeometry,
        shared.lamp,
        matrix.clone().multiply(new THREE.Matrix4().makeTranslation(info.slot)),
      )
      if (options.glass && glass !== 'none' && !info.screen.fold)
        instance(
          `glass ${shape} ${glass}`,
          () =>
            new THREE.PlaneGeometry(
              (info.bezel || info.screen).width - 0.01,
              (info.bezel || info.screen).height - 0.01,
            ),
          glass === 'scratched' ? shared.scratched : shared.glass,
          matrix
            .clone()
            .multiply(
              new THREE.Matrix4().makeTranslation(0, info.screen.y + 0.004, info.screen.z + 0.012),
            )
            .multiply(new THREE.Matrix4().makeRotationX(info.screen.tilt)),
        )
    }
    for (const { make, material, at } of instances.values()) {
      const mesh = new THREE.InstancedMesh(make(), material, at.length)
      at.forEach((matrix, i) => mesh.setMatrixAt(i, matrix))
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
      stands.add(mesh)
    }
    // Drawing 24 cabinets at once would stop a headset for a moment, so they take turns.
    faces.forEach((face) => face && queue.push(() => dress(face, mine)))
    faces.forEach((face) => {
      if (!face) return
      const choice = kept.get(face.cabinet.games[0]?.uuid) || 0
      if (choice && choice < face.cabinet.games.length) choose(face, choice)
    })
    measure()
  }

  function makeFace(
    cabinet: ArcadeCabinet,
    spot: Spot,
    geometry: (shape: Shape) => { side: THREE.BufferGeometry; screen: THREE.BufferGeometry },
    off: THREE.Material,
  ): Face {
    const look = cabinetLook(cabinet)
    const info = SHAPE_INFO[look.shape]
    const shapes = geometry(look.shape)
    // Somebody's own model brings its sides and its sign along.
    const drawn = !cabinet.model || broken.has(cabinet.model)
    const place = new THREE.Group()
    place.position.set(spot.x, 0, spot.z)
    place.rotation.y = spot.yaw
    place.updateMatrix()
    const idle = canvasTexture(400, info.screen.height > info.screen.width ? 533 : 300)
    const sign = canvasTexture(512, 148)
    const side = canvasTexture(256, 512)
    const bezel = info.bezel
      ? canvasTexture(320, Math.round((320 * info.bezel.height) / info.bezel.width))
      : null
    const hang = (mesh: THREE.Mesh, y: number, z: number, tilt: number) => {
      mesh.position.set(0, y, z)
      mesh.rotation.x = tilt
      place.add(mesh)
      return mesh
    }
    const material = screenMaterial(idle.texture)
    setPicture(material, look.picture)
    const { screen: at } = info
    const screen = hang(new THREE.Mesh(shapes.screen, material), at.y, at.z, at.tilt)
    if (bezel && info.bezel && drawn) {
      const flat = look.shape === 'cocktail'
      hang(
        new THREE.Mesh(
          new THREE.PlaneGeometry(info.bezel.width, info.bezel.height),
          new THREE.MeshBasicMaterial({ map: bezel.texture }),
        ),
        at.y - (flat ? 0.003 : 0.001),
        flat ? 0 : at.z - 0.004,
        at.tilt,
      )
    }
    const marquee = marqueeMaterial(sign.texture, gameHue(cabinet.games[0]?.name || '') * 7)
    setMarquee(marquee, look.marquee)
    hang(
      new THREE.Mesh(new THREE.PlaneGeometry(info.marquee.width, info.marquee.height), marquee),
      info.marquee.y,
      info.marquee.z,
      info.marquee.tilt,
    ).visible = drawn
    if (drawn)
      place.add(
        new THREE.Mesh(
          shapes.side,
          new THREE.MeshStandardMaterial({ map: side.texture, ...FINISH[look.finish] }),
        ),
      )
    // Something easy to point at: the whole cabinet.
    const target = new THREE.Mesh(
      new THREE.BoxGeometry(info.width, look.shape === 'cocktail' ? 0.9 : 2, 0.92),
      off,
    )
    target.position.y = look.shape === 'cocktail' ? 0.45 : 1
    target.visible = false
    target.userData.cabinet = cabinet.spot
    target.userData.room = roomIndex
    place.add(target)
    const face: Face = {
      index: cabinet.spot,
      spot,
      cabinet,
      look,
      info,
      choice: 0,
      game: cabinet.games[0] || null,
      place,
      screen,
      material,
      marquee,
      idle,
      sign,
      side,
      bezel,
      target,
      prompt: '',
      redraw(prompt, force = false) {
        if (!face.game || !idle.context || (!force && prompt === face.prompt)) return
        face.prompt = prompt
        const { games } = face.cabinet
        drawIdle(
          idle.context,
          {
            title: face.game.name,
            prompt,
            note: games.length > 1 ? `Game ${face.choice + 1} of ${games.length}` : undefined,
          },
          gameHue(face.game.name),
          face.picture,
        )
        idle.texture.needsUpdate = true
      },
      rest() {
        material.uniforms.map.value = idle.texture
        material.uniforms.fit.value.set(1, 1)
        material.uniforms.lines.value = 240
      },
      show(texture, aspect, lines) {
        const { info } = face
        material.uniforms.map.value = texture
        material.uniforms.lines.value = Math.min(480, Math.max(144, lines))
        const shape = info.screen.width / info.screen.height
        // Curved and folded screens are filled: that is what they are for.
        if (info.screen.fold) material.uniforms.fit.value.set(1, 1)
        else if (aspect < shape) material.uniforms.fit.value.set(aspect / shape, 1)
        else material.uniforms.fit.value.set(1, shape / aspect)
      },
    }
    return face
  }

  const file = (id?: number) => (id ? loadPicture(arcadeFileUrl(id)) : Promise.resolve(undefined))
  function drawName(face: Face, art?: HTMLImageElement) {
    if (!face.game || !face.sign.context) return
    drawMarquee(
      face.sign.context,
      {
        name: face.game.name,
        color: face.look.color,
        color2: face.look.color2,
        number: face.cabinet.number,
      },
      art,
    )
    face.sign.texture.needsUpdate = true
  }
  /** Paints a cabinet, and paints it again when its pictures have arrived. */
  function dress(face: Face, mine: number) {
    const { cabinet, look } = face
    const paintSide = (art?: HTMLImageElement) => {
      if (!face.side.context) return
      const name = cabinet.games[0]?.name || ''
      drawSide(face.side.context, { ...look, name, seed: gameHue(name) * 131 + 7 }, art)
      face.side.texture.needsUpdate = true
    }
    const paintBezel = (art?: HTMLImageElement) => {
      if (!face.bezel?.context) return
      drawBezel(face.bezel.context, look, art)
      face.bezel.texture.needsUpdate = true
    }
    paintSide()
    paintBezel()
    drawName(face)
    face.redraw(face.prompt, true)
    const later = (
      picture: Promise<HTMLImageElement | undefined>,
      use: (art: HTMLImageElement) => void,
    ) =>
      void picture.then((art) => {
        if (art && !disposed && mine === revision) queue.push(() => mine === revision && use(art))
      })
    later(file(cabinet.side), paintSide)
    later(file(cabinet.bezel), paintBezel)
    later(file(cabinet.marquee_art), (art) => drawName(face, art))
    cover(face, mine)
  }
  function cover(face: Face, mine = revision) {
    const { game } = face
    if (!game?.cover_url) return
    void loadPicture(game.cover_url).then((art) => {
      if (!art || disposed || mine !== revision || face.game !== game) return
      face.picture = art
      queue.push(() => face.redraw(face.prompt, true))
    })
  }
  function choose(face: Face, choice: number) {
    const { games } = face.cabinet
    face.choice = ((choice % games.length) + games.length) % games.length
    face.game = games[face.choice]
    face.picture = undefined
    if (!face.cabinet.marquee_art) drawName(face)
    face.redraw(face.prompt, true)
    cover(face)
  }

  return {
    index: roomIndex,
    offset,
    group,
    spots,
    board,
    floor: shell?.floor || null,
    veil: shell?.veil || null,
    lift,
    get faces() {
      return faces
    },
    get solid() {
      return solid
    },
    setCabinets,
    choose,
    /** Paints what is waiting, a little each frame, and lets the lamps burn. */
    tick(time: number) {
      for (let i = 0; i < 2; i++) queue.shift()?.()
      const seconds = (time / 1000) % 3600
      for (const face of faces) {
        if (!face) continue
        face.marquee.uniforms.time.value = seconds
        face.material.uniforms.time.value = seconds % 10
      }
    },
    dispose() {
      disposed = true
      revision++
      clear()
      disposeTree(group)
    },
  }
}
export type CabinetRoom = ReturnType<typeof createCabinetRoom>

function scratches() {
  const { context, texture } = canvasTexture(256, 192)
  if (context) {
    context.lineWidth = 1
    let seed = 99
    const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let i = 0; i < 60; i++) {
      const x = next() * 256
      const y = next() * 192
      context.strokeStyle = `rgb(255 255 255 / ${0.1 + next() * 0.35})`
      context.beginPath()
      context.moveTo(x, y)
      context.lineTo(x + (next() - 0.5) * 60, y + (next() - 0.5) * 40)
      context.stroke()
    }
  }
  return texture
}
