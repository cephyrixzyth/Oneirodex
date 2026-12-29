import * as THREE from 'three'
import { BOARD, HALL } from './layout'
import { canvasTexture } from './cabinetMesh'

function carpet() {
  const { context, texture } = canvasTexture(512, 512)
  if (context) {
    context.fillStyle = '#12102a'
    context.fillRect(0, 0, 512, 512)
    // The same pattern each time, wrapped at the edges so it tiles.
    let seed = 7
    const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const colors = ['#e0409a', '#2fb7d8', '#f0b429', '#7c4dff', '#3ecf7a']
    for (let i = 0; i < 46; i++) {
      const x = next() * 512
      const y = next() * 512
      const size = 14 + next() * 26
      const turn = next() * Math.PI
      const kind = Math.floor(next() * 4)
      context.strokeStyle = context.fillStyle = colors[i % colors.length]
      context.lineWidth = 5
      for (const dx of [-512, 0, 512])
        for (const dy of [-512, 0, 512]) {
          context.save()
          context.translate(x + dx, y + dy)
          context.rotate(turn)
          context.beginPath()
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
          context.restore()
        }
    }
  }
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(HALL.width / 2.6, HALL.depth / 2.6)
  texture.anisotropy = 8
  return texture
}

function neonSign(text: string) {
  const { context, texture } = canvasTexture(1024, 256)
  if (context) {
    context.font = '900 italic 170px system-ui, sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.lineJoin = 'round'
    context.shadowColor = '#ff3fa4'
    context.shadowBlur = 40
    context.strokeStyle = '#ff5db4'
    context.lineWidth = 14
    context.strokeText(text, 512, 132)
    context.shadowBlur = 0
    context.strokeStyle = '#ffe3f2'
    context.lineWidth = 5
    context.strokeText(text, 512, 132)
  }
  return texture
}

/** Walls, floor, ceiling and neon. Drawn from code: no pictures or models to download. */
export function buildHall(root: THREE.Group) {
  const { width, depth, height } = HALL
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
  const floor = add(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshStandardMaterial({ map: carpet(), roughness: 0.95 }),
    0,
    0,
    0,
  )
  floor.rotation.x = -Math.PI / 2
  floor.name = 'floor'
  const ceiling = add(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshStandardMaterial({ color: new THREE.Color('#0b0c14'), roughness: 0.9 }),
    0,
    height,
    0,
  )
  ceiling.rotation.x = Math.PI / 2
  const wall = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#191a33'),
    roughness: 0.85,
  })
  const long = new THREE.PlaneGeometry(depth, height)
  const short = new THREE.PlaneGeometry(width, height)
  add(long, wall, -width / 2, height / 2, 0).rotation.y = Math.PI / 2
  add(long, wall, width / 2, height / 2, 0).rotation.y = -Math.PI / 2
  add(short, wall, 0, height / 2, -depth / 2)
  add(short, wall, 0, height / 2, depth / 2).rotation.y = Math.PI

  const glow = (color: string, strength = 2.2) =>
    new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength) })
  const pink = glow('#ff3fa4')
  const blue = glow('#22c3ff')
  const strip = new THREE.BoxGeometry(0.05, 0.05, depth - 0.4)
  for (const side of [-1, 1]) {
    add(strip, side < 0 ? pink : blue, side * (width / 2 - 0.06), 2.55, 0)
    add(strip, side < 0 ? blue : pink, side * (width / 2 - 0.06), 0.1, 0)
    // Lit panels in the ceiling over each aisle.
    for (let i = 0; i < 4; i++)
      add(
        new THREE.BoxGeometry(1.5, 0.03, 0.14),
        glow('#8f7bff', 1.3),
        side * 2.7,
        height - 0.03,
        5 - i * 3.4,
      )
  }
  const across = new THREE.BoxGeometry(width - 0.4, 0.05, 0.05)
  add(across, pink, 0, 2.55, -depth / 2 + 0.06)
  add(across, blue, 0, 2.55, depth / 2 - 0.06)
  const sign = add(
    new THREE.PlaneGeometry(4.4, 1.1),
    new THREE.MeshBasicMaterial({ map: neonSign('ARCADE'), transparent: true, depthWrite: false }),
    0,
    3.1,
    -depth / 2 + 0.05,
  )
  sign.name = 'sign'

  root.add(new THREE.HemisphereLight('#6a63c9', '#2a1638', 1.5))
  // Few lights, no shadows: a headset draws all of this twice, 72 times a second.
  for (const [color, x, z] of [
    ['#ff5db4', -2.7, 2.5],
    ['#39c5ff', 2.7, 2.5],
    ['#39c5ff', -2.7, -3.5],
    ['#ff5db4', 2.7, -3.5],
  ] as const) {
    const lamp = new THREE.PointLight(color, 9, 9, 1.6)
    lamp.position.set(x, 3, z)
    root.add(lamp)
  }
  return { floor }
}

export interface BoardButton {
  label: string
  action: string
  disabled?: boolean
}

/** The board by the door: which games are in the hall, and the settings a headset needs. */
export function buildBoard(root: THREE.Group) {
  const stand = new THREE.Group()
  stand.position.set(BOARD.x, 0, BOARD.z)
  stand.rotation.y = BOARD.yaw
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
