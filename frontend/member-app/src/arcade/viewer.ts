import * as THREE from 'three'
import { isFree, slide, START, type Block } from './layout'
import type { ArcadeSettings } from './settings'

const EYES = 1.62
const SEATED_LIFT = 0.42

/** The player's body: a rig the head hangs in, moved by keys, sticks or teleport. */
export function createViewer(scene: THREE.Scene, solid: Block[]) {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 60)
  camera.rotation.order = 'YXZ'
  const rig = new THREE.Group()
  rig.add(camera)
  scene.add(rig)
  let pitch = 0
  let glide: { x: number; z: number; yaw: number; pitch: number; time: number } | null = null
  let lift = 0
  const head = new THREE.Vector3()
  const facing = new THREE.Euler(0, 0, 0, 'YXZ')
  const quaternion = new THREE.Quaternion()

  function headAt() {
    camera.updateWorldMatrix(true, false)
    return head.setFromMatrixPosition(camera.matrixWorld)
  }
  function headYaw() {
    camera.updateWorldMatrix(true, false)
    return facing.setFromQuaternion(camera.getWorldQuaternion(quaternion)).y
  }
  /** Puts the head over (x, z), looking along yaw, wherever it is inside the play space. */
  function place(x: number, z: number, yaw: number) {
    rig.rotation.y += yaw - headYaw()
    const now = headAt()
    rig.position.x += x - now.x
    rig.position.z += z - now.z
  }
  function flat() {
    camera.position.set(0, EYES, 0)
    camera.rotation.set(pitch, 0, 0)
    camera.fov = 60
    camera.updateProjectionMatrix()
  }
  flat()
  place(START.x, START.z, START.yaw)

  return {
    camera,
    rig,
    headAt,
    headYaw,
    place,
    flat,
    apply(settings: ArcadeSettings) {
      lift = settings.height + (settings.seated ? SEATED_LIFT : 0)
      const { x, z } = headAt()
      const yaw = headYaw()
      rig.scale.setScalar(settings.scale)
      rig.position.y = lift
      place(x, z, yaw)
    },
    get gliding() {
      return Boolean(glide)
    },
    /** Walks there in a moment on a screen; `now` jumps, for headsets and reduced motion. */
    goTo(x: number, z: number, yaw: number, options: { pitch?: number; now?: boolean } = {}) {
      if (options.now) {
        glide = null
        if (options.pitch !== undefined) pitch = camera.rotation.x = options.pitch
        place(x, z, yaw)
        return
      }
      const from = headYaw()
      // The short way round.
      const turn = Math.atan2(Math.sin(yaw - from), Math.cos(yaw - from))
      glide = { x, z, yaw: from + turn, pitch: options.pitch ?? 0, time: 0 }
    },
    stop() {
      glide = null
    },
    tick(seconds: number) {
      if (!glide) return
      glide.time += seconds
      const part = 1 - Math.exp(-seconds * 9)
      const done = glide.time > 0.9
      const now = headAt().clone()
      const yaw = headYaw()
      const ease = done ? 1 : part
      pitch += (glide.pitch - pitch) * ease
      camera.rotation.x = pitch
      place(
        now.x + (glide.x - now.x) * ease,
        now.z + (glide.z - now.z) * ease,
        yaw + (glide.yaw - yaw) * ease,
      )
      if (done) glide = null
    },
    /** forward and right in metres, along where the head looks. */
    walk(forward: number, right: number) {
      const yaw = headYaw()
      const dx = -Math.sin(yaw) * forward + Math.cos(yaw) * right
      const dz = -Math.cos(yaw) * forward - Math.sin(yaw) * right
      const now = headAt()
      const { x, z } = now
      const next = slide(x, z, dx, dz, solid)
      rig.position.x += next.x - x
      rig.position.z += next.z - z
    },
    turn(radians: number) {
      const { x, z } = headAt()
      place(x, z, headYaw() + radians)
    },
    look(dx: number, dy: number) {
      glide = null
      this.turn(dx)
      pitch = Math.min(1.2, Math.max(-1.2, pitch + dy))
      camera.rotation.x = pitch
    },
    teleport(x: number, z: number) {
      if (!isFree(x, z, solid)) return false
      place(x, z, headYaw())
      return true
    },
  }
}

export type Viewer = ReturnType<typeof createViewer>
