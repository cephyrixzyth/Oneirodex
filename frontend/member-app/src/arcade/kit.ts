import * as THREE from 'three'
import { merge, painted } from './cabinetShapes'

type Vector = [number, number, number]

/** Collects boxes and other simple bodies into one coloured shape. */
export function kit() {
  const parts: THREE.BufferGeometry[] = []
  const put = (
    geometry: THREE.BufferGeometry,
    color: string,
    at: Vector,
    tilt: Vector = [0, 0, 0],
  ) => {
    geometry.rotateX(tilt[0])
    geometry.rotateY(tilt[1])
    geometry.rotateZ(tilt[2])
    geometry.translate(...at)
    parts.push(painted(geometry, color))
  }
  return {
    box: (size: Vector, color: string, at: Vector, tilt?: Vector) =>
      put(new THREE.BoxGeometry(...size), color, at, tilt),
    rod: (top: number, bottom: number, height: number, color: string, at: Vector, tilt?: Vector) =>
      put(new THREE.CylinderGeometry(top, bottom, height, 18), color, at, tilt),
    ball: (radius: number, color: string, at: Vector) =>
      put(new THREE.IcosahedronGeometry(radius, 2), color, at),
    done: () => merge(parts),
  }
}

type Plain = THREE.MeshBasicMaterial | THREE.MeshStandardMaterial
/** A material that is nothing but a color can share its shape with others like it. */
const isPlain = (material: THREE.Material): material is Plain =>
  (material instanceof THREE.MeshBasicMaterial || material instanceof THREE.MeshStandardMaterial) &&
  !material.map &&
  !material.transparent &&
  !material.vertexColors

/**
 * Draws what hangs in `root` and never moves by itself in as few steps as possible: a headset
 * draws everything twice. Meshes of one material become one mesh. With `paint`, plain materials
 * that differ only in color do too. What is in `keep`, or holds something, stays as it is.
 */
export function fuse(root: THREE.Object3D, options: { keep?: THREE.Object3D[]; paint?: boolean }) {
  const groups = new Map<string, THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]>()
  for (const child of root.children) {
    if (!(child instanceof THREE.Mesh) || child instanceof THREE.InstancedMesh) continue
    if (options.keep?.includes(child) || !child.visible || child.children.length) continue
    const { material } = child
    if (Array.isArray(material)) continue
    const { type, side } = material
    const finish =
      material instanceof THREE.MeshStandardMaterial
        ? [material.roughness, material.metalness, material.emissive.getHex()]
        : []
    const key = options.paint && isPlain(material) ? [type, side, finish].join() : material.uuid
    groups.set(key, [...(groups.get(key) || []), child])
  }
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue
    const [{ material }] = meshes
    const mixed = meshes.some((mesh) => mesh.material !== material)
    const old = new Set<THREE.BufferGeometry | THREE.Material>()
    const shape = merge(
      meshes.map((mesh) => {
        mesh.updateMatrix()
        old.add(mesh.geometry)
        if (mixed) old.add(mesh.material)
        const copy = mesh.geometry.clone()
        const plain = copy.index ? copy.toNonIndexed() : copy
        if (plain !== copy) copy.dispose()
        plain.applyMatrix4(mesh.matrix)
        if (mixed) {
          const { r, g, b } = (mesh.material as Plain).color
          const colors = new Float32Array(plain.getAttribute('position').count * 3)
          for (let i = 0; i < colors.length; i += 3) colors.set([r, g, b], i)
          plain.setAttribute('color', new THREE.BufferAttribute(colors, 3))
        }
        return plain
      }),
    )
    let one = material
    if (mixed) {
      one = material.clone()
      ;(one as Plain).color.set('#fff')
      one.vertexColors = true
    }
    root.remove(...meshes)
    root.add(new THREE.Mesh(shape, one))
    old.forEach((thing) => thing.dispose())
  }
}
