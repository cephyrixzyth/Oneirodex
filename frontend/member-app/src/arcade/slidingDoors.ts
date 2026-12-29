import * as THREE from 'three'
import { DOOR, WALL } from './layout'

const LEAF = DOOR.width / 2
/** Two leaves of glass in a doorway that open when somebody comes. */
export function createSlidingDoors(root: THREE.Object3D, z: number) {
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#bfe6f5'),
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  })
  const metal = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#9aa3b5'),
    roughness: 0.3,
    metalness: 0.8,
  })
  const pane = new THREE.BoxGeometry(LEAF - 0.02, DOOR.height - 0.06, 0.02)
  const rail = new THREE.BoxGeometry(LEAF - 0.02, 0.05, 0.034)
  const bar = new THREE.BoxGeometry(0.03, 0.5, 0.06)
  const leaves = [-1, 1].map((side) => {
    const leaf = new THREE.Group()
    const add = (
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      x: number,
      y: number,
    ) => {
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.set(x, y, 0)
      leaf.add(mesh)
    }
    add(pane, glass, 0, DOOR.height / 2)
    add(rail, metal, 0, 0.04)
    add(rail, metal, 0, DOOR.height - 0.04)
    add(bar, metal, -side * (LEAF / 2 - 0.09), 1.05)
    leaf.position.z = z + WALL / 2
    root.add(leaf)
    return { leaf, side }
  })
  let open = 0
  return {
    /** Metres from the doorway to whoever is closest. True in the moment they start to open. */
    tick(seconds: number, away: number, calm: boolean) {
      const wish = away < 2.3 ? 1 : 0
      const starts = wish === 1 && open === 0
      open = calm
        ? wish
        : open + Math.sign(wish - open) * Math.min(Math.abs(wish - open), seconds * 2.4)
      const eased = open * open * (3 - 2 * open)
      // Open, they stand inside the wall.
      for (const { leaf, side } of leaves)
        leaf.position.x = side * (LEAF / 2 + eased * (LEAF - 0.05))
      return starts
    },
    leaves: leaves.map(({ leaf }) => leaf),
  }
}
export type SlidingDoors = ReturnType<typeof createSlidingDoors>
