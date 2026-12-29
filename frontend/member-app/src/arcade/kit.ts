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
