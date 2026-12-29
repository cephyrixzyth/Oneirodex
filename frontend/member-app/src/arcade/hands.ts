import * as THREE from 'three'
import { createGlove, createSeenHand, fingersOn, type Deck } from './handModels'
import { isFree, teleportArc, type Block } from './layout'
import type { HandLike } from './pads'
import type { ArcadeSettings } from './settings'
import type { Viewer } from './viewer'

interface HandsHost {
  viewer: Viewer
  solid: Block[]
  settings: () => ArcadeSettings
  /** A machine is on: the sticks and triggers belong to the game. */
  playing: () => boolean
  /** Where the coin goes on the cabinet somebody stands at, or null. */
  slot: () => THREE.Vector3 | null
  coin: () => void
  leave: () => void
  /** The trigger, pointed at something. */
  point: (ray: THREE.Raycaster, hand: number, pointer: THREE.Object3D) => void
  /** The grip closes. False where hands take coins. */
  grab: (hand: number, pointer: THREE.Object3D, ray: THREE.Raycaster) => boolean
  /** Something lies close enough to that hand to be taken. */
  near: (hand: number, pointer: THREE.Object3D) => boolean
  release: (hand: number) => void
  /** Somebody walks on their own feet, in their own room: no sticks and no jumps. */
  still: () => boolean
  /** The cabinet that is played, for fingers on its buttons. */
  deck: () => Deck | null
}

/** One hand, for guns and games that are played with the arms. */
export interface HandState {
  pointer: THREE.Object3D
  right: boolean
  /** No controller: the headset follows the fingers. */
  bare: boolean
  trigger: boolean
  /** Holds something: the grip, or two bare fingers. */
  grip: boolean
  buzz: (strength: number, milliseconds: number) => void
}

const SNAP_AT = 0.7

/** Headset controllers: pointing, walking, turning, teleporting, and coins in the hand. */
export function createHands(renderer: THREE.WebGLRenderer, scene: THREE.Scene, host: HandsHost) {
  const owned: { dispose(): void }[] = []
  const own = <T extends { dispose(): void }>(thing: T) => {
    owned.push(thing)
    return thing
  }
  const beamGeometry = own(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -4)]),
  )
  const beamMaterial = own(new THREE.LineBasicMaterial({ color: new THREE.Color('#7fdcff') }))
  const gloveMaterial = own(
    new THREE.MeshStandardMaterial({ color: new THREE.Color('#e9e4da'), roughness: 0.75 }),
  )
  const coinGeometry = own(new THREE.CylinderGeometry(0.02, 0.02, 0.004, 20))
  const coinMaterial = own(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffcf4a'),
      metalness: 0.8,
      roughness: 0.25,
      emissive: new THREE.Color('#6b4a00'),
    }),
  )
  const arcGeometry = own(new THREE.BufferGeometry())
  const arc = new THREE.Line(
    arcGeometry,
    own(new THREE.LineBasicMaterial({ color: new THREE.Color('#7fdcff') })),
  )
  arc.frustumCulled = false
  const ring = new THREE.Mesh(
    own(new THREE.RingGeometry(0.2, 0.27, 32).rotateX(-Math.PI / 2)),
    own(new THREE.MeshBasicMaterial({ color: new THREE.Color('#7fdcff') })),
  )
  arc.visible = ring.visible = false
  scene.add(arc, ring)
  const ray = new THREE.Raycaster()
  const point = new THREE.Vector3()
  const direction = new THREE.Vector3()
  const quaternion = new THREE.Quaternion()
  let snapped = false
  let stickWasDown = false
  let landing: { x: number; z: number; ok: boolean; hand: number } | null = null
  const cleanups: (() => void)[] = []

  const hands = [0, 1].map((index) => {
    const pointer = renderer.xr.getController(index)
    const beam = new THREE.Line(beamGeometry, beamMaterial)
    const coin = new THREE.Mesh(coinGeometry, coinMaterial)
    coin.rotation.x = Math.PI / 2
    coin.position.set(0, 0, -0.04)
    coin.visible = false
    pointer.add(beam, coin)
    const space = renderer.xr.getHand(index)
    host.viewer.rig.add(pointer, space)
    const hand = {
      pointer,
      beam,
      coin,
      seen: createSeenHand(space, gloveMaterial),
      glove: null as ReturnType<typeof createGlove> | null,
      source: null as XRInputSource | null,
      /** Took something with two fingers: opening them lets go. */
      pinched: false,
      selecting: false,
    }
    const bare = () => {
      hand.glove?.dispose()
      hand.glove = null
    }
    const connected = (event: { data: XRInputSource }) => {
      hand.source = event.data
      bare()
      if (event.data.hand) return
      hand.glove = createGlove(gloveMaterial, event.data.handedness === 'left')
      pointer.add(hand.glove.group)
    }
    const disconnected = () => {
      hand.source = null
      hand.selecting = false
      coin.visible = false
      bare()
      host.release(index)
    }
    const aimRay = () => {
      pointer.updateWorldMatrix(true, false)
      return ray.setFromXRController(pointer)
    }
    const take = () => {
      aimRay()
      if (host.grab(index, pointer, ray)) {
        buzz(hand.source, 0.25, 25)
        return
      }
      coin.visible = true
      buzz(hand.source, 0.2, 20)
    }
    const drop = () => {
      host.release(index)
      if (coin.visible) insert(hand, 0.18)
      coin.visible = false
    }
    const select = () => {
      hand.selecting = true
      if (host.playing()) return
      aimRay()
      // Bare hands have no grip: two fingers take what is between them.
      if (hand.source?.hand && host.near(index, pointer)) {
        hand.pinched = host.grab(index, pointer, ray)
        return
      }
      host.point(ray, index, pointer)
    }
    const unselect = () => {
      hand.selecting = false
      if (hand.pinched) host.release(index)
      hand.pinched = false
    }
    pointer.addEventListener('connected', connected)
    pointer.addEventListener('disconnected', disconnected)
    pointer.addEventListener('squeezestart', take)
    pointer.addEventListener('squeezeend', drop)
    pointer.addEventListener('selectstart', select)
    pointer.addEventListener('selectend', unselect)
    cleanups.push(() => {
      pointer.removeEventListener('connected', connected)
      pointer.removeEventListener('disconnected', disconnected)
      pointer.removeEventListener('squeezestart', take)
      pointer.removeEventListener('squeezeend', drop)
      pointer.removeEventListener('selectstart', select)
      pointer.removeEventListener('selectend', unselect)
      bare()
      hand.seen.dispose()
      space.removeFromParent()
      pointer.remove(beam, coin)
      pointer.removeFromParent()
    })
    return hand
  })

  function insert(hand: (typeof hands)[number], reach: number) {
    const slot = host.slot()
    if (!slot) return
    hand.coin.getWorldPosition(point)
    if (point.distanceTo(slot) > reach) return
    hand.coin.visible = false
    buzz(hand.source, 0.7, 60)
    host.coin()
  }

  function aim(index: number) {
    const { pointer } = hands[index]
    pointer.updateWorldMatrix(true, false)
    point.setFromMatrixPosition(pointer.matrixWorld)
    direction.set(0, 0, -1).applyQuaternion(pointer.getWorldQuaternion(quaternion))
    const throwing = teleportArc(
      [point.x, Math.max(0.1, point.y), point.z],
      [direction.x, direction.y, direction.z],
    )
    const ok = throwing.landed && isFree(throwing.x, throwing.z, host.solid)
    landing = { x: throwing.x, z: throwing.z, ok, hand: index }
    arcGeometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(throwing.points.flat(), 3),
    )
    arc.visible = true
    ring.visible = ok
    ring.position.set(throwing.x, 0.02, throwing.z)
  }

  return {
    sources: (): HandLike[] =>
      hands.flatMap(({ source }) => (source ? [source as unknown as HandLike] : [])),
    states: (): HandState[] =>
      hands.flatMap(({ source, pointer, selecting }) => {
        if (!source) return []
        const bare = Boolean(source.hand)
        return [
          {
            pointer,
            right: source.handedness !== 'left',
            bare,
            trigger: !bare && (source.gamepad?.buttons[0]?.value || 0) > 0.5,
            grip: bare ? selecting : (source.gamepad?.buttons[1]?.value || 0) > 0.5,
            buzz: (strength, milliseconds) => buzz(source, strength, milliseconds),
          },
        ]
      }),
    /** What bare fingers press on the cabinet that is played. */
    fingers() {
      const deck = host.deck()
      return deck
        ? hands.flatMap(({ source, seen }) => (source?.hand ? fingersOn(deck, seen) : []))
        : []
    },
    tick(seconds: number) {
      const settings = host.settings()
      const playing = host.playing()
      hands.forEach((hand) => {
        hand.beam.visible = !playing && Boolean(hand.source)
        hand.seen.draw(Boolean(hand.source?.hand))
        const pad = hand.source?.gamepad
        hand.glove?.close(pad?.buttons[1]?.value || 0, pad?.buttons[0]?.value || 0, seconds)
        // Pushing the coin into the slot is enough; nobody has to let go of it.
        if (hand.coin.visible) insert(hand, 0.06)
      })
      let turn = 0
      let aiming = -1
      let click = false
      hands.forEach(({ source }, index) => {
        const pad = source?.gamepad
        if (!source || !pad) return
        const x = pad.axes[2] || 0
        const y = pad.axes[3] || 0
        const left = source.handedness === 'left'
        if (!left && pad.buttons[3]?.pressed) click = true
        if (playing || host.still()) return
        if (!left) turn = x
        if (settings.move === 'teleport') {
          if (y < -SNAP_AT) aiming = index
        } else if (left && Math.hypot(x, y) > 0.15) {
          host.viewer.walk(-y * settings.walkSpeed * seconds, x * settings.walkSpeed * seconds)
        }
      })
      if (playing && click && !stickWasDown) host.leave()
      stickWasDown = click

      if (aiming >= 0) aim(aiming)
      else if (landing) {
        if (landing.ok && !playing) host.viewer.teleport(landing.x, landing.z)
        landing = null
        arc.visible = ring.visible = false
      }

      if (settings.turn === 'smooth') {
        if (Math.abs(turn) > 0.2)
          host.viewer.turn(-turn * THREE.MathUtils.degToRad(settings.turnSpeed) * seconds)
      } else if (Math.abs(turn) > SNAP_AT && !snapped) {
        snapped = true
        host.viewer.turn(-Math.sign(turn) * THREE.MathUtils.degToRad(settings.snapAngle))
      } else if (Math.abs(turn) < 0.4) snapped = false
    },
    dispose() {
      cleanups.forEach((clean) => clean())
      owned.forEach((thing) => thing.dispose())
      arc.removeFromParent()
      ring.removeFromParent()
    },
  }
}

function buzz(source: XRInputSource | null, strength: number, milliseconds: number) {
  const motor = source?.gamepad?.hapticActuators?.[0] as
    { pulse?: (value: number, duration: number) => Promise<unknown> } | undefined
  void motor?.pulse?.(strength, milliseconds)?.catch?.(() => {})
}
