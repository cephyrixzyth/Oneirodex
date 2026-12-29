import * as THREE from 'three'
import { canvasTexture } from '../cabinetArt'
import { fuse } from '../kit'
import type { GameHand } from './types'

/** What every game of the room is made of. */
export function createParts() {
  const owned = new Set<{ dispose(): void }>()
  const own = <T extends { dispose(): void }>(thing: T) => {
    owned.add(thing)
    return thing
  }
  const painted = own(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.06 }),
  )
  return {
    own,
    painted,
    plain: (color: string, roughness = 0.5, metalness = 0.05) =>
      own(new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness, metalness })),
    glow: (color: string) => own(new THREE.MeshBasicMaterial({ color: new THREE.Color(color) })),
    /** Everything in a group that never moves, drawn in as few steps as possible. */
    still(group: THREE.Group) {
      fuse(group, { paint: true })
      group.traverse((item) => {
        if (!(item instanceof THREE.Mesh)) return
        own(item.geometry)
        own(item.material)
      })
    },
    unseen: own(new THREE.MeshBasicMaterial({ visible: false })),
    dispose() {
      owned.forEach((thing) => thing.dispose())
      owned.clear()
    },
  }
}
export type Parts = ReturnType<typeof createParts>

/** A lit scoreboard. It is drawn again only when what it says has changed. */
export function createSign(parts: Parts, width: number, height: number, color: string) {
  const { context, texture, canvas } = canvasTexture(512, Math.round((512 * height) / width))
  parts.own(texture)
  const mesh = new THREE.Mesh(
    parts.own(new THREE.PlaneGeometry(width, height)),
    parts.own(new THREE.MeshBasicMaterial({ map: texture })),
  )
  let last = ''
  return {
    mesh,
    say(title: string, big: string, small: string, bar: number | null = null) {
      const key = [title, big, small, bar === null ? '' : Math.round(bar * 40)].join('|')
      if (key === last || !context) return
      last = key
      const { width: w, height: h } = canvas
      context.fillStyle = '#0b0d1a'
      context.fillRect(0, 0, w, h)
      context.strokeStyle = color
      context.lineWidth = 8
      context.strokeRect(4, 4, w - 8, h - 8)
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      const line = (words: string, y: number, size: number, ink: string) => {
        context.font = `800 ${Math.round(size)}px ui-rounded, system-ui, sans-serif`
        context.fillStyle = ink
        context.fillText(words, w / 2, y, w - 36)
      }
      line(title, h * 0.19, h * 0.17, color)
      line(big, h * 0.52, h * 0.36, '#fff')
      if (bar === null) line(small, h * 0.84, h * 0.15, '#c9d2f2')
      else {
        context.fillStyle = '#26304f'
        context.fillRect(30, h * 0.77, w - 60, h * 0.13)
        context.fillStyle = bar > 0.7 && bar < 0.9 ? '#7dff9a' : '#ffd84a'
        context.fillRect(30, h * 0.77, (w - 60) * bar, h * 0.13)
        context.strokeStyle = '#fff'
        context.lineWidth = 3
        context.strokeRect(30 + (w - 60) * 0.7, h * 0.75, (w - 60) * 0.2, h * 0.17)
      }
      texture.needsUpdate = true
    },
  }
}
export type Sign = ReturnType<typeof createSign>

/** Where a ray meets an upright wall at this depth, or null when it points away. */
export function onWall(ray: THREE.Ray, z: number) {
  const reach = (z - ray.origin.z) / ray.direction.z
  return reach > 0 && Number.isFinite(reach) ? ray.at(reach, new THREE.Vector3()) : null
}
export function onLevel(ray: THREE.Ray, y: number) {
  const reach = (y - ray.origin.y) / ray.direction.y
  return reach > 0 && Number.isFinite(reach) ? ray.at(reach, new THREE.Vector3()) : null
}

/** How strong a throw is for a place on the bar: exactly right a little below the top. */
export const force = (power: number) => 0.7 + power * 0.375

/** Balls in reach of a hand: which hand holds what. */
export function createGrasp<T>() {
  const held = new Map<number, T>()
  return {
    held,
    /** Takes or lets go; says what was let go of, and by which hand. */
    update(hands: GameHand[], find: (hand: GameHand) => T | null | undefined) {
      const thrown: { thing: T; hand: GameHand | null }[] = []
      for (const hand of hands) {
        const thing = held.get(hand.key)
        if (thing !== undefined && !hand.grip) {
          held.delete(hand.key)
          thrown.push({ thing, hand })
        } else if (thing === undefined && hand.took) {
          const found = find(hand)
          if (found === null || found === undefined) continue
          held.set(hand.key, found)
          hand.buzz(0.4, 30)
        }
      }
      // A hand that disappeared drops what it had.
      for (const [key, thing] of [...held])
        if (!hands.some((hand) => hand.key === key)) {
          held.delete(key)
          thrown.push({ thing, hand: null })
        }
      return thrown
    },
  }
}
