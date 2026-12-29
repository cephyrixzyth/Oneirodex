import * as THREE from 'three'
import type { ArcadeScores } from '../../api/arcade'
import { canvasTexture } from '../cabinetArt'
import { BADGES, SCORED } from './badges'

export const NO_SCORES: ArcadeScores = { games: [], badges: [] }

/** The big board at the end of the game room: scores of the house, and your achievements. */
export function createTrophies(root: THREE.Object3D, at: { x: number; y: number; z: number }) {
  const { canvas, context, texture } = canvasTexture(1536, 768)
  const geometry = new THREE.PlaneGeometry(3.6, 1.8)
  const material = new THREE.MeshBasicMaterial({ map: texture })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.set(at.x, at.y, at.z)
  root.add(mesh)
  return {
    draw(scores: ArcadeScores) {
      if (!context) return
      const { width, height } = canvas
      context.fillStyle = '#0b0d1a'
      context.fillRect(0, 0, width, height)
      context.strokeStyle = '#ffd84a'
      context.lineWidth = 10
      context.strokeRect(5, 5, width - 10, height - 10)
      const write = (
        words: string,
        x: number,
        y: number,
        size: number,
        ink: string,
        most = 700,
      ) => {
        context.font = `700 ${size}px ui-rounded, system-ui, sans-serif`
        context.fillStyle = ink
        context.fillText(words, x, y, most)
      }
      context.textBaseline = 'middle'
      context.textAlign = 'left'
      write('SCORES', 48, 62, 50, '#ffd84a')
      write('Yours', 410, 66, 30, '#9aa6cf')
      write('Best of the house', 540, 66, 30, '#9aa6cf')
      SCORED.forEach(({ id, name }, i) => {
        const y = 138 + i * 68
        const game = scores.games.find((one) => one.id === id)
        const top = game?.top[0]
        write(name, 48, y, 34, '#fff', 340)
        write(game?.plays ? String(game.best) : '-', 410, y, 34, '#7dff9a', 120)
        write(top ? `${top.score}  ${top.name}` : '-', 540, y, 34, '#c9d2f2', 300)
      })
      write('ACHIEVEMENTS', 890, 62, 50, '#ffd84a', 600)
      BADGES.forEach(({ id, name }, i) => {
        const x = 890 + (i % 2) * 312
        const y = 138 + Math.floor(i / 2) * 76
        const got = scores.badges.some((one) => one.id === id)
        context.beginPath()
        context.arc(x + 20, y, 19, 0, Math.PI * 2)
        context.fillStyle = got ? '#ffd84a' : '#232845'
        context.fill()
        if (got) write('★', x + 5, y + 2, 32, '#5b3a00')
        write(name, x + 50, y, 28, got ? '#fff' : '#6d7699', 250)
      })
      texture.needsUpdate = true
    },
    dispose() {
      mesh.removeFromParent()
      geometry.dispose()
      material.dispose()
      texture.dispose()
    },
  }
}
