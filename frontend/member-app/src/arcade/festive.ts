import * as THREE from 'three'
import { kit } from './kit'
import { HALL, LOBBY } from './layout'

export type Feast = 'newyear' | 'lunar' | 'hearts' | 'eggs' | 'pumpkins' | 'winter'
export type Season = 'spring' | 'summer' | 'autumn' | 'winter'

/** Easter Sunday of a year in the Gregorian calendar. */
export function easter(year: number) {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - (c % 4)) % 7
  const h =
    (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (e - h + 70) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(year, month - 1, day)
}
/** Day and month of the Chinese calendar, where the browser knows it. */
function lunarDay(date: Date): [number, number] | null {
  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-chinese', {
      month: 'numeric',
      day: 'numeric',
    }).formatToParts(date)
    const get = (type: string) => parts.find((part) => part.type === type)?.value || ''
    // A leap month has letters behind its number.
    return /^\d+$/.test(get('month')) ? [Number(get('month')), Number(get('day'))] : null
  } catch {
    return null
  }
}

/** What is celebrated on a day, wherever somebody lives. */
export function feastOf(date: Date): Feast | null {
  const [month, day] = [date.getMonth() + 1, date.getDate()]
  if ((month === 12 && day === 31) || (month === 1 && day <= 2)) return 'newyear'
  if (month === 12) return 'winter'
  const lunar = month < 4 ? lunarDay(date) : null
  if (lunar && lunar[0] === 1 && lunar[1] <= 7) return 'lunar'
  if (month === 2 && day >= 12 && day <= 14) return 'hearts'
  if ((month === 10 && day >= 20) || (month === 11 && day === 1)) return 'pumpkins'
  const away = Math.round((easter(date.getFullYear()).getTime() - date.getTime()) / 86_400_000)
  return away >= -1 && away <= 7 ? 'eggs' : null
}
export function seasonOf(date: Date, south = false): Season {
  const seasons: Season[] = ['winter', 'spring', 'summer', 'autumn']
  return seasons[(Math.floor(((date.getMonth() + 1) % 12) / 3) + (south ? 2 : 0)) % 4]
}

const LIGHTS: Record<Feast, string[]> = {
  newyear: ['#ffd257', '#ffffff', '#9fd8ff'],
  lunar: ['#ff4a3d', '#ffd257'],
  hearts: ['#ff7dbb', '#ff4a6a', '#ffffff'],
  eggs: ['#ffe07a', '#9be7c4', '#c9b0ff', '#ffb3c8'],
  pumpkins: ['#ff8a1f', '#a04bff', '#7ddc4a'],
  winter: ['#ff4a3d', '#4fd06a', '#ffd257', '#5cc3ff'],
}

/** Strings of lights along the walls, and something in the lobby. */
export function decorate(root: THREE.Object3D, feast: Feast, depth: number, lobby: boolean) {
  const group = new THREE.Group()
  root.add(group)
  const bulb = new THREE.SphereGeometry(0.028, 8, 6)
  const glow = new THREE.MeshBasicMaterial()
  const step = 0.42
  const count = Math.floor((depth - 0.6) / step)
  const bulbs = new THREE.InstancedMesh(bulb, glow, count * 2)
  const at = new THREE.Matrix4()
  const inks = LIGHTS[feast].map((ink) => new THREE.Color(ink).multiplyScalar(1.7))
  for (let i = 0; i < count; i++)
    [-1, 1].forEach((side, s) => {
      const swing = Math.abs(Math.sin((i / 6) * Math.PI)) * 0.18
      at.makeTranslation(side * (HALL.width / 2 - 0.09), 2.98 - swing, -depth / 2 + 0.3 + i * step)
      bulbs.setMatrixAt(i * 2 + s, at)
      bulbs.setColorAt(i * 2 + s, inks[(i + s) % inks.length])
    })
  group.add(bulbs)
  if (lobby) group.add(centrepiece(feast))
  return {
    group,
    tick(now: number, calm: boolean) {
      if (calm) return
      // The whole string breathes: single bulbs would need a new upload every frame.
      glow.color.setScalar(0.75 + Math.sin(now / 700) * 0.25)
    },
  }
}

function centrepiece(feast: Feast) {
  const { box, rod, ball, done } = kit()
  const bright = kit()
  if (feast === 'winter') {
    rod(0.07, 0.09, 0.3, '#5b3a22', [0, 0.15, 0])
    for (let i = 0; i < 5; i++)
      rod(0.02 + i * 0.03, 0.72 - i * 0.13, 0.55, i % 2 ? '#1f6b3c' : '#237a45', [
        0,
        0.52 + i * 0.36,
        0,
      ])
    for (let i = 0; i < 34; i++) {
      const up = i / 34
      const turn = i * 2.4
      const wide = 0.68 * (1 - up) + 0.03
      bright.ball(0.026, LIGHTS.winter[i % 4], [
        Math.sin(turn) * wide,
        0.38 + up * 1.78,
        Math.cos(turn) * wide,
      ])
    }
    bright.ball(0.075, '#ffe07a', [0, 2.3, 0])
    ;['#c33a44', '#3f7fd1', '#e8c885'].forEach((ink, i) => {
      const x = -0.55 + i * 0.5
      box([0.28, 0.2 + i * 0.05, 0.26], ink, [x, 0.1 + i * 0.025, 0.72])
      box([0.05, 0.205 + i * 0.05, 0.265], '#f6f1e4', [x, 0.1 + i * 0.025, 0.72])
    })
  } else if (feast === 'pumpkins') {
    ;[
      [0, 0.3, 0],
      [0.62, 0.2, 0.18],
      [-0.52, 0.17, 0.3],
    ].forEach(([x, size, z]) => {
      for (let i = 0; i < 8; i++) {
        const turn = (i / 8) * Math.PI * 2
        ball(size * 0.62, i % 2 ? '#e8761a' : '#f08a2a', [
          x + Math.sin(turn) * size * 0.45,
          size * 0.62,
          z + Math.cos(turn) * size * 0.45,
        ])
      }
      rod(size * 0.09, size * 0.13, size * 0.4, '#4f7a2e', [x, size * 1.35, z])
      for (const side of [-1, 1])
        bright.box(
          [size * 0.24, size * 0.2, 0.02],
          '#ffd94a',
          [x + side * size * 0.33, size * 0.8, z + size * 1.02],
          [0, side * 0.3, Math.PI / 4],
        )
      bright.box([size * 0.8, size * 0.14, 0.02], '#ffd94a', [x, size * 0.42, z + size * 1.06])
    })
  } else if (feast === 'eggs') {
    rod(0.52, 0.4, 0.26, '#b98a4e', [0, 0.13, 0])
    LIGHTS.eggs.concat('#8fb4e8', '#ffb545', '#f7f4ee').forEach((ink, i) => {
      const turn = i * 0.95
      ball(0.14, ink, [Math.sin(turn) * 0.27, 0.34 + (i % 2) * 0.06, Math.cos(turn) * 0.27])
    })
    ball(0.16, '#ffffff', [0, 0.5, 0])
  } else if (feast === 'lunar') {
    ;[-0.9, 0, 0.9].forEach((x, i) => {
      const y = 2.35 - (i % 2) * 0.22
      bright.ball(0.2, '#ff3b30', [x, y, 0])
      rod(0.09, 0.09, 0.05, '#ffd257', [x, y + 0.2, 0])
      rod(0.09, 0.09, 0.05, '#ffd257', [x, y - 0.2, 0])
      rod(0.012, 0.012, 0.24, '#ffd257', [x, y - 0.34, 0])
      rod(0.004, 0.004, HALL.height - y - 0.2, '#2a2c34', [x, (HALL.height + y + 0.2) / 2, 0])
    })
  } else if (feast === 'hearts') {
    ;[-0.7, 0, 0.7].forEach((x, i) => {
      const y = 1.5 + (i % 2) * 0.3
      const ink = i % 2 ? '#ff4a6a' : '#ff7dbb'
      for (const side of [-1, 1]) {
        bright.ball(0.12, ink, [x + side * 0.085, y + 0.06, 0])
        bright.box([0.17, 0.3, 0.1], ink, [x + side * 0.055, y - 0.05, 0], [0, 0, side * -0.72])
      }
      rod(0.003, 0.003, y - 0.2, '#e8e6df', [x, (y - 0.2) / 2, 0])
    })
  } else {
    rod(0.16, 0.2, 0.05, '#c9ced9', [0, 0.025, 0])
    rod(0.02, 0.02, 1.2, '#c9ced9', [0, 0.6, 0])
    for (let i = 0; i < 40; i++) {
      const turn = i * 2.4
      const up = (i / 39) * 2 - 1
      const wide = Math.sqrt(1 - up * up) * 0.42
      bright.box(
        [0.05, 0.05, 0.05],
        LIGHTS.newyear[i % 3],
        [Math.sin(turn) * wide, 1.6 + up * 0.42, Math.cos(turn) * wide],
        [turn, up, 0],
      )
    }
  }
  const piece = new THREE.Group()
  piece.add(
    new THREE.Mesh(done(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })),
  )
  piece.add(new THREE.Mesh(bright.done(), new THREE.MeshBasicMaterial({ vertexColors: true })))
  piece.position.set(-2.4, 0, feast === 'lunar' ? 0 : LOBBY.depth / 2 - 1.3)
  return piece
}
