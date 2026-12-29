import * as THREE from 'three'
import { kit } from '../kit'

export const GUN_COLORS = ['#ff7a2f', '#3aa0ff']

/** A light gun of our own design. The barrel points along -z, the hand is at the middle. */
export function createGun(player: number) {
  const color = GUN_COLORS[player % GUN_COLORS.length]
  const { box, rod, done } = kit()
  const dark = '#23252e'
  const along: [number, number, number] = [Math.PI / 2, 0, 0]
  box([0.034, 0.042, 0.19], color, [0, 0.035, -0.085])
  box([0.038, 0.014, 0.12], dark, [0, 0.062, -0.075])
  rod(0.013, 0.015, 0.07, dark, [0, 0.038, -0.21], along)
  rod(0.018, 0.018, 0.014, color, [0, 0.038, -0.243], along)
  box([0.008, 0.016, 0.012], '#fff4c4', [0, 0.073, -0.17])
  box([0.022, 0.012, 0.01], dark, [0, 0.073, 0.0])
  box([0.03, 0.105, 0.042], dark, [0, -0.03, 0.012], [-0.28, 0, 0])
  box([0.032, 0.012, 0.05], color, [0, -0.083, 0.028], [-0.28, 0, 0])
  box([0.008, 0.008, 0.05], dark, [0, -0.012, -0.045])
  box([0.008, 0.03, 0.006], dark, [0, 0.0, -0.069])
  box([0.008, 0.026, 0.01], '#ffd84a', [0, 0.004, -0.034], [0.25, 0, 0])
  for (const side of [-1, 1])
    for (let i = 0; i < 3; i++)
      box([0.003, 0.02, 0.008], '#fff4c4', [side * 0.018, 0.034, -0.05 - i * 0.03])
  const geometry = done()
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.38,
    metalness: 0.15,
  })
  const flashGeometry = new THREE.OctahedronGeometry(0.03).scale(1, 1, 2)
  const flashMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff0a8') })
  const group = new THREE.Group()
  const body = new THREE.Mesh(geometry, material)
  const flash = new THREE.Mesh(flashGeometry, flashMaterial)
  flash.position.set(0, 0.038, -0.3)
  flash.visible = false
  body.add(flash)
  group.add(body)
  let kick = 0
  let lit = 0
  return {
    group,
    fire(strength: number) {
      kick = strength
      lit = 0.05
    },
    tick(seconds: number) {
      kick *= Math.exp(-seconds * 13)
      lit -= seconds
      flash.visible = lit > 0
      body.position.z = kick * 0.045
      body.rotation.x = kick * 0.32
    },
    dispose() {
      group.removeFromParent()
      geometry.dispose()
      material.dispose()
      flashGeometry.dispose()
      flashMaterial.dispose()
    },
  }
}
export type Gun = ReturnType<typeof createGun>
