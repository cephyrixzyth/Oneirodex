import * as THREE from 'three'
import type { CabinetPlayer } from '../cabinetPlayer'
import type { HandState } from '../hands'
import type { ArcadeSettings } from '../settings'
import { createGun, GUN_COLORS, type Gun } from './gunModel'
import { onPicture } from './kinds'

/** A press lasts at least this long, or a game that looks once a frame misses it. */
const SHORTEST = 90

export interface GunScreen {
  mesh: THREE.Mesh
  /** How much of the glass the picture fills. */
  fit: { x: number; y: number }
  curved: boolean
}
interface Holder {
  gun: Gun
  dot: THREE.Mesh
  /** What is pressed, and until when at least. */
  down: number
  until: number
  x: number
  y: number
}

/** The light guns: in the hands of somebody in a headset, or under the mouse on a screen. */
export function createGuns(
  scene: THREE.Scene,
  camera: THREE.Camera,
  host: { settings: () => ArcadeSettings; shot: (hit: boolean) => void },
) {
  const holders = new Map<number, Holder>()
  const ray = new THREE.Raycaster()
  const tilt = new THREE.Quaternion()
  const turn = new THREE.Quaternion()
  const across = new THREE.Vector3(1, 0, 0)
  const ahead = new THREE.Vector3()
  const dotGeometry = new THREE.RingGeometry(0.006, 0.011, 20)
  const dotMaterials = GUN_COLORS.map(
    (color) =>
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(color),
        depthTest: false,
        transparent: true,
      }),
  )
  /** Where the mouse is, -1 to 1, and what it presses. */
  const mouse = new THREE.Vector2()
  let mouseDown = 0
  /** A click shorter than a frame still counts. */
  let clicked = 0
  let on = false
  /** With one gun in the machine: the hand that shot last holds it. */
  let lead = 1

  function holder(index: number) {
    let now = holders.get(index)
    if (!now) {
      const dot = new THREE.Mesh(dotGeometry, dotMaterials[index % 2])
      dot.renderOrder = 5
      dot.visible = false
      scene.add(dot)
      now = { gun: createGun(index), dot, down: 0, until: 0, x: -1, y: -1 }
      holders.set(index, now)
    }
    return now
  }
  function put(index: number) {
    const now = holders.get(index)
    if (!now) return
    now.gun.dispose()
    now.dot.removeFromParent()
    holders.delete(index)
  }
  function look(now: Holder, screen: GunScreen | null) {
    const hit = screen ? ray.intersectObject(screen.mesh, false)[0] : undefined
    now.x = now.y = -1
    if (screen && hit?.uv)
      Object.assign(now, onPicture(hit.uv.x, hit.uv.y, screen.fit, screen.curved))
    const inside = now.x >= 0 && now.x <= 1 && now.y >= 0 && now.y <= 1
    now.dot.visible = Boolean(hit) && inside && host.settings().gunDot
    if (hit && screen && now.dot.visible) {
      screen.mesh.getWorldQuaternion(now.dot.quaternion)
      now.dot.position
        .copy(hit.point)
        .add(ahead.set(0, 0, 0.008).applyQuaternion(now.dot.quaternion))
    }
    return { inside, point: hit?.point }
  }
  function press(
    now: Holder,
    wanted: number,
    inside: boolean,
    time: number,
    buzz?: HandState['buzz'],
  ) {
    const { gunKick, vibration } = host.settings()
    if (wanted && !now.down) {
      const shot = wanted === 1 && inside
      if (shot) now.gun.fire(gunKick)
      if (wanted < 3) host.shot(shot)
      buzz?.((shot ? 0.9 : 0.35) * vibration, shot ? 70 : 30)
      now.until = time + SHORTEST
      now.down = wanted
    } else if (!wanted && time >= now.until) now.down = 0
  }

  return {
    get on() {
      return on
    },
    /** The mouse or a finger on the picture. */
    point(x: number, y: number) {
      mouse.set(x, y)
    },
    push(down: number) {
      mouseDown = down
      if (down) clicked = down
    },
    /** Aims without a mouse. */
    nudge(x: number, y: number) {
      mouse.x = THREE.MathUtils.clamp(mouse.x + x, -1, 1)
      mouse.y = THREE.MathUtils.clamp(mouse.y + y, -1, 1)
    },
    tick(
      time: number,
      seconds: number,
      player: CabinetPlayer | null,
      screen: GunScreen | null,
      /** Null on an ordinary screen. */
      hands: HandState[] | null,
      keyDown: number,
    ) {
      const most = player?.state() === 'running' && player.aim ? player.guns : 0
      on = most > 0
      if (!on || !player) {
        for (const index of [...holders.keys()]) put(index)
        mouseDown = clicked = 0
        return
      }
      if (!hands) {
        const now = holder(0)
        put(1)
        if (now.gun.group.parent !== camera) camera.add(now.gun.group)
        ray.setFromCamera(mouse, camera)
        const { inside } = look(now, screen)
        now.gun.group.position.set(0.15 + mouse.x * 0.05, -0.19 + mouse.y * 0.03, -0.42)
        now.gun.group.rotation.set(0.12 + mouse.y * 0.3, 0.16 - mouse.x * 0.45, 0, 'YXZ')
        press(now, mouseDown || clicked || keyDown, inside, time)
        clicked = 0
        player.aim?.(0, now.x, now.y, now.down)
        now.gun.tick(seconds)
        return
      }
      const { gunAim, gunHands } = host.settings()
      tilt.setFromAxisAngle(across, THREE.MathUtils.degToRad(gunAim))
      const holding = hands.filter(
        ({ bare, right }) => !bare && (gunHands === 'both' || right === (gunHands === 'right')),
      )
      // Somebody with one controller holds the gun in that hand.
      const armed = holding.length ? holding : hands.filter(({ bare }) => !bare).slice(0, 1)
      for (const index of [...holders.keys()])
        if (!armed.some(({ right }) => index === Number(right))) put(index)
      for (const hand of armed) if (hand.trigger) lead = Number(hand.right)
      if (!armed.some(({ right }) => Number(right) === lead)) lead = Number(armed[0]?.right ?? true)
      for (const hand of armed) {
        const index = Number(hand.right)
        const now = holder(index)
        if (now.gun.group.parent !== hand.pointer) hand.pointer.add(now.gun.group)
        now.gun.group.quaternion.copy(tilt)
        hand.pointer.updateWorldMatrix(true, false)
        hand.pointer.getWorldQuaternion(turn).multiply(tilt)
        ray.ray.origin.setFromMatrixPosition(hand.pointer.matrixWorld)
        ray.ray.direction.set(0, 0, -1).applyQuaternion(turn)
        const { inside } = look(now, screen)
        press(now, hand.trigger ? 1 : hand.grip ? 2 : 0, inside, time, hand.buzz)
        // The right hand is the first player where two guns fit.
        if (most > 1) player.aim?.(index || armed.length < 2 ? 0 : 1, now.x, now.y, now.down)
        else if (index === lead) player.aim?.(0, now.x, now.y, now.down)
        now.gun.tick(seconds)
      }
    },
    dispose() {
      for (const index of [...holders.keys()]) put(index)
      dotGeometry.dispose()
      dotMaterials.forEach((material) => material.dispose())
    },
  }
}
export type Guns = ReturnType<typeof createGuns>
