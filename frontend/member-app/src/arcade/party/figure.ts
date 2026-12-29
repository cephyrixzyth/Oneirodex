import * as THREE from 'three'
import type { Hat, Tint } from '../../api/arcadeParty'
import { fuse } from '../kit'

export const TINT: Record<Tint, string> = {
  coral: '#ff7a66',
  amber: '#ffb545',
  lime: '#b6e04a',
  mint: '#5fe0b0',
  sky: '#5cc3ff',
  indigo: '#7c86ff',
  violet: '#bb7dff',
  rose: '#ff7dbb',
}

const INK = {
  glass: '#10131f',
  light: '#eafcff',
  dark: '#23263a',
  gold: '#ffd257',
  cloth: '#f2efe8',
}

/** What a hat is made of; it sits on a head 0.24 m wide. */
function buildHat(
  hat: Hat,
  part: (
    geometry: THREE.BufferGeometry,
    color: string,
    at?: [number, number, number],
  ) => THREE.Mesh,
  tint: string,
): THREE.Object3D | null {
  if (hat === 'cap') {
    part(
      new THREE.SphereGeometry(0.128, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      INK.dark,
      [0, 0.05, 0],
    )
    const peak = part(new THREE.CylinderGeometry(0.085, 0.085, 0.012, 16), tint, [0, 0.062, -0.12])
    peak.scale.z = 1.1
  } else if (hat === 'beanie') {
    part(new THREE.SphereGeometry(0.135, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), tint, [0, 0.04, 0])
    part(new THREE.TorusGeometry(0.128, 0.02, 8, 20).rotateX(Math.PI / 2), INK.cloth, [0, 0.05, 0])
    part(new THREE.SphereGeometry(0.035, 10, 8), INK.cloth, [0, 0.19, 0])
  } else if (hat === 'top') {
    part(new THREE.CylinderGeometry(0.17, 0.17, 0.014, 24), INK.dark, [0, 0.105, 0])
    part(new THREE.CylinderGeometry(0.108, 0.1, 0.17, 24), INK.dark, [0, 0.19, 0])
    part(new THREE.CylinderGeometry(0.104, 0.103, 0.035, 24), tint, [0, 0.13, 0])
  } else if (hat === 'crown') {
    part(new THREE.CylinderGeometry(0.118, 0.108, 0.05, 20, 1, true), INK.gold, [0, 0.125, 0])
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2
      part(new THREE.ConeGeometry(0.028, 0.06, 6), INK.gold, [
        Math.sin(angle) * 0.108,
        0.175,
        Math.cos(angle) * 0.108,
      ])
    }
  } else if (hat === 'party') {
    part(new THREE.ConeGeometry(0.085, 0.21, 20), tint, [0, 0.21, 0])
    part(new THREE.SphereGeometry(0.026, 10, 8), INK.gold, [0, 0.32, 0])
  } else if (hat === 'headphones') {
    part(new THREE.TorusGeometry(0.135, 0.013, 8, 20, Math.PI), INK.dark, [0, 0.01, 0])
    for (const side of [-1, 1])
      part(new THREE.CylinderGeometry(0.05, 0.05, 0.035, 16).rotateZ(Math.PI / 2), tint, [
        side * 0.135,
        0,
        0,
      ])
  } else if (hat === 'propeller') {
    part(new THREE.SphereGeometry(0.13, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), tint, [0, 0.045, 0])
    part(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 6), INK.dark, [0, 0.195, 0])
    return part(new THREE.BoxGeometry(0.2, 0.006, 0.03), INK.gold, [0, 0.22, 0])
  }
  return null
}

function nameSign(name: string, tint: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 96
  const context = canvas.getContext('2d')
  if (context) {
    context.font = '600 52px system-ui, sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    const width = Math.min(500, context.measureText(name).width + 56)
    context.fillStyle = 'rgb(10 10 22 / 0.72)'
    context.beginPath()
    context.roundRect?.(256 - width / 2, 8, width, 80, 40)
    context.fill()
    context.fillStyle = tint
    context.fillText(name, 256, 50, 450)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/**
 * A friend in the arcade: a head with a dark glass face, a floating body, and
 * hands when they wear a headset. All of it is drawn here.
 */
export function createFigure(options: { name: string; color: Tint; hat: Hat; headset: boolean }) {
  const tint = TINT[options.color]
  const owned: { dispose(): void }[] = []
  const materials = new Map<string, THREE.Material>()
  const own = <T extends { dispose(): void }>(thing: T) => {
    owned.push(thing)
    return thing
  }
  const material = (color: string) => {
    let known = materials.get(color)
    if (!known) {
      known = own(
        new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.55 }),
      )
      materials.set(color, known)
    }
    return known
  }
  const group = new THREE.Group()
  const head = new THREE.Group()
  const into =
    (parent: THREE.Object3D) =>
    (geometry: THREE.BufferGeometry, color: string, at: [number, number, number] = [0, 0, 0]) => {
      const mesh = new THREE.Mesh(own(geometry), material(color))
      mesh.position.set(...at)
      parent.add(mesh)
      return mesh
    }
  const onHead = into(head)
  const skull = onHead(new THREE.SphereGeometry(0.125, 20, 14), tint)
  skull.scale.set(1, 0.98, 0.95)
  const face = onHead(new THREE.SphereGeometry(0.106, 18, 12), INK.glass, [0, -0.005, -0.03])
  face.scale.set(0.98, 0.78, 0.92)
  const glow = own(new THREE.MeshBasicMaterial({ color: new THREE.Color(INK.light) }))
  const eyeShape = own(new THREE.SphereGeometry(0.013, 10, 8))
  const eyes = [-1, 1].map((side) => {
    const eye = new THREE.Mesh(eyeShape, glow)
    eye.position.set(side * 0.038, 0.012, -0.121)
    head.add(eye)
    return eye
  })
  const mouth = new THREE.Mesh(
    own(new THREE.CapsuleGeometry(0.006, 0.026, 3, 8).rotateZ(Math.PI / 2)),
    glow,
  )
  mouth.position.set(0, -0.034, -0.121)
  head.add(mouth)
  const spins = buildHat(options.hat, onHead, tint)

  const body = new THREE.Group()
  const inBody = into(body)
  // A bell shape: no legs, so nobody has to guess what they do.
  const bell = new THREE.LatheGeometry(
    [
      // From the bottom up: the other way round, its outside would be its back.
      [0.001, -0.63],
      [0.05, -0.62],
      [0.12, -0.52],
      [0.155, -0.34],
      [0.15, -0.16],
      [0.1, -0.05],
      [0.05, 0],
      [0.001, 0],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
    18,
  )
  inBody(bell, tint)
  inBody(new THREE.TorusGeometry(0.156, 0.012, 8, 24).rotateX(Math.PI / 2), INK.cloth, [0, -0.3, 0])

  fuse(head, { keep: [...eyes, mouth, ...(spins ? [spins] : [])], paint: true })
  fuse(body, { paint: true })
  for (const part of [...head.children, ...body.children])
    if (part instanceof THREE.Mesh) {
      own(part.geometry)
      own(part.material)
    }

  const hands = [0, 1].map(() => {
    const hand = into(group)(new THREE.SphereGeometry(0.045, 12, 10), INK.cloth)
    hand.visible = false
    return hand
  })
  const sign = own(nameSign(options.name, tint))
  const label = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: sign, depthWrite: false })))
  label.scale.set(0.72, 0.135, 1)
  label.visible = Boolean(options.name)
  group.add(head, body, label)

  const wanted = { at: new THREE.Vector3(), turn: new THREE.Quaternion(), yaw: 0 }
  const facing = new THREE.Euler(0, 0, 0, 'YXZ')
  let fresh = true
  let open = 0
  return {
    group,
    head,
    /** Moves towards where the friend said they are; far away it jumps. */
    tick(
      seconds: number,
      now: number,
      pose: { at: number[]; turn: number[]; hands: number[][] },
      loud: number,
      calm: boolean,
    ) {
      wanted.at.fromArray(pose.at)
      wanted.turn.fromArray(pose.turn).normalize()
      const jump = fresh || head.position.distanceTo(wanted.at) > 2.5
      const ease = jump ? 1 : 1 - Math.exp(-seconds * 12)
      head.position.lerp(wanted.at, ease)
      head.quaternion.slerp(wanted.turn, ease)
      const yaw = facing.setFromQuaternion(head.quaternion).y
      const turned = Math.atan2(Math.sin(yaw - body.rotation.y), Math.cos(yaw - body.rotation.y))
      body.rotation.y += jump ? turned : turned * (1 - Math.exp(-seconds * 5))
      const bob = calm ? 0 : Math.sin(now / 900 + wanted.yaw) * 0.012
      body.position.set(head.position.x, head.position.y - 0.17 + bob, head.position.z)
      label.position.set(head.position.x, head.position.y + 0.42, head.position.z)
      hands.forEach((hand, index) => {
        const at = pose.hands[index]
        hand.visible = Boolean(at)
        if (at) hand.position.lerp(wanted.at.fromArray(at), jump ? 1 : ease)
      })
      open += (loud - open) * (1 - Math.exp(-seconds * 20))
      mouth.scale.set(1, 1 + open * 5, 1)
      const blink = !calm && now % 4300 < 130
      eyes.forEach((eye) => eye.scale.set(1, blink ? 0.15 : 1.5, 1))
      if (spins && !calm) spins.rotation.y = now / 260
      fresh = false
    },
    dispose() {
      group.removeFromParent()
      owned.forEach((thing) => thing.dispose())
    },
  }
}
export type Figure = ReturnType<typeof createFigure>
