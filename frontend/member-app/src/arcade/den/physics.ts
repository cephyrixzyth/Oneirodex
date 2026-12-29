import {
  Body,
  Box,
  ContactMaterial,
  Material,
  Plane,
  Quaternion,
  SAPBroadphase,
  Sphere,
  Vec3,
  World,
} from 'cannon-es'
import type { ArcadeThing } from '../../api/arcade'
import { HALL } from '../layout'
import { sizeOf, THINGS } from './things'

const STEP = 1 / 60

/** Gravity and bumping for one den. Positions are those of the room, bodies turn around their middle. */
export function createPhysics(depth: number) {
  const world = new World({ gravity: new Vec3(0, -9.82, 0), allowSleep: true })
  world.broadphase = new SAPBroadphase(world)
  const plain = new Material('plain')
  const rubber = new Material('rubber')
  world.addContactMaterial(new ContactMaterial(plain, plain, { friction: 0.45, restitution: 0.12 }))
  world.addContactMaterial(new ContactMaterial(plain, rubber, { friction: 0.4, restitution: 0.72 }))
  const bodies = new Map<string, Body>()
  const heights = new Map<string, number>()

  const still = (shape: Box | Plane, x: number, y: number, z: number, tilt = 0) => {
    const body = new Body({ mass: 0, shape, material: plain, position: new Vec3(x, y, z) })
    if (tilt) body.quaternion.setFromAxisAngle(new Vec3(1, 0, 0), tilt)
    world.addBody(body)
  }
  const half = HALL.width / 2
  // Thick walls: something thrown hard may not jump through in one step.
  still(new Plane(), 0, 0, 0, -Math.PI / 2)
  const long = new Box(new Vec3(0.5, HALL.height, depth / 2 + 1))
  still(long, -half - 0.5, HALL.height, 0)
  still(long, half + 0.5, HALL.height, 0)
  still(new Box(new Vec3(half, 0.5, depth / 2)), 0, HALL.height + 0.5, 0)
  // The doors stay shut for things, or half the games would lie in the hall.
  const end = new Box(new Vec3(half, HALL.height, 0.5))
  still(end, 0, HALL.height, -depth / 2 - 0.5)
  still(end, 0, HALL.height, depth / 2 + 0.5)

  const up = new Vec3()
  /** The middle of a thing, from the middle of its underside. */
  function pose(body: Body, thing: Pick<ArcadeThing, 'id' | 'at' | 'turn'>) {
    body.quaternion.set(...thing.turn)
    up.set(0, (heights.get(thing.id) || 0) / 2, 0)
    body.quaternion.vmult(up, up)
    body.position.set(thing.at[0] + up.x, thing.at[1] + up.y, thing.at[2] + up.z)
    body.velocity.setZero()
    body.angularVelocity.setZero()
  }
  function remove(id: string) {
    const body = bodies.get(id)
    if (!body) return
    world.removeBody(body)
    bodies.delete(id)
    // What lay on it falls.
    for (const other of bodies.values()) other.wakeUp()
  }
  function shapes(body: Body, thing: ArcadeThing, [w, h, d]: [number, number, number]) {
    const box = (x: number, y: number, z: number, bw: number, bh: number, bd: number) =>
      body.addShape(new Box(new Vec3(bw / 2, bh / 2, bd / 2)), new Vec3(x, y - h / 2, z))
    if (thing.kind === 'ball') body.addShape(new Sphere(w / 2))
    else if (thing.kind === 'bin') {
      box(0, 0.01, 0, w, 0.02, d)
      for (const side of [-1, 1]) {
        box((side * w) / 2, h / 2, 0, 0.03, h, d)
        box(0, h / 2, (side * d) / 2, w, h, 0.03)
      }
    } else if (thing.kind === 'couch') {
      box(0, 0.21, 0.05, w, 0.42, d - 0.1)
      box(0, 0.4, -d / 2 + 0.1, w, 0.8, 0.2)
    } else if (thing.kind === 'bed') box(0, 0.225, 0, w, 0.45, d)
    else if (thing.kind === 'table') {
      box(0, h - 0.02, 0, w, 0.04, d)
      for (const x of [-1, 1])
        for (const z of [-1, 1])
          box((x * (w - 0.1)) / 2, h / 2 - 0.02, (z * (d - 0.1)) / 2, 0.06, h - 0.04, 0.06)
    } else body.addShape(new Box(new Vec3(w / 2, h / 2, d / 2)))
  }
  function add(thing: ArcadeThing) {
    remove(thing.id)
    const size = sizeOf(thing)
    const { mass, wall } = THINGS[thing.kind]
    heights.set(thing.id, size[1])
    const body = new Body({
      mass: thing.frozen || wall ? 0 : mass,
      material: thing.kind === 'ball' ? rubber : plain,
      linearDamping: 0.05,
      angularDamping: thing.kind === 'ball' ? 0.25 : 0.1,
      sleepSpeedLimit: 0.12,
      sleepTimeLimit: 0.6,
    })
    shapes(body, thing, size)
    pose(body, thing)
    bodies.set(thing.id, body)
    world.addBody(body)
    return body
  }

  const turned = new Quaternion()
  return {
    add,
    remove,
    /** In a hand: it goes where the hand goes, and pushes nothing. */
    hold(id: string) {
      const body = bodies.get(id)
      if (!body) return
      body.type = Body.KINEMATIC
      body.collisionResponse = false
      body.updateMassProperties()
      for (const other of bodies.values()) other.wakeUp()
    },
    carry(thing: Pick<ArcadeThing, 'id' | 'at' | 'turn'>) {
      const body = bodies.get(thing.id)
      if (body) pose(body, thing)
    },
    /** Lets go, with the speed of the hand. */
    letGo(thing: ArcadeThing, speed?: [number, number, number], spin?: [number, number, number]) {
      const body = add(thing)
      const limit = (value: number) => Math.max(-9, Math.min(9, value))
      if (speed) body.velocity.set(limit(speed[0]), limit(speed[1]), limit(speed[2]))
      if (spin) body.angularVelocity.set(limit(spin[0]), limit(spin[1]), limit(spin[2]))
    },
    /** One frame. Calls `moved` for everything that is not lying still; true while something moves. */
    tick(
      seconds: number,
      moved: (id: string, at: ArcadeThing['at'], turn: ArcadeThing['turn'], speed: number) => void,
    ) {
      world.step(STEP, Math.min(seconds, 0.1), 4)
      let busy = false
      for (const [id, body] of bodies) {
        if (body.type !== Body.DYNAMIC || body.sleepState === Body.SLEEPING) continue
        busy = true
        const { position } = body
        // Whatever got out comes back.
        if (
          position.y < -0.5 ||
          Math.abs(position.x) > half + 0.3 ||
          Math.abs(position.z) > depth / 2 + 0.3
        ) {
          position.set(0, 1.2, depth / 2 - 1.6)
          body.velocity.setZero()
        }
        turned.copy(body.quaternion)
        up.set(0, (heights.get(id) || 0) / 2, 0)
        turned.vmult(up, up)
        moved(
          id,
          [position.x - up.x, position.y - up.y, position.z - up.z],
          [turned.x, turned.y, turned.z, turned.w],
          body.velocity.length(),
        )
      }
      return busy
    },
    dispose() {
      for (const body of [...world.bodies]) world.removeBody(body)
      bodies.clear()
    },
  }
}
export type Physics = ReturnType<typeof createPhysics>
