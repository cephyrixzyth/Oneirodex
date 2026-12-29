import * as THREE from 'three'
import type { CabinetLook } from './cabinetLook'
import { PANEL_BUTTONS, SIX, type ShapeInfo } from './cabinetShapes'
import { PAD } from './pads'

/** The cabinet at hand, for fingers that press its buttons. */
export interface Deck {
  place: THREE.Object3D
  info: ShapeInfo
  look: CabinetLook
}

const TIPS = ['thumb-tip', 'index-finger-tip', 'middle-finger-tip'] as const
const CHAINS = [
  ['wrist', 'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'],
  ...['index', 'middle', 'ring', 'pinky'].map((finger) => [
    'wrist',
    `${finger}-finger-metacarpal`,
    `${finger}-finger-phalanx-proximal`,
    `${finger}-finger-phalanx-intermediate`,
    `${finger}-finger-phalanx-distal`,
    `${finger}-finger-tip`,
  ]),
]
const BONES = CHAINS.flatMap((chain) =>
  chain.slice(1).map((to, index) => [chain[index], to] as const),
)

/** A glove around a controller: the fingers close with the grip and the trigger. */
export function createGlove(material: THREE.Material, left: boolean) {
  const glove = new THREE.Group()
  const geometries: THREE.BufferGeometry[] = []
  const part = (geometry: THREE.BufferGeometry, parent: THREE.Object3D) => {
    geometries.push(geometry)
    const mesh = new THREE.Mesh(geometry, material)
    parent.add(mesh)
    return mesh
  }
  const side = left ? 1 : -1
  const palm = part(new THREE.CapsuleGeometry(0.03, 0.045, 4, 10), glove)
  palm.scale.set(0.55, 1, 1.15)
  palm.rotation.x = Math.PI / 2
  palm.position.set(-side * 0.012, -0.01, 0.05)
  const fingers = [0, 1, 2, 3].map((index) => {
    const first = new THREE.Group()
    first.position.set(-side * 0.01, 0.012 - index * 0.019, 0.012 + index * 0.004)
    const near = part(new THREE.CapsuleGeometry(0.0095, 0.03, 3, 8).rotateX(Math.PI / 2), first)
    near.position.z = -0.02
    const second = new THREE.Group()
    second.position.z = -0.042
    first.add(second)
    const far = part(new THREE.CapsuleGeometry(0.0085, 0.026, 3, 8).rotateX(Math.PI / 2), second)
    far.position.z = -0.016
    glove.add(first)
    return { first, second }
  })
  const thumb = part(new THREE.CapsuleGeometry(0.0105, 0.035, 3, 8).rotateX(Math.PI / 2), glove)
  thumb.position.set(side * 0.014, 0.022, 0.022)
  thumb.rotation.set(0.25, side * 0.35, 0)
  let [grip, trigger] = [0, 0]
  return {
    group: glove,
    close(wantedGrip: number, wantedTrigger: number, seconds: number) {
      const ease = Math.min(1, seconds * 18)
      grip += (wantedGrip - grip) * ease
      trigger += (wantedTrigger - trigger) * ease
      fingers.forEach(({ first, second }, index) => {
        const bend = 0.25 + (index ? grip : trigger) * 1.15
        first.rotation.y = side * bend
        second.rotation.y = side * bend * 1.2
      })
    },
    dispose() {
      geometries.forEach((geometry) => geometry.dispose())
      glove.removeFromParent()
    },
  }
}

/** A bare hand, drawn from the joints the headset sees. */
export function createSeenHand(space: THREE.Object3D, material: THREE.Material) {
  const geometry = new THREE.CapsuleGeometry(0.0085, 1, 3, 8)
  const bones = new THREE.InstancedMesh(geometry, material, BONES.length)
  bones.frustumCulled = false
  bones.visible = false
  space.parent?.add(bones)
  const joints = (space as unknown as { joints?: Record<string, THREE.Object3D> }).joints || {}
  const matrix = new THREE.Matrix4()
  const middle = new THREE.Vector3()
  const along = new THREE.Vector3()
  const turn = new THREE.Quaternion()
  const size = new THREE.Vector3(1, 1, 1)
  const up = new THREE.Vector3(0, 1, 0)
  return {
    get seen() {
      return Boolean(joints['index-finger-tip']?.visible && joints.wrist)
    },
    joint: (name: string) => joints[name] as THREE.Object3D | undefined,
    draw(shown: boolean) {
      bones.visible = shown && this.seen
      if (!bones.visible) return
      BONES.forEach(([from, to], index) => {
        const a = joints[from]?.position
        const b = joints[to]?.position
        if (!a || !b) return
        along.subVectors(b, a)
        const length = Math.max(0.001, along.length())
        middle.addVectors(a, b).multiplyScalar(0.5)
        turn.setFromUnitVectors(up, along.divideScalar(length))
        // Capsules keep their thickness; only the straight part grows.
        size.set(to.startsWith('thumb') ? 1.15 : 1, length, to.startsWith('thumb') ? 1.15 : 1)
        bones.setMatrixAt(index, matrix.compose(middle, turn, size))
      })
      bones.instanceMatrix.needsUpdate = true
    },
    dispose() {
      geometry.dispose()
      bones.dispose()
      bones.removeFromParent()
    },
  }
}
export type SeenHand = ReturnType<typeof createSeenHand>

/** In the order of the places on the panel: the lower row comes first in most games. */
const BUTTONS = [PAD.Y, PAD.X, PAD.L, PAD.B, PAD.A, PAD.R]
const LEVER = { x: -0.19, along: 0.02, height: 0.085 }
const DEAD = 0.018

/** What a finger at this point of the control panel does: [x, height, along], in metres. */
export function pressedAt(
  [x, height, along]: [number, number, number],
  there: number[] = PANEL_BUTTONS.six,
): number | null {
  if (height > 0.03 || height < -0.04) return null
  for (const index of there) {
    const [bx, bz] = SIX[index]
    if (Math.hypot(x - bx, along - bz) < 0.024) return BUTTONS[index]
  }
  if (Math.hypot(x + 0.05, along + 0.09) < 0.022) return PAD.COIN
  if (Math.hypot(x - 0.05, along + 0.09) < 0.022) return PAD.START
  return null
}
/** Which way a hand around the lever pushes it. */
export function leverAt([x, height, along]: [number, number, number]): number[] {
  const right = x - LEVER.x
  const back = along - LEVER.along
  if (height < 0.02 || height > 0.16 || Math.hypot(right, back) > 0.1) return []
  const down: number[] = []
  if (right < -DEAD) down.push(PAD.LEFT)
  if (right > DEAD) down.push(PAD.RIGHT)
  if (back < -DEAD) down.push(PAD.UP)
  if (back > DEAD) down.push(PAD.DOWN)
  return down
}

const point = new THREE.Vector3()
const frame = new THREE.Matrix4()
/** Everything the fingers of one hand press on a cabinet. */
export function fingersOn(deck: Deck, hand: SeenHand): number[] {
  if (!hand.seen) return []
  const { deck: at } = deck.info
  deck.place.updateWorldMatrix(true, false)
  frame
    .makeRotationX(at.tilt)
    .setPosition(0, at.y, at.z)
    .premultiply(deck.place.matrixWorld)
    .invert()
  const local = (name: string): [number, number, number] | null => {
    const joint = hand.joint(name)
    if (!joint) return null
    joint.updateWorldMatrix(true, false)
    return point.setFromMatrixPosition(joint.matrixWorld).applyMatrix4(frame).toArray()
  }
  const middle = local('middle-finger-phalanx-proximal')
  const lever = middle ? leverAt(middle) : []
  // A hand on the lever does not press the buttons next to it.
  if (lever.length) return lever
  return TIPS.flatMap((name) => {
    const at_ = local(name)
    const button = at_ && pressedAt(at_, PANEL_BUTTONS[deck.look.panel])
    return button === null || button === undefined ? [] : [button]
  })
}
