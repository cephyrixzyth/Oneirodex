import * as THREE from 'three'
import { dice } from './cabinetArt'
import { kit } from './kit'
import type { Spot } from './layout'

const KEY = 'od-arcade-coins'
/** The same number all day, another one tomorrow. */
export const dayNumber = (date: Date) =>
  date.getFullYear() * 372 + date.getMonth() * 31 + date.getDate()

function kept(): number[] {
  try {
    const days = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(days) ? days.filter((day) => typeof day === 'number') : []
  } catch {
    return []
  }
}

/** Which room of a floor hides what today; -1 is the lobby. */
export function hidingPlaces(date: Date, rooms: number) {
  const next = dice(dayNumber(date) * 7919)
  next()
  const pick = () => Math.floor(next() * (rooms + 1)) - 1
  return { coin: pick(), cat: pick(), at: next() }
}

/** A cat that sleeps somewhere, and one coin a day for whoever looks. */
export function createSurprises(
  root: THREE.Object3D,
  options: {
    index: number
    rooms: number
    depth: number
    /** Tops of cabinets where a cat likes to lie. */
    spots: Spot[]
    date: Date
  },
) {
  const { coin: coinRoom, cat: catRoom, at } = hidingPlaces(options.date, options.rooms)
  const day = dayNumber(options.date)
  const group = new THREE.Group()
  root.add(group)
  const targets: THREE.Object3D[] = []
  const unseen = new THREE.MeshBasicMaterial()
  const target = (what: string, size: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(size, 8, 6), unseen)
    mesh.visible = false
    mesh.position.set(x, y, z)
    mesh.userData.surprise = what
    group.add(mesh)
    targets.push(mesh)
  }
  let coin: THREE.Mesh | null = null
  if (coinRoom === options.index && !kept().includes(day)) {
    coin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.012, 28).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#ffcf4a'),
        metalness: 0.7,
        roughness: 0.25,
        emissive: new THREE.Color('#7a5200'),
      }),
    )
    // In a corner of the room, where one has to look for it.
    const side = at < 0.5 ? -1 : 1
    const [x, z] = [side * (4.75 - (at % 0.25)), -options.depth / 2 + 0.55]
    coin.position.set(x, 0.12, z)
    group.add(coin)
    target('coin', 0.24, x, 0.12, z)
  }
  let tail: THREE.Object3D | null = null
  let breath: THREE.Object3D | null = null
  if (catRoom === options.index) {
    const walls = options.spots.filter((spot) => Math.abs(spot.x) > 4)
    const spot = walls[Math.floor(at * walls.length)]
    const [x, y, z, yaw] = spot ? [spot.x, 1.985, spot.z, spot.yaw] : [2.5, 1.0 + 1.15, -0.44, -0.5]
    const inks = [
      ['#e09a4a', '#c9782c'],
      ['#4a4d58', '#2f323b'],
      ['#f0ebe2', '#d6c8b4'],
    ][day % 3]
    const cat = new THREE.Group()
    const { box, rod, ball, done } = kit()
    ball(0.085, inks[0], [0, 0.075, 0])
    ball(0.075, inks[0], [0.07, 0.07, 0.03])
    ball(0.066, inks[0], [-0.095, 0.085, 0.07])
    for (const side of [-1, 1])
      rod(0.001, 0.021, 0.045, inks[1], [-0.095 + side * 0.036, 0.158, 0.065])
    box([0.05, 0.02, 0.09], inks[0], [-0.06, 0.02, 0.13])
    ball(0.01, '#e07a8a', [-0.1, 0.082, 0.137])
    for (const side of [-1, 1])
      box([0.02, 0.003, 0.004], '#1b1c21', [-0.098 + side * 0.026, 0.098, 0.131])
    const fur = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })
    breath = new THREE.Mesh(done(), fur)
    const end = kit()
    for (let i = 0; i < 6; i++)
      end.ball(0.02 - i * 0.001, i > 3 ? inks[1] : inks[0], [0.03 * i, 0, 0.012 * i * i * 0.4])
    tail = new THREE.Mesh(end.done(), fur)
    tail.position.set(0.12, 0.03, 0.02)
    cat.add(breath, tail)
    cat.position.set(x, y, z)
    cat.rotation.y = yaw
    group.add(cat)
    target('cat', 0.2, x, y + 0.08, z)
  }
  return {
    group,
    targets,
    /** Somebody touches it. Says what to tell them. */
    touch(what: string) {
      if (what === 'coin' && coin) {
        const days = [...kept(), day].slice(-400)
        try {
          localStorage.setItem(KEY, JSON.stringify(days))
        } catch {
          // Private browsing: it is there again next time.
        }
        coin.removeFromParent()
        coin.geometry.dispose()
        ;(coin.material as THREE.Material).dispose()
        coin = null
        const at_ = targets.findIndex(({ userData }) => userData.surprise === 'coin')
        targets.splice(at_, 1)
        return `You found today's lucky coin. You have ${days.length}. There is another one tomorrow.`
      }
      return what === 'cat' ? 'Purr. The cat likes that.' : ''
    },
    tick(now: number, calm: boolean) {
      if (calm) return
      if (coin) coin.rotation.y = now / 700
      if (tail) tail.rotation.y = Math.sin(now / 900) * 0.35
      breath?.scale.set(1, 1 + Math.sin(now / 1100) * 0.02, 1)
    },
  }
}
export type Surprises = ReturnType<typeof createSurprises>
