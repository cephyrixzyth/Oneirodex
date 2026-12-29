import * as THREE from 'three'
import { canvasTexture, dice, fitFont } from './cabinetArt'
import { fuse } from './kit'
import { DOOR, HALL, LIFT, WALL, type Spot } from './layout'
import type { RoomLook } from './looks'

function carpet(look: RoomLook) {
  const { context, texture } = canvasTexture(512, 512)
  if (context) {
    context.fillStyle = look.carpet
    context.fillRect(0, 0, 512, 512)
    const next = dice(7)
    const pick = (i: number) => look.shapes[i % look.shapes.length]
    /** Draws nine times, one tile apart, so the pattern has no edges. */
    const tiled = (x: number, y: number, turn: number, draw: () => void) => {
      for (const dx of [-512, 0, 512])
        for (const dy of [-512, 0, 512]) {
          context.save()
          context.translate(x + dx, y + dy)
          context.rotate(turn)
          context.beginPath()
          draw()
          context.restore()
        }
    }
    if (look.carpetKind === 'stars')
      for (let i = 0; i < 260; i++) {
        context.fillStyle = pick(i)
        context.globalAlpha = 0.25 + next() * 0.75
        context.fillRect(next() * 512, next() * 512, 1 + next() * 2.5, 1 + next() * 2.5)
      }
    else if (look.carpetKind === 'tiles')
      for (let row = 0; row < 8; row++)
        for (let column = 0; column < 8; column++) {
          context.fillStyle = pick(row + column)
          context.globalAlpha = 0.5
          context.save()
          context.translate(column * 64 + 32, row * 64 + 32)
          context.rotate(Math.PI / 4)
          const size = (row + column) % 2 ? 26 : 12
          context.fillRect(-size / 2, -size / 2, size, size)
          context.restore()
        }
    else if (look.carpetKind === 'waves')
      for (let row = 0; row < 16; row++) {
        context.strokeStyle = pick(row)
        context.globalAlpha = 0.6
        context.lineWidth = 4 + (row % 3) * 3
        context.beginPath()
        for (let x = 0; x <= 512; x += 8)
          context.lineTo(x, row * 32 + 16 + Math.sin((x / 512) * Math.PI * 4 + row) * 11)
        context.stroke()
      }
    else
      for (let i = 0; i < 46; i++) {
        const size = 14 + next() * 26
        const kind = Math.floor(next() * 4)
        context.strokeStyle = context.fillStyle = pick(i)
        context.lineWidth = 5
        tiled(next() * 512, next() * 512, next() * Math.PI, () => {
          if (kind === 0) context.arc(0, 0, size / 2, 0, Math.PI * 1.4)
          else if (kind === 1) {
            context.moveTo(-size, 0)
            for (let step = 1; step <= 4; step++)
              context.lineTo(-size + (step * size) / 2, step % 2 ? -size / 3 : size / 3)
          } else if (kind === 2) {
            context.moveTo(0, -size / 2)
            context.lineTo(size / 2, size / 2)
            context.lineTo(-size / 2, size / 2)
            context.closePath()
          } else context.arc(0, 0, size / 7, 0, Math.PI * 2)
          if (kind === 3) context.fill()
          else context.stroke()
        })
      }
  }
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 8
  return texture
}

function neonSign(text: string, color: string) {
  const { context, texture } = canvasTexture(1024, 256)
  if (context) {
    fitFont(context, text, 940, 170, 60, '900 italic')
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.lineJoin = 'round'
    context.shadowColor = color
    context.shadowBlur = 40
    context.strokeStyle = color
    context.lineWidth = 14
    context.strokeText(text, 512, 132, 960)
    context.shadowBlur = 0
    context.strokeStyle = '#fff'
    context.lineWidth = 4
    context.strokeText(text, 512, 132, 960)
  }
  return texture
}

export interface ShellPlan {
  depth: number
  look: RoomLook
  /** What the signs over the doors say; null for a wall without a door. */
  ahead: string | null
  behind: string | null
  lobby?: boolean
  /** Own pictures for the walls, the floor and the ceiling. */
  paper?: Partial<Record<'wall' | 'floor' | 'ceiling', string>>
}

/** Walls, floor, ceiling and neon. Drawn from code: no pictures or models to download. */
export function buildShell(root: THREE.Object3D, plan: ShellPlan) {
  const { width, height } = HALL
  const { depth, look } = plan
  const add = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    root.add(mesh)
    return mesh
  }
  const paint = (color: string, roughness: number) =>
    new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness })
  /** A picture somebody chose, repeated like wallpaper; until it is there the paint shows. */
  const paper = (
    url: string | undefined,
    material: THREE.MeshStandardMaterial,
    /** How many metres the picture coordinates of the surface go up to. */
    metres: { w: number; h: number },
  ) => {
    if (!url) return
    let gone = false
    material.addEventListener('dispose', () => (gone = true))
    new THREE.TextureLoader().load(url, (texture) => {
      if (gone) {
        texture.dispose()
        return
      }
      texture.colorSpace = THREE.SRGBColorSpace
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping
      const { width: across, height: up } = texture.image as { width: number; height: number }
      texture.repeat.set(metres.w / 1.8, metres.h / ((1.8 * up) / across))
      texture.anisotropy = 8
      material.map?.dispose()
      material.map = texture
      material.color.set('#fff')
      material.needsUpdate = true
    })
  }
  const pattern = carpet(look)
  pattern.repeat.set(width / 2.6, depth / 2.6)
  const ground = new THREE.MeshStandardMaterial({ map: pattern, roughness: 0.95 })
  const floor = add(new THREE.PlaneGeometry(width, depth), ground, 0, 0, 0)
  floor.rotation.x = -Math.PI / 2
  const top = paint(look.ceiling, 0.9)
  const ceiling = add(new THREE.PlaneGeometry(width, depth), top, 0, height, 0)
  ceiling.rotation.x = Math.PI / 2
  const wall = paint(look.wall, 0.85)
  /** The short walls are cut out around the doors, so their pictures count in metres. */
  const cut = paint(look.wall, 0.85)
  paper(plan.paper?.wall, wall, { w: depth, h: height })
  paper(plan.paper?.wall, cut, { w: 1, h: 1 })
  paper(plan.paper?.floor, ground, { w: width, h: depth })
  paper(plan.paper?.ceiling, top, { w: width, h: depth })
  const long = new THREE.PlaneGeometry(depth, height)
  add(long, wall, -width / 2, height / 2, 0).rotation.y = Math.PI / 2
  add(long, wall, width / 2, height / 2, 0).rotation.y = -Math.PI / 2
  const end = (door: boolean) => {
    const shape = new THREE.Shape()
    shape.moveTo(-width / 2, 0)
    if (door) {
      shape.lineTo(-DOOR.width / 2, 0)
      shape.lineTo(-DOOR.width / 2, DOOR.height)
      shape.lineTo(DOOR.width / 2, DOOR.height)
      shape.lineTo(DOOR.width / 2, 0)
    }
    shape.lineTo(width / 2, 0)
    shape.lineTo(width / 2, height)
    shape.lineTo(-width / 2, height)
    return new THREE.ShapeGeometry(shape)
  }
  add(end(plan.ahead !== null), cut, 0, 0, -depth / 2)
  add(end(plan.behind !== null), cut, 0, 0, depth / 2).rotation.y = Math.PI

  const glow = (color: string, strength = 2.2) =>
    new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength) })
  const [first, second] = look.neon.map((color) => glow(color))
  /** Everything that shines, of any color: drawn as one. */
  const neon = new THREE.Group()
  const shine = (...[geometry, material, x, y, z]: Parameters<typeof add>) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    neon.add(mesh)
  }
  const strip = new THREE.BoxGeometry(0.05, 0.05, depth - 0.4)
  const lampGlow = glow(look.panels, 1.3)
  const panel = new THREE.BoxGeometry(1.5, 0.03, 0.14)
  for (const side of [-1, 1]) {
    shine(strip, side < 0 ? first : second, side * (width / 2 - 0.06), 2.55, 0)
    shine(strip, side < 0 ? second : first, side * (width / 2 - 0.06), 0.1, 0)
    // Lit panels in the ceiling over each aisle.
    for (let z = depth / 2 - 2.2; z > -depth / 2 + 1; z -= 3.4)
      shine(panel, lampGlow, side * 2.7, height - 0.03, z)
  }
  // The doors: a lit frame, the wall's thickness, and a sign with what is behind them.
  const post = new THREE.BoxGeometry(0.06, DOOR.height, 0.06)
  const lintel = new THREE.BoxGeometry(DOOR.width + 0.12, 0.06, 0.06)
  const doorway = (z: number, name: string, front: boolean) => {
    const material = front ? second : first
    for (const side of [-1, 1])
      shine(post, material, (side * (DOOR.width + 0.06)) / 2, DOOR.height / 2, z)
    shine(lintel, material, 0, DOOR.height + 0.03, z)
    const big = plan.lobby && !front
    const sign = add(
      new THREE.PlaneGeometry(big ? 4.4 : 3, big ? 1.1 : 0.75),
      new THREE.MeshBasicMaterial({
        map: neonSign(name, look.neon[front ? 1 : 0]),
        transparent: true,
        depthWrite: false,
      }),
      0,
      3.12,
      z + (front ? -0.05 : 0.05),
    )
    if (front) sign.rotation.y = Math.PI
  }
  let veil: THREE.Mesh | null = null
  if (plan.ahead !== null) {
    doorway(-depth / 2 + 0.02, plan.ahead, false)
    veil = add(
      new THREE.PlaneGeometry(DOOR.width, DOOR.height),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#000') }),
      0,
      DOOR.height / 2,
      -depth / 2 - 0.05,
    )
    veil.visible = false
  }
  if (plan.behind !== null) {
    doorway(depth / 2 - 0.02, plan.behind, true)
    const middle = depth / 2 + WALL / 2
    const jamb = new THREE.PlaneGeometry(WALL, DOOR.height)
    add(jamb, wall, -DOOR.width / 2, DOOR.height / 2, middle).rotation.y = Math.PI / 2
    add(jamb, wall, DOOR.width / 2, DOOR.height / 2, middle).rotation.y = -Math.PI / 2
    add(new THREE.PlaneGeometry(DOOR.width, WALL), wall, 0, DOOR.height, middle).rotation.x =
      Math.PI / 2
    add(new THREE.PlaneGeometry(DOOR.width, WALL), wall, 0, 0.001, middle).rotation.x = -Math.PI / 2
  }
  fuse(neon, { paint: true })
  root.add(neon)
  fuse(root, { keep: [floor] })
  return { floor, veil }
}

/** The lift in the lobby: two steel doors in a lit frame. */
export function buildLift(root: THREE.Object3D, look: RoomLook) {
  const lift = new THREE.Group()
  lift.position.set(LIFT.x + 0.03, 0, LIFT.z)
  lift.rotation.y = LIFT.yaw
  root.add(lift)
  const steel = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#9aa3b5'),
    roughness: 0.28,
    metalness: 0.85,
  })
  const leaf = new THREE.BoxGeometry(0.68, 2.2, 0.04)
  for (const side of [-1, 1]) {
    const door = new THREE.Mesh(leaf, steel)
    door.position.set(side * 0.345, 1.1, 0)
    lift.add(door)
  }
  const lit = new THREE.MeshBasicMaterial({
    color: new THREE.Color(look.neon[1]).multiplyScalar(2),
  })
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.3, 0.06), lit)
    post.position.set(side * 0.74, 1.15, 0.01)
    lift.add(post)
  }
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.2, 0.3),
    new THREE.MeshBasicMaterial({
      map: neonSign('LIFT', look.neon[1]),
      transparent: true,
      depthWrite: false,
    }),
  )
  sign.position.set(0, 2.42, 0.03)
  const target = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.3, 0.2), lit)
  target.position.y = 1.15
  target.visible = false
  lift.add(sign, target)
  return target
}

/** Frees everything drawn under `root`. Textures of materials go with them. */
export function disposeTree(root: THREE.Object3D) {
  root.traverse((item) => {
    if (!(item instanceof THREE.Mesh)) return
    item.geometry.dispose()
    for (const material of [item.material].flat() as (THREE.Material & {
      map?: THREE.Texture | null
    })[]) {
      material.map?.dispose()
      material.dispose()
    }
    if (item instanceof THREE.InstancedMesh) item.dispose()
  })
  root.removeFromParent()
}

export interface BoardButton {
  label: string
  action: string
  disabled?: boolean
}

/** The board: which rooms there are, what stands here, and the settings a headset needs. It comes along. */
export function buildBoard(root: THREE.Group) {
  const stand = new THREE.Group()
  root.add(stand)
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(1.36, 1.5, 0.06),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#262a3f'),
      roughness: 0.5,
      metalness: 0.3,
    }),
  )
  frame.position.set(0, 1.4, -0.04)
  const legs = new THREE.Mesh(
    new THREE.BoxGeometry(0.9, 0.66, 0.05),
    new THREE.MeshStandardMaterial({ color: new THREE.Color('#171927'), roughness: 0.7 }),
  )
  legs.position.set(0, 0.33, -0.04)
  stand.add(frame, legs)
  const { canvas, context, texture } = canvasTexture(896, 1024)
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(1.26, 1.44),
    new THREE.MeshBasicMaterial({ map: texture }),
  )
  face.position.set(0, 1.4, 0)
  face.userData.board = true
  stand.add(face)
  let areas: { top: number; bottom: number; left: number; right: number; action: string }[] = []
  return {
    face,
    putAt(spot: Spot, offset: number) {
      stand.position.set(spot.x, 0, offset + spot.z)
      stand.rotation.y = spot.yaw
    },
    draw(title: string, lines: string[], buttons: BoardButton[]) {
      areas = []
      if (!context) return
      context.fillStyle = '#0d1020'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.textAlign = 'left'
      context.textBaseline = 'alphabetic'
      context.fillStyle = '#ff8cca'
      context.font = '800 58px system-ui, sans-serif'
      context.fillText(title, 44, 84)
      context.fillStyle = '#dfe4f5'
      context.font = '500 30px system-ui, sans-serif'
      lines.forEach((line, i) => context.fillText(line, 44, 136 + i * 40, canvas.width - 88))
      const top = 150 + lines.length * 40
      const rows = Math.ceil(buttons.length / 2)
      const row = Math.min(108, (canvas.height - top - 30) / rows)
      buttons.forEach((button, i) => {
        const left = 44 + (i % 2) * 412
        const y = top + Math.floor(i / 2) * row
        context.fillStyle = button.disabled ? '#1a1e33' : '#2d3563'
        context.beginPath()
        context.roundRect(left, y, 396, row - 16, 16)
        context.fill()
        context.fillStyle = button.disabled ? '#727a99' : '#fff'
        context.font = '600 31px system-ui, sans-serif'
        context.textAlign = 'center'
        context.fillText(button.label, left + 198, y + (row - 16) / 2 + 11, 370)
        if (!button.disabled)
          areas.push({
            left,
            right: left + 396,
            top: y,
            bottom: y + row - 16,
            action: button.action,
          })
      })
      texture.needsUpdate = true
    },
    /** What is at this point of the board, from the picture coordinates of a ray hit. */
    actionAt(uv: { x: number; y: number }) {
      const x = uv.x * canvas.width
      const y = (1 - uv.y) * canvas.height
      return areas.find((a) => x >= a.left && x <= a.right && y >= a.top && y <= a.bottom)?.action
    },
  }
}
