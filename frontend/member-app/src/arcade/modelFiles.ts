import * as THREE from 'three'
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { arcadeFileUrl } from '../api/arcade'

let loader: Promise<GLTFLoader> | null = null
function theLoader() {
  loader ||= import('three/examples/jsm/loaders/GLTFLoader.js').then(({ GLTFLoader }) => {
    const made = new GLTFLoader()
    // The usual way asks the network for pictures that are inside the file already,
    // which this site does not allow.
    made.register((parser) => {
      parser.textureLoader = new THREE.TextureLoader(parser.options.manager)
      return { name: 'own_pictures' }
    })
    return made
  })
  return loader
}

export interface LoadedModel {
  scene: THREE.Object3D
  /** From its lowest corner to its highest. */
  box: THREE.Box3
}
const models = new Map<number, Promise<LoadedModel>>()
/** One of the member's 3D models. Whoever shows it takes a clone. */
export function loadModel(file: number): Promise<LoadedModel> {
  let wanted = models.get(file)
  if (!wanted) {
    if (models.size > 24) models.clear()
    wanted = theLoader()
      .then((made) => made.loadAsync(arcadeFileUrl(file)))
      .then(({ scene }) => {
        scene.updateMatrixWorld(true)
        // Lights and cameras of a model would build every material of the room again.
        const extra: THREE.Object3D[] = []
        scene.traverse((part) => {
          if ((part as THREE.Light).isLight || (part as THREE.Camera).isCamera) extra.push(part)
        })
        extra.forEach((part) => part.removeFromParent())
        return { scene, box: new THREE.Box3().setFromObject(scene) }
      })
    wanted.catch(() => models.delete(file))
    models.set(file, wanted)
  }
  return wanted
}

/** A copy with materials of its own, so that throwing it away harms nobody else. */
export function copyModel({ scene }: LoadedModel) {
  const copy = scene.clone(true)
  copy.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return
    part.material = Array.isArray(part.material)
      ? part.material.map((material) => material.clone())
      : part.material.clone()
  })
  return copy
}
/** Frees only what belongs to the copy. */
export function disposeCopy(root: THREE.Object3D) {
  root.traverse((part) => {
    if (part instanceof THREE.Mesh)
      for (const material of [part.material].flat() as THREE.Material[]) material.dispose()
  })
  root.removeFromParent()
}

/** What the parts of a model are called, for painting them one by one. */
export async function partNames(file: number) {
  const { scene } = await loadModel(file)
  const names = new Set<string>()
  scene.traverse((part) => {
    if (part instanceof THREE.Mesh) names.add((part.name || part.parent?.name || '').slice(0, 64))
  })
  names.delete('')
  return [...names].slice(0, 200)
}
