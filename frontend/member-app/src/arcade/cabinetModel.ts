import * as THREE from 'three'
import type { ArcadeCabinet } from '../api/arcade'
import { loadPicture } from './cabinetRoom'
import type { Face } from './cabinetRoom'
import { arcadeFileUrl } from '../api/arcade'
import { copyModel, loadModel } from './modelFiles'

const SCREEN = /^(screen|crt|monitor|display)/i
const MOCK = /screen.?mock|mock.?screen/i

/** The flat part of a model where its picture belongs, in the space of the cabinet. */
export function screenOfModel(model: THREE.Object3D) {
  const found: THREE.Mesh[] = []
  model.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return
    const names = `${part.name}\n${part.parent?.name || ''}`.split('\n')
    if (names.some((name) => MOCK.test(name))) found.unshift(part)
    else if (names.some((name) => SCREEN.test(name))) found.push(part)
  })
  const [mesh] = found
  if (!mesh) return null
  mesh.updateWorldMatrix(true, false)
  const at = mesh.geometry.getAttribute('position')
  const index = mesh.geometry.getIndex()
  const count = index ? index.count : at.count
  // The way it looks is the average of its faces, large ones counting more.
  const normal = new THREE.Vector3()
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  const edge = new THREE.Vector3()
  for (let i = 0; i + 2 < count; i += 3) {
    corners.forEach((corner, c) =>
      corner
        .fromBufferAttribute(at, index ? index.getX(i + c) : i + c)
        .applyMatrix4(mesh.matrixWorld),
    )
    normal.add(edge.subVectors(corners[1], corners[0]).cross(corners[2].clone().sub(corners[0])))
  }
  const box = new THREE.Box3().setFromObject(mesh)
  const size = box.getSize(new THREE.Vector3())
  // A closed box has no side it looks to: then it is the flat one.
  if (normal.length() < 1e-6) normal.set(0, 0, 1)
  normal.normalize()
  return { mesh, normal, box, size, middle: box.getCenter(new THREE.Vector3()) }
}

/** Puts somebody's own model in place of a drawn cabinet, with the running picture on its screen. */
export async function wearModel(face: Face, cabinet: ArcadeCabinet, alive: () => boolean) {
  const loaded = await loadModel(cabinet.model!)
  if (!alive()) return false
  const model = copyModel(loaded)
  const stand = new THREE.Group()
  stand.add(model)
  // Metres as they should be; anything that is not about as tall as a cabinet is made so.
  const height = loaded.box.max.y - loaded.box.min.y || 1
  if (height < 0.7 || height > 2.7) stand.scale.setScalar(1.85 / height)
  stand.updateMatrixWorld(true)
  let place = screenOfModel(stand)
  if (place && place.normal.z < -0.35) {
    model.rotation.y += Math.PI
    stand.updateMatrixWorld(true)
    place = screenOfModel(stand)
  }
  const box = new THREE.Box3().setFromObject(stand)
  const middle = box.getCenter(new THREE.Vector3())
  const shift = new THREE.Vector3(-middle.x, -box.min.y, -middle.z)
  stand.position.copy(shift)
  const meshes: THREE.Mesh[] = []
  model.traverse((part) => part instanceof THREE.Mesh && meshes.push(part))
  const named = (name: string) =>
    meshes.filter(
      (mesh) =>
        mesh.name.toLowerCase() === name.toLowerCase() ||
        mesh.parent?.name.toLowerCase() === name.toLowerCase(),
    )
  const paint = (mesh: THREE.Mesh, change: (material: THREE.MeshStandardMaterial) => void) =>
    ([mesh.material].flat() as THREE.MeshStandardMaterial[]).forEach((material) => {
      change(material)
      material.needsUpdate = true
    })
  const cover = async (list: THREE.Mesh[], file: number, clear = false) => {
    const art = list.length ? await loadPicture(arcadeFileUrl(file)) : undefined
    if (!art || !alive()) return
    const texture = new THREE.Texture(art)
    texture.colorSpace = THREE.SRGBColorSpace
    // As the format has it: the first line of a picture is at the top.
    texture.flipY = false
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.needsUpdate = true
    list.forEach((mesh) =>
      paint(mesh, (material) => {
        material.map = texture
        material.color?.set('#fff')
        if (clear) material.transparent = true
      }),
    )
  }
  for (const { name, file, color } of cabinet.parts || []) {
    const list = named(name)
    if (color) list.forEach((mesh) => paint(mesh, (material) => material.color?.set(color)))
    if (file) void cover(list, file)
  }
  if (cabinet.marquee_art) void cover(named('marquee'), cabinet.marquee_art)
  if (cabinet.bezel) void cover(named('bezel'), cabinet.bezel, true)

  face.info = {
    ...face.info,
    width: Math.min(1.4, box.max.x - box.min.x),
    screen: { ...face.info.screen, fold: '' },
  }
  if (place) {
    const { size, normal } = place
    const tilt = -Math.atan2(normal.y, Math.max(0.05, normal.z))
    const width = Math.max(0.1, size.x)
    const tall = Math.max(0.1, Math.hypot(size.y, size.z))
    const at = place.middle.add(shift).addScaledVector(normal, 0.006)
    place.mesh.visible = false
    Object.assign(face.info.screen, { width, height: tall, y: at.y, z: at.z, tilt })
    face.info.stand = Math.max(face.info.stand, at.z + 0.62)
    face.info.pitch = Math.max(-0.9, Math.min(0.2, (at.y - 1.62) / (face.info.stand - at.z)))
    face.screen.geometry = new THREE.PlaneGeometry(width, tall)
    face.screen.position.set(at.x, at.y, at.z)
    face.screen.rotation.x = tilt
  }
  face.place.add(stand)
  return true
}
