import * as THREE from 'three'
import { afterEach, expect, it } from 'vitest'
import { createGlove } from './handModels'
import { fuse } from './kit'
import { createFigure } from './party/figure'
import { rememberSlow, wasSlow } from './settings'

const drawn = (root: THREE.Object3D) => {
  let steps = 0
  root.traverseVisible((item) => {
    if (item instanceof THREE.Mesh || item instanceof THREE.Sprite) steps++
  })
  return steps
}
afterEach(() => localStorage.clear())

it('draws pieces that never move as one, in their colors and places', () => {
  const root = new THREE.Group()
  const box = new THREE.BoxGeometry(1, 1, 1)
  const add = (color: string, x: number) => {
    const mesh = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color }))
    mesh.position.x = x
    root.add(mesh)
    return mesh
  }
  add('#ff0000', -4)
  add('#0000ff', 4)
  const loose = add('#00ff00', 0)
  fuse(root, { keep: [loose], paint: true })
  expect(root.children).toHaveLength(2)
  expect(loose.parent).toBe(root)
  const one = root.children.find((child) => child !== loose) as THREE.Mesh
  one.geometry.computeBoundingBox()
  expect(one.geometry.boundingBox!.min.x).toBeCloseTo(-4.5)
  expect(one.geometry.boundingBox!.max.x).toBeCloseTo(4.5)
  const [places, colors] = ['position', 'color'].map((name) => one.geometry.getAttribute(name))
  for (let i = 0; i < places.count; i++) {
    const left = places.getX(i) < 0
    expect([colors.getX(i), colors.getZ(i)]).toEqual(left ? [1, 0] : [0, 1])
  }
})

it('leaves pictures and different materials apart', () => {
  const root = new THREE.Group()
  const plain = new THREE.MeshStandardMaterial()
  const picture = new THREE.MeshStandardMaterial({ map: new THREE.Texture() })
  for (const material of [plain, plain, picture])
    root.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material))
  fuse(root, {})
  expect(root.children.map((child) => (child as THREE.Mesh).material)).toEqual([picture, plain])
})

it('keeps hands and figures cheap for a headset', () => {
  const glove = createGlove(new THREE.MeshStandardMaterial(), true)
  glove.close(0, 0, 0.1)
  expect(drawn(glove.group)).toBe(2)
  const pieces = glove.group.children.find(
    (child) => child instanceof THREE.InstancedMesh,
  ) as THREE.InstancedMesh
  const tip = () => {
    const matrix = new THREE.Matrix4()
    pieces.getMatrixAt(3, matrix)
    return new THREE.Vector3().setFromMatrixPosition(matrix)
  }
  const before = tip()
  for (let i = 0; i < 20; i++) glove.close(1, 1, 0.1)
  expect(tip().distanceTo(before)).toBeGreaterThan(0.02)
  for (const hat of ['none', 'crown', 'propeller', 'headphones'] as const) {
    const figure = createFigure({ name: 'Mira', color: 'sky', hat, headset: false })
    expect(drawn(figure.group)).toBeLessThanOrEqual(7)
    figure.dispose()
  }
})

it('remembers for a while that a headset was too slow', () => {
  expect(wasSlow()).toBe(false)
  rememberSlow()
  expect(wasSlow()).toBe(true)
  localStorage.setItem('od-arcade-slow', String(Date.now() - 20 * 86_400_000))
  expect(wasSlow()).toBe(false)
})
