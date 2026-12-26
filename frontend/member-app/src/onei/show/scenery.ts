/**
 * The places of Onei's city as painted layers: far skyline, middle distance,
 * the route itself, and the street or water in front. Each layer is painted
 * once per visit and then only moved, so the painting can afford detail.
 * Shapes are the same landmarks as the still scenes in ../plates.tsx.
 */
import type { OneiMark, OneiPlace } from '../story'
import type { OneiWeather } from '../oneiClock'
import { seeded } from './motion'
import { css, mix, type Palette, type Rgb, type Sky } from './palette'
import { SETTINGS } from './settings'
import { GROUND, WATER_LINE, WORLD_W } from './stage'

export type LayerName = 'far' | 'mid' | 'main' | 'front' | 'near'
/** How fast each layer slides against the camera. */
export const PARALLAX: Record<LayerName, number> = {
  far: 0.25,
  mid: 0.55,
  main: 1,
  front: 1,
  near: 1.3,
}
export const LAYER_W: Record<LayerName, number> = {
  far: WORLD_W,
  mid: WORLD_W,
  main: WORLD_W,
  front: WORLD_W,
  near: 640,
}
export const LAYER_H = 180

type Ctx = CanvasRenderingContext2D

interface Brush {
  ctx: Ctx
  p: Palette
  marks: OneiMark[]
  /** The layer's own colors, already pushed into the distance. */
  body: Rgb
  shade: Rgb
  edge: Rgb
  glow: Rgb
  random: () => number
}

function poly(ctx: Ctx, points: Array<[number, number]>): void {
  ctx.beginPath()
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.closePath()
  ctx.fill()
}

function round(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  ctx.fill()
}

/** Lit windows in a grid; most are dark, because the city is asleep. */
function windows(b: Brush, x: number, y: number, w: number, h: number, lit = 0.35): void {
  const { ctx, random } = b
  for (let wy = y + 5; wy < y + h - 6; wy += 9) {
    for (let wx = x + 4; wx < x + w - 5; wx += 7.5) {
      const on = random() < lit
      ctx.fillStyle = on
        ? css(mix(b.glow, b.body, 0.12 + random() * 0.4))
        : css(mix(b.body, b.shade, 0.6))
      round(ctx, wx, wy, 3, 4.6, 0.6)
    }
  }
}

type Roof = 'gable' | 'flat' | 'dome' | 'mansard' | 'tower'

function house(b: Brush, x: number, base: number, w: number, h: number, roof: Roof, lit?: number) {
  const { ctx } = b
  const y = base - h
  const wall = ctx.createLinearGradient(x, 0, x + w, 0)
  wall.addColorStop(0, css(b.edge))
  wall.addColorStop(0.18, css(b.body))
  wall.addColorStop(1, css(b.shade))
  ctx.fillStyle = wall
  ctx.fillRect(x, y, w, h + 1)
  ctx.fillStyle = css(mix(b.shade, b.body, 0.3))
  if (roof === 'gable') {
    poly(ctx, [
      [x - 3, y + 1],
      [x + w / 2, y - w * 0.42],
      [x + w + 3, y + 1],
    ])
    ctx.fillRect(x + w * 0.7, y - w * 0.36, 4, w * 0.3)
  } else if (roof === 'mansard') {
    poly(ctx, [
      [x - 2, y + 1],
      [x + 5, y - 10],
      [x + w - 5, y - 10],
      [x + w + 2, y + 1],
    ])
  } else if (roof === 'dome') {
    ctx.beginPath()
    ctx.ellipse(x + w / 2, y + 1, w * 0.46, w * 0.42, 0, Math.PI, 0)
    ctx.fill()
    ctx.fillRect(x + w / 2 - 0.6, y - w * 0.6, 1.2, w * 0.22)
  } else if (roof === 'tower') {
    poly(ctx, [
      [x - 1.5, y + 1],
      [x + w / 2, y - Math.min(30, w * 1.1)],
      [x + w + 1.5, y + 1],
    ])
  } else {
    ctx.fillRect(x - 1.5, y - 2, w + 3, 3)
    ctx.fillRect(x + w * 0.2, y - 8, 5, 7)
    ctx.fillRect(x + w * 0.65, y - 14, 0.9, 13)
  }
  windows(b, x, y, w, h, lit)
}

function skyline(
  b: Brush,
  base: number,
  low: number,
  high: number,
  roofs: Roof[],
  lit = 0.3,
): void {
  let x = -12
  while (x < WORLD_W + 10) {
    const w = 20 + b.random() * 24
    const h = low + b.random() * (high - low)
    house(b, x, base, w, h, roofs[Math.floor(b.random() * roofs.length)], lit)
    x += w + (b.random() < 0.3 ? 6 : -1)
  }
}

function hills(b: Brush, base: number, height: number, step: number): void {
  const { ctx } = b
  ctx.fillStyle = css(b.body)
  ctx.beginPath()
  ctx.moveTo(-10, LAYER_H)
  ctx.lineTo(-10, base)
  for (let x = -10; x < WORLD_W + step; x += step) {
    ctx.quadraticCurveTo(x + step / 2, base - height * (0.5 + b.random()), x + step, base)
  }
  ctx.lineTo(WORLD_W + 20, LAYER_H)
  ctx.fill()
}

function pine(b: Brush, x: number, base: number, h: number): void {
  const { ctx } = b
  ctx.fillStyle = css(mix(b.shade, b.p.leaf, 0.12))
  ctx.fillRect(x - 1, base - h * 0.2, 2, h * 0.2)
  for (let i = 0; i < 4; i += 1) {
    const y = base - h * 0.12 - i * h * 0.2
    const w = h * (0.27 - i * 0.05)
    ctx.fillStyle = css(mix(b.body, b.p.leaf, 0.16 + i * 0.05))
    ctx.beginPath()
    ctx.moveTo(x - w, y)
    ctx.quadraticCurveTo(x - w * 0.3, y - h * 0.1, x, y - h * 0.34)
    ctx.quadraticCurveTo(x + w * 0.3, y - h * 0.1, x + w, y)
    ctx.quadraticCurveTo(x, y - h * 0.05, x - w, y)
    ctx.fill()
  }
}

function crown(b: Brush, x: number, y: number, r: number): void {
  const { ctx } = b
  for (let i = 0; i < 9; i += 1) {
    const a = (i / 9) * Math.PI * 2
    ctx.fillStyle = css(mix(b.body, b.p.leaf, 0.22 + (i % 3) * 0.09))
    ctx.beginPath()
    ctx.arc(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.42, r * 0.52, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = css(mix(b.body, b.p.leaf, 0.5))
  ctx.beginPath()
  ctx.arc(x - r * 0.2, y - r * 0.28, r * 0.5, 0, Math.PI * 2)
  ctx.fill()
}

/** Old stone: courses of blocks with a lighter top edge. */
function stonework(b: Brush, x: number, y: number, w: number, h: number): void {
  const { ctx, random } = b
  ctx.fillStyle = css(b.body)
  ctx.fillRect(x, y, w, h)
  let line = 0
  for (let cy = y + 1.5; cy < y + h; cy += 6) {
    for (let cx = x - (line % 2) * 7; cx < x + w; cx += 14) {
      const left = Math.max(x + 0.5, cx + 0.5)
      const right = Math.min(x + w - 0.5, cx + 13.3)
      if (right - left < 1) continue
      ctx.fillStyle = css(mix(b.body, random() < 0.5 ? b.edge : b.shade, random() * 0.4))
      round(ctx, left, cy, right - left, Math.min(5.2, y + h - cy), 0.8)
    }
    line += 1
  }
  ctx.fillStyle = css(b.edge)
  ctx.fillRect(x, y, w, 1.2)
}

function street(b: Brush): void {
  const { ctx, random } = b
  const fall = ctx.createLinearGradient(0, GROUND, 0, LAYER_H)
  fall.addColorStop(0, css(mix(b.body, b.edge, 0.3)))
  fall.addColorStop(1, css(b.shade))
  ctx.fillStyle = fall
  ctx.fillRect(0, GROUND - 1, WORLD_W, LAYER_H - GROUND + 1)
  for (let y = GROUND + 9; y < LAYER_H; y += 4) {
    const depth = (y - GROUND) / 40
    for (let x = ((y * 7) % 9) - 9; x < WORLD_W; x += 8 + depth * 5) {
      ctx.fillStyle = css(mix(b.body, random() < 0.5 ? b.edge : b.shade, random() * 0.6), 0.55)
      round(ctx, x, y, 6 + depth * 5, 2.6, 1.2)
    }
  }
  // The curb between the route and the street.
  ctx.fillStyle = css(mix(b.edge, b.p.pale, 0.08))
  ctx.fillRect(0, GROUND + 5, WORLD_W, 1.4)
  ctx.fillStyle = css(b.shade)
  ctx.fillRect(0, GROUND + 6.4, WORLD_W, 2.2)
}

function rails(b: Brush): void {
  const { ctx } = b
  for (const y of [GROUND + 23, GROUND + 28]) {
    ctx.fillStyle = css(b.shade)
    ctx.fillRect(0, y + 0.8, WORLD_W, 1)
    ctx.fillStyle = css(mix(b.edge, b.p.pale, 0.3))
    ctx.fillRect(0, y, WORLD_W, 0.8)
  }
}

function wire(b: Brush, y: number, breakAt: number | null): void {
  const { ctx } = b
  ctx.strokeStyle = css(mix(b.edge, b.p.pale, 0.25))
  ctx.lineWidth = 0.7
  for (let x = 0; x < WORLD_W; x += 120) {
    ctx.fillStyle = css(mix(b.shade, b.edge, 0.4))
    ctx.fillRect(x + 8, y - 4, 2, GROUND - y + 5)
    ctx.fillRect(x + 8, y - 2, 12, 1.2)
    ctx.beginPath()
    if (breakAt !== null && x === breakAt) {
      ctx.moveTo(x + 18, y)
      ctx.quadraticCurveTo(x + 40, y + 10, x + 46, y + 52)
      ctx.moveTo(x + 138, y)
      ctx.quadraticCurveTo(x + 108, y + 12, x + 100, y + 60)
    } else {
      ctx.moveTo(x + 18, y)
      ctx.quadraticCurveTo(x + 78, y + 9, x + 138, y)
    }
    ctx.stroke()
  }
}

function boatyard(b: Brush, base: number): void {
  for (const x of [30, 210, 372]) {
    const { ctx } = b
    ctx.fillStyle = css(b.body)
    ctx.fillRect(x, base - 58, 1.4, 58)
    poly(ctx, [
      [x + 3, base - 54],
      [x + 26, base - 14],
      [x + 3, base - 12],
    ])
    ctx.beginPath()
    ctx.moveTo(x - 20, base - 9)
    ctx.quadraticCurveTo(x + 4, base + 8, x + 34, base - 9)
    ctx.fill()
  }
}

function shelves(b: Brush, x: number, y: number, w: number, h: number): void {
  const { ctx, random } = b
  ctx.fillStyle = css(b.shade)
  ctx.fillRect(x, y, w, h)
  const spines = [b.p.accent, b.p.accent2, b.p.info, b.p.danger, b.p.warm]
  for (let sy = y + 2; sy < y + h - 8; sy += 12) {
    for (let sx = x + 2; sx < x + w - 3;) {
      const thick = 2 + random() * 2.4
      const tall = 7 + random() * 3
      ctx.fillStyle = css(
        mix(b.body, spines[Math.floor(random() * spines.length)], 0.2 + random() * 0.2),
      )
      ctx.fillRect(sx, sy + 10 - tall, thick - 0.4, tall)
      sx += thick
    }
    ctx.fillStyle = css(b.edge)
    ctx.fillRect(x, sy + 10, w, 1.3)
  }
}

const BACK: Record<OneiPlace, { far: (b: Brush) => void; mid: (b: Brush) => void }> = {
  harbor: {
    far: (b) => skyline(b, 132, 18, 46, ['gable', 'tower', 'flat', 'dome']),
    mid: (b) => {
      skyline(b, 140, 16, 34, ['gable', 'mansard', 'gable'], 0.4)
      boatyard(b, 142)
    },
  },
  gate: {
    far: (b) => skyline(b, 134, 34, 78, ['tower', 'flat', 'mansard']),
    mid: (b) => skyline(b, 142, 24, 48, ['mansard', 'gable', 'dome']),
  },
  archive: {
    far: (b) => skyline(b, 134, 40, 82, ['dome', 'tower', 'mansard']),
    mid: (b) => skyline(b, 142, 40, 66, ['mansard', 'dome'], 0.5),
  },
  arcade: {
    far: (b) => skyline(b, 134, 40, 92, ['flat', 'flat', 'tower'], 0.45),
    mid: (b) => skyline(b, 142, 34, 62, ['flat', 'mansard'], 0.5),
  },
  tramyard: {
    far: (b) => skyline(b, 134, 24, 60, ['flat', 'tower', 'gable']),
    mid: (b) => {
      const { ctx } = b
      for (let x = 10; x < WORLD_W; x += 118) {
        house(b, x, 142, 92, 34, 'flat', 0.15)
        ctx.fillStyle = css(b.body)
        for (let i = 0; i < 3; i += 1) {
          poly(ctx, [
            [x + i * 31, 108],
            [x + i * 31 + 22, 92],
            [x + i * 31 + 31, 108],
          ])
        }
      }
    },
  },
  market: {
    far: (b) => {
      hills(b, 118, 38, 90)
      skyline(b, 134, 16, 40, ['gable', 'dome'])
    },
    mid: (b) => {
      for (let x = 6; x < WORLD_W; x += 54) crown(b, x + b.random() * 14, 102, 26)
      skyline(b, 142, 14, 30, ['gable', 'mansard'], 0.5)
    },
  },
  observatory: {
    far: (b) => hills(b, 122, 52, 130),
    mid: (b) => {
      hills(b, 132, 34, 104)
      skyline(b, 146, 10, 22, ['gable', 'flat'], 0.5)
    },
  },
  tidal: {
    far: (b) => skyline(b, 134, 30, 66, ['dome', 'tower', 'dome']),
    mid: (b) => {
      for (let x = 14; x < WORLD_W; x += 96) {
        house(b, x, 144, 64, 46, 'dome', 0)
        const { ctx } = b
        for (let i = 0; i < 3; i += 1) {
          ctx.fillStyle = css(mix(b.glow, b.body, 0.35 + i * 0.15))
          ctx.beginPath()
          ctx.roundRect(x + 8 + i * 18, 110, 11, 26, [6, 6, 0, 0])
          ctx.fill()
        }
      }
    },
  },
  docks: {
    far: (b) => skyline(b, 134, 14, 40, ['gable', 'flat', 'gable']),
    mid: (b) => {
      skyline(b, 142, 18, 30, ['gable'], 0.35)
      const { ctx } = b
      ctx.strokeStyle = css(b.body)
      ctx.lineWidth = 2
      for (const x of [104, 330]) {
        ctx.beginPath()
        ctx.moveTo(x, 142)
        ctx.lineTo(x, 64)
        ctx.lineTo(x + 44, 56)
        ctx.moveTo(x, 80)
        ctx.lineTo(x + 24, 60)
        ctx.moveTo(x + 40, 57)
        ctx.lineTo(x + 40, 84)
        ctx.stroke()
      }
    },
  },
  grove: {
    far: (b) => {
      hills(b, 118, 44, 110)
      for (let x = 0; x < WORLD_W; x += 15) pine(b, x + b.random() * 8, 134, 34 + b.random() * 24)
    },
    mid: (b) => {
      for (let x = 4; x < WORLD_W; x += 27) pine(b, x + b.random() * 12, 146, 54 + b.random() * 34)
    },
  },
  orchard: {
    far: (b) => skyline(b, 134, 30, 70, ['gable', 'dome', 'tower']),
    mid: (b) => skyline(b, 146, 30, 48, ['gable', 'mansard', 'gable'], 0.45),
  },
  lighthouse: {
    far: (b) => hills(b, 134, 14, 70),
    mid: (b) => {
      const { ctx } = b
      ctx.fillStyle = css(b.body)
      for (const [x, w, h] of [
        [40, 70, 14],
        [190, 46, 9],
        [330, 90, 18],
      ]) {
        ctx.beginPath()
        ctx.ellipse(x + w / 2, 143, w / 2, h, 0, Math.PI, 0)
        ctx.fill()
      }
    },
  },
}

/** What stands on the route itself, behind Onei. */
const ROUTE: Record<OneiPlace, (b: Brush) => void> = {
  harbor: (b) => {
    const { ctx, p } = b
    ctx.fillStyle = css(b.shade)
    ctx.beginPath()
    ctx.moveTo(178, 150)
    ctx.quadraticCurveTo(196, 126, 240, 124)
    ctx.quadraticCurveTo(288, 126, 304, 150)
    ctx.fill()
    ctx.fillStyle = css(b.edge)
    ctx.beginPath()
    ctx.ellipse(236, 128, 34, 4, -0.03, Math.PI, 0)
    ctx.fill()
    if (b.marks.includes('harbor-sprout') || b.marks.includes('harbor-seedling')) {
      const grown = b.marks.includes('harbor-sprout')
      const top = grown ? 92 : 122
      ctx.strokeStyle = css(p.leaf)
      ctx.lineWidth = grown ? 2 : 1.2
      ctx.beginPath()
      ctx.moveTo(284, 142)
      ctx.quadraticCurveTo(276, (142 + top) / 2, 285, top)
      ctx.stroke()
      crown(b, 281, top + (grown ? 14 : 4), grown ? 5 : 2.5)
      if (grown) halo(ctx, p.leaf, 285, top, 16, 0.5)
      ctx.fillStyle = css(mix(p.warm, p.leaf, 0.3))
      ctx.beginPath()
      ctx.arc(285, top, grown ? 3.6 : 1.2, 0, Math.PI * 2)
      ctx.fill()
    }
  },
  gate: (b) => {
    stonework(b, 176, 74, 18, 68)
    stonework(b, 286, 74, 18, 68)
    if (b.marks.includes('gate-wire')) wire(b, 62, null)
  },
  archive: (b) => {
    for (let i = 0; i < 5; i += 1) {
      const y = GROUND - 8 - i * 9
      stonework(b, 20 + i * 92, y, WORLD_W - 20 - i * 92, 10)
      if (i > 0) shelves(b, 36 + i * 92, y - 26, 52, 26)
    }
  },
  arcade: (b) => {
    const { ctx, p } = b
    for (let i = 0; i < 5; i += 1) {
      const x = 4 + i * 96
      house(b, x, GROUND + 1, 88, 60, 'flat', 0)
      ctx.fillStyle = css(b.shade)
      round(ctx, x + 8, GROUND - 44, 72, 45, 3)
      const hue = p.hues[i % 5]
      for (let s = 0; s < 8; s += 1) {
        ctx.fillStyle = css(mix(b.body, s % 2 ? hue : p.pale, 0.4))
        ctx.beginPath()
        ctx.roundRect(x + 4 + s * 10, GROUND - 50, 10, 10, [0, 0, 5, 5])
        ctx.fill()
      }
    }
  },
  tramyard: (b) => {
    const { ctx } = b
    wire(b, 66, b.marks.includes('tram-wire') ? null : 120)
    ctx.strokeStyle = css(b.body)
    ctx.lineWidth = 5
    ctx.beginPath()
    ctx.moveTo(352, GROUND + 1)
    ctx.lineTo(352, 104)
    ctx.quadraticCurveTo(400, 82, 448, 104)
    ctx.lineTo(448, GROUND + 1)
    ctx.stroke()
    ctx.fillStyle = css(b.shade, 0.7)
    ctx.fillRect(355, 106, 90, GROUND - 105)
  },
  market: (b) => {
    const { ctx, p } = b
    for (const [i, x] of [102, 196, 290, 384].entries()) {
      ctx.fillStyle = css(b.shade)
      ctx.fillRect(x - 24, GROUND - 32, 2, 33)
      ctx.fillRect(x + 22, GROUND - 32, 2, 33)
      house(b, x - 23, GROUND + 1, 46, 15, 'flat', 0)
      const goods = [p.danger, p.warm, p.leaf, p.accent2]
      for (let k = 0; k < 9; k += 1) {
        ctx.fillStyle = css(mix(b.body, goods[(i + (k >> 1)) % 4], 0.5))
        ctx.beginPath()
        ctx.arc(x - 18 + k * 4.5, GROUND - 17, 2.6, 0, Math.PI * 2)
        ctx.fill()
      }
      for (let k = -4; k <= 4; k += 1) {
        ctx.fillStyle = css(mix(b.body, p.leaf, 0.45 + (k & 1) * 0.16))
        ctx.beginPath()
        ctx.ellipse(x + k * 6.4, GROUND - 32 + Math.abs(k) * 1.4, 7, 3.4, k * 0.2, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    if (b.marks.includes('market-fruit')) {
      for (let k = 0; k < 6; k += 1) {
        const [x, y] = [372 + (k % 3) * 10, GROUND - 20 - Math.floor(k / 3) * 7]
        halo(ctx, p.warm, x, y, 9, 0.5)
        ctx.fillStyle = css(mix(p.warm, p.danger, 0.2))
        ctx.beginPath()
        ctx.arc(x, y, 3, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  },
  observatory: (b) => {
    const { ctx } = b
    ctx.fillStyle = css(b.body)
    ctx.beginPath()
    ctx.moveTo(300, GROUND + 1)
    ctx.quadraticCurveTo(340, 122, 356, 118)
    ctx.lineTo(WORLD_W, 114)
    ctx.lineTo(WORLD_W, GROUND + 1)
    ctx.fill()
    stonework(b, 366, 90, 76, 28)
    const dome = ctx.createRadialGradient(390, 66, 4, 404, 90, 40)
    dome.addColorStop(0, css(mix(b.edge, b.p.pale, 0.2)))
    dome.addColorStop(1, css(b.shade))
    ctx.fillStyle = dome
    ctx.beginPath()
    ctx.arc(404, 91, 34, Math.PI, 0)
    ctx.fill()
    ctx.fillStyle = css(mix(b.glow, b.shade, 0.55))
    ctx.beginPath()
    ctx.ellipse(420, 78, 5, 15, 0.42, 0, Math.PI * 2)
    ctx.fill()
  },
  tidal: (b) => {
    for (const x of [22, 204, 386]) {
      stonework(b, x, 72, 8, 78)
      stonework(b, x + 64, 72, 8, 78)
      stonework(b, x - 4, 64, 80, 9)
    }
    if (b.marks.includes('tidal-causeway')) stonework(b, 0, GROUND - 1, WORLD_W, 12)
  },
  docks: (b) => {
    const { ctx, p } = b
    ctx.fillStyle = css(mix(b.body, p.warm, 0.1))
    for (let x = 0; x < WORLD_W; x += 11) {
      ctx.fillStyle = css(mix(mix(b.body, p.warm, 0.1), b.shade, b.random() * 0.5))
      ctx.fillRect(x, GROUND - 6, 10.4, 5)
    }
    for (let x = 12; x < WORLD_W; x += 62) {
      ctx.fillStyle = css(b.shade)
      ctx.fillRect(x, GROUND - 14, 4, 30)
    }
  },
  grove: (b) => {
    const { ctx, p } = b
    for (const x of [16, 100, 196, 292, 386, 470]) pine(b, x, GROUND + 2, 74)
    ctx.strokeStyle = css(mix(b.edge, p.pale, 0.2))
    ctx.lineWidth = 0.9
    for (const x of [78, 172, 266, 360, 454]) {
      const top = 44
      ctx.beginPath()
      ctx.moveTo(x - 6, GROUND)
      ctx.lineTo(x, top)
      ctx.lineTo(x + 6, GROUND)
      for (let i = 0; i < 7; i += 1) {
        const y = GROUND - i * 13
        const w = 6 * (1 - i / 7.4)
        const next = 6 * (1 - (i + 1) / 7.4)
        ctx.moveTo(x - w, y)
        ctx.lineTo(x + next, y - 13)
        ctx.moveTo(x + w, y)
        ctx.lineTo(x - next, y - 13)
      }
      ctx.stroke()
    }
  },
  orchard: (b) => {
    const { ctx } = b
    for (const [i, [x, y]] of SETTINGS.orchard.lamps.entries()) {
      house(b, x - 38, GROUND + 1, 76, 14 + (i % 2) * 7, 'flat', 0)
      ctx.strokeStyle = css(b.shade)
      ctx.lineWidth = 3.4
      ctx.beginPath()
      ctx.moveTo(x - 2, GROUND - 14)
      ctx.quadraticCurveTo(x + 3, y + 10, x - 3, y - 8)
      ctx.stroke()
      crown(b, x, y - 13, 23)
    }
  },
  lighthouse: (b) => {
    const { ctx } = b
    stonework(b, 0, GROUND - 4, WORLD_W, 14)
    ctx.fillStyle = css(b.shade)
    ctx.beginPath()
    ctx.ellipse(406, GROUND + 4, 54, 24, 0, Math.PI, 0)
    ctx.fill()
    const wall = ctx.createLinearGradient(388, 0, 422, 0)
    wall.addColorStop(0, css(mix(b.edge, b.p.pale, 0.24)))
    wall.addColorStop(1, css(b.shade))
    ctx.fillStyle = wall
    poly(ctx, [
      [386, 130],
      [393, 66],
      [415, 66],
      [422, 130],
    ])
    ctx.fillStyle = css(mix(b.body, b.p.danger, 0.4))
    poly(ctx, [
      [389.4, 98],
      [391, 84],
      [417, 84],
      [418.6, 98],
    ])
    ctx.fillStyle = css(b.shade)
    ctx.fillRect(388, 64, 32, 3)
    ctx.fillRect(394, 47, 1.4, 18)
    ctx.fillRect(413, 47, 1.4, 18)
    poly(ctx, [
      [391, 48],
      [404, 36],
      [417, 48],
    ])
  },
}

function water(b: Brush): void {
  const { ctx, p } = b
  const fall = ctx.createLinearGradient(0, WATER_LINE, 0, LAYER_H)
  fall.addColorStop(0, css(mix(mix(p.night, p.info, 0.24), p.accent, 0.08)))
  fall.addColorStop(1, css(mix(p.night, p.info, 0.05)))
  ctx.fillStyle = fall
  ctx.fillRect(0, WATER_LINE, WORLD_W, LAYER_H - WATER_LINE)
}

/** Dark shapes right in front of the viewer, so the picture has depth. */
function foreground(b: Brush, place: OneiPlace): void {
  const { ctx, random } = b
  ctx.fillStyle = css(mix(b.p.night, [0, 0, 0], 0.45), 0.94)
  if (SETTINGS[place].water) {
    for (const x of [30, 200, 430, 600]) {
      ctx.fillRect(x, 160, 5, 24)
      round(ctx, x - 1.5, 157, 8, 4, 1.5)
      ctx.lineWidth = 1.2
      ctx.strokeStyle = ctx.fillStyle
      ctx.beginPath()
      ctx.moveTo(x + 4, 163)
      ctx.quadraticCurveTo(x + 40, 178, x + 78, 184)
      ctx.stroke()
    }
    return
  }
  for (let x = -6; x < 640; x += 3 + random() * 5) {
    const clump = Math.sin(x * 0.021 + 1.3) + Math.sin(x * 0.047)
    if (clump < 0.75) continue
    const h = 5 + random() * 11
    ctx.beginPath()
    ctx.moveTo(x - 1.6, 181)
    ctx.quadraticCurveTo(x, 181 - h * 0.6, x + (random() - 0.5) * 9, 180 - h)
    ctx.quadraticCurveTo(x + 1.5, 181 - h * 0.5, x + 1.8, 181)
    ctx.fill()
  }
}

/** A soft round light. */
export function halo(ctx: Ctx, color: Rgb, x: number, y: number, r: number, alpha: number): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r)
  // An eased falloff, so the edge of the light never shows as a ring.
  for (let i = 0; i <= 8; i += 1) g.addColorStop(i / 8, css(color, alpha * (1 - i / 8) ** 2.4))
  ctx.fillStyle = g
  ctx.fillRect(x - r, y - r, r * 2, r * 2)
}

function snowCaps(ctx: Ctx, p: Palette, name: LayerName): void {
  // Snow lies on whatever has already been painted: shift the shape up and keep the difference.
  const copy = document.createElement('canvas')
  copy.width = ctx.canvas.width
  copy.height = ctx.canvas.height
  const c = copy.getContext('2d')
  if (!c) return
  const lift = (name === 'main' ? 2.2 : 1.5) * (ctx.canvas.height / LAYER_H)
  c.drawImage(ctx.canvas, 0, 0)
  c.globalCompositeOperation = 'source-in'
  c.fillStyle = css(mix(p.pale, p.info, 0.25), name === 'far' ? 0.35 : 0.7)
  c.fillRect(0, 0, copy.width, copy.height)
  c.globalCompositeOperation = 'destination-out'
  c.drawImage(ctx.canvas, 0, lift)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(copy, 0, 0)
  ctx.restore()
}

export function paintLayer(
  ctx: Ctx,
  name: LayerName,
  look: { place: OneiPlace; marks: OneiMark[]; weather: OneiWeather; sky: Sky; p: Palette },
): void {
  const { place, marks, weather, sky, p } = look
  const snow = weather === 'snow'
  const haze = { far: 0.62, mid: 0.36, main: 0.1, front: 0.05, near: 0 }[name]
  const solid = mix(p.night, p.surface, 0.75)
  const body = mix(solid, sky.low, haze)
  const b: Brush = {
    ctx,
    p,
    marks,
    body,
    shade: mix(body, p.night, 0.5),
    edge: mix(body, sky.low, 0.3),
    glow: p.warm,
    random: seeded(place.length * 977 + place.charCodeAt(0) * 131 + name.charCodeAt(0)),
  }
  if (name === 'far') {
    if (marks.includes('far-beacon') && place !== 'observatory') {
      ctx.fillStyle = css(mix(body, sky.mid, 0.4))
      ctx.beginPath()
      ctx.ellipse(400, 134, 90, 62, 0, Math.PI, 0)
      ctx.arc(400, 74, 9, Math.PI, 0)
      ctx.fill()
      halo(ctx, p.warm, 400, 64, 16, 0.8)
    }
    BACK[place].far(b)
  } else if (name === 'mid') {
    BACK[place].mid(b)
    // Mist pools at the foot of the distance and lifts Onei off it.
    const mist = ctx.createLinearGradient(0, 92, 0, 146)
    mist.addColorStop(0, css(sky.low, 0))
    mist.addColorStop(1, css(sky.low, weather === 'fog' ? 0.8 : 0.42))
    ctx.fillStyle = mist
    ctx.fillRect(0, 92, WORLD_W, 90)
  } else if (name === 'main') {
    ROUTE[place](b)
  } else if (name === 'front') {
    if (SETTINGS[place].water) water(b)
    else street(b)
    if (SETTINGS[place].rails) rails(b)
    if (snow && !SETTINGS[place].water) {
      const lie = ctx.createLinearGradient(0, GROUND, 0, LAYER_H)
      lie.addColorStop(0, css(mix(p.pale, p.info, 0.25), 0.62))
      lie.addColorStop(1, css(mix(p.pale, p.info, 0.3), 0.22))
      ctx.fillStyle = lie
      ctx.fillRect(0, GROUND - 1, WORLD_W, 42)
    }
  } else {
    foreground(b, place)
  }
  if (snow && (name === 'far' || name === 'mid' || name === 'main')) snowCaps(ctx, p, name)
}
