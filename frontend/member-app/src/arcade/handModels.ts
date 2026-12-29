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
  // Every piece of a finger is the same capsule in another size, so all are drawn as one.
  const capsule = new THREE.CapsuleGeometry(0.0095, 0.03, 3, 8).rotateX(Math.PI / 2)
  const bones: THREE.Object3D[] = []
  const bone = (parent: THREE.Object3D, size: number) => {
    const piece = new THREE.Object3D()
    piece.scale.setScalar(size)
    parent.add(piece)
    bones.push(piece)
    return piece
  }
  const side = left ? 1 : -1
  const palm = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.045, 4, 10), material)
  glove.add(palm)
  palm.scale.set(0.55, 1, 1.15)
  palm.rotation.x = Math.PI / 2
  palm.position.set(-side * 0.012, -0.01, 0.05)
  const fingers = [0, 1, 2, 3].map((index) => {
    const first = new THREE.Group()
    first.position.set(-side * 0.01, 0.012 - index * 0.019, 0.012 + index * 0.004)
    const near = bone(first, 1)
    near.position.z = -0.02
    const second = new THREE.Group()
    second.position.z = -0.042
    first.add(second)
    const far = bone(second, 0.88)
    far.position.z = -0.016
    glove.add(first)
    return { first, second }
  })
  const thumb = bone(glove, 1.13)
  thumb.position.set(side * 0.014, 0.022, 0.022)
  thumb.rotation.set(0.25, side * 0.35, 0)
  const pieces = new THREE.InstancedMesh(capsule, material, bones.length)
  // They go wherever the hand goes, so the place where they were made says nothing.
  pieces.frustumCulled = false
  glove.add(pieces)
  const back = new THREE.Matrix4()
  const matrix = new THREE.Matrix4()
  let [grip, trigger] = [0, 0]
  let shown = -1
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
      if (Math.abs(grip + trigger * 2 - shown) < 1e-4) return
      shown = grip + trigger * 2
      glove.updateWorldMatrix(true, true)
      back.copy(glove.matrixWorld).invert()
      bones.forEach((piece, index) =>
        pieces.setMatrixAt(index, matrix.multiplyMatrices(back, piece.matrixWorld)),
      )
      pieces.instanceMatrix.needsUpdate = true
    },
    dispose() {
      palm.geometry.dispose()
      capsule.dispose()
      pieces.dispose()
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
