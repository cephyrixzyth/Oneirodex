import * as THREE from 'three'
import type { Finish, Style } from '../api/arcade'

/** Everything drawn on a cabinet. Shapes and colours only: no real artwork ships with the arcade. */

export function canvasTexture(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return { canvas, context: canvas.getContext('2d'), texture }
}
export type Drawing = ReturnType<typeof canvasTexture>

type Source = CanvasImageSource & { width: number; height: number }

/** Fills the whole canvas with a picture, cutting off what sticks out. */
export function drawCovering(context: CanvasRenderingContext2D, picture: Source) {
  const { width, height } = context.canvas
  const fit = Math.max(width / picture.width, height / picture.height)
  const w = picture.width * fit
  const h = picture.height * fit
  context.drawImage(picture, (width - w) / 2, (height - h) / 2, w, h)
}

/** The same row of numbers for the same seed. */
export function dice(seed: number) {
  let value = (seed % 2147483646) + 1
  return () => (value = (value * 16807) % 2147483647) / 2147483647
}

function pattern(
  context: CanvasRenderingContext2D,
  style: Style,
  color: string,
  next: () => number,
) {
  const { width, height } = context.canvas
  context.fillStyle = context.strokeStyle = color
  if (style === 'stripes') {
    context.lineWidth = width * 0.09
    for (let i = 0; i < 3; i++) {
      context.beginPath()
      context.moveTo(-width * 0.2, height * (0.85 - i * 0.12))
      context.quadraticCurveTo(
        width * 0.55,
        height * (0.8 - i * 0.12),
        width * 1.2,
        -height * 0.1 + i * 30,
      )
      context.stroke()
    }
  } else if (style === 'burst') {
    const x = width * 0.5
    const y = height * 0.36
    for (let i = 0; i < 18; i++) {
      const from = (i / 18) * Math.PI * 2
      context.beginPath()
      context.moveTo(x, y)
      context.lineTo(x + Math.cos(from) * height, y + Math.sin(from) * height)
      context.lineTo(x + Math.cos(from + 0.17) * height, y + Math.sin(from + 0.17) * height)
      context.fill()
    }
  } else if (style === 'grid') {
    context.lineWidth = 4
    const horizon = height * 0.42
    for (let i = -6; i <= 6; i++) {
      context.beginPath()
      context.moveTo(width / 2 + i * 12, horizon)
      context.lineTo(width / 2 + i * 90, height)
      context.stroke()
    }
    for (let i = 0; i < 8; i++) {
      const y = horizon + (height - horizon) * (i / 8) ** 2
      context.fillRect(0, y, width, 4)
    }
    context.beginPath()
    context.arc(width / 2, horizon, width * 0.3, Math.PI, 0)
    context.fill()
  } else if (style === 'waves') {
    for (let row = 0; row < 7; row++) {
      context.beginPath()
      const y = height * (0.35 + row * 0.1)
      context.moveTo(0, y)
      for (let x = 0; x <= width; x += 8) context.lineTo(x, y + Math.sin(x / 26 + row) * 13)
      context.lineTo(width, y + 18)
      for (let x = width; x >= 0; x -= 8) context.lineTo(x, y + 18 + Math.sin(x / 26 + row) * 13)
      context.fill()
    }
  } else if (style === 'stars') {
    for (let i = 0; i < 26; i++) star(context, next() * width, next() * height, 6 + next() * 24)
  } else if (style === 'checks') {
    const size = width / 6
    for (let row = 0; row * size < height * 0.45; row++)
      for (let column = 0; column < 6; column++)
        if ((row + column) % 2)
          context.fillRect(column * size, height - (row + 1) * size, size, size)
  } else if (style === 'bolts') {
    for (const [x, y, size] of [
      [0.2, 0.08, 1],
      [0.62, 0.34, 0.7],
      [0.12, 0.6, 0.6],
    ]) {
      const s = size * width * 0.5
      context.beginPath()
      context.moveTo(x * width + s * 0.55, y * height)
      context.lineTo(x * width, y * height + s)
      context.lineTo(x * width + s * 0.4, y * height + s)
      context.lineTo(x * width + s * 0.15, y * height + s * 1.9)
      context.lineTo(x * width + s * 0.95, y * height + s * 0.75)
      context.lineTo(x * width + s * 0.5, y * height + s * 0.75)
      context.lineTo(x * width + s * 0.95, y * height)
      context.fill()
    }
  }
}

function star(context: CanvasRenderingContext2D, x: number, y: number, size: number) {
  context.beginPath()
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 ? size * 0.42 : size
    const angle = (i / 10) * Math.PI * 2 - Math.PI / 2
    context.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius)
  }
  context.fill()
}

export interface SideArt {
  name: string
  color: string
  color2: string
  style: Style
  finish: Finish
  seed: number
}

/** The side of a cabinet, front to the right and top up. */
export function drawSide(context: CanvasRenderingContext2D, art: SideArt, picture?: Source) {
  const { width, height } = context.canvas
  const next = dice(art.seed)
  context.save()
  context.fillStyle = art.color
  context.fillRect(0, 0, width, height)
  if (art.finish === 'wood') {
    // Planks from front to back, with the grain along them.
    for (let y = 0; y < height; y += 3) {
      context.fillStyle = `rgb(${next() < 0.5 ? '30 14 4' : '255 214 160'} / ${next() * 0.16})`
      context.fillRect(0, y + Math.sin(y / 9) * 2, width, 1 + next() * 2)
    }
  }
  if (picture) drawCovering(context, picture)
  else {
    context.globalAlpha = art.finish === 'wood' ? 0.55 : 0.92
    pattern(context, art.style, art.color2, next)
    context.globalAlpha = 1
    // The name climbs up the side, as on many real machines.
    context.translate(width * 0.36, height * 0.9)
    context.rotate(-Math.PI / 2)
    fitFont(context, art.name, height * 0.62, 64, 20, '900 italic')
    context.lineJoin = 'round'
    context.lineWidth = 12
    context.strokeStyle = 'rgb(0 0 0 / 70%)'
    context.strokeText(art.name, 0, 0, height * 0.66)
    context.fillStyle = '#fff'
    context.fillText(art.name, 0, 0, height * 0.66)
  }
  context.restore()
  if (art.finish === 'metal')
    for (let y = 0; y < height; y += 2) {
      context.fillStyle = `rgb(255 255 255 / ${next() * 0.09})`
      context.fillRect(0, y, width, 1)
    }
  if (art.finish === 'worn') wear(context, next)
}

/** Scratches, bare corners and a bit of dirt near the floor. */
function wear(context: CanvasRenderingContext2D, next: () => number) {
  const { width, height } = context.canvas
  context.lineWidth = 1.4
  for (let i = 0; i < 46; i++) {
    const x = next() * width
    const y = next() * height
    context.strokeStyle = `rgb(235 225 205 / ${0.15 + next() * 0.4})`
    context.beginPath()
    context.moveTo(x, y)
    context.lineTo(x + (next() - 0.5) * 70, y + (next() - 0.3) * 46)
    context.stroke()
  }
  context.fillStyle = 'rgb(150 120 86 / 80%)'
  for (let i = 0; i < 30; i++) {
    context.beginPath()
    const low = next() < 0.6
    context.arc(low ? next() * width : width, low ? height : next() * height, 2 + next() * 10, 0, 7)
    context.fill()
  }
  const dirt = context.createLinearGradient(0, height * 0.6, 0, height)
  dirt.addColorStop(0, 'rgb(20 14 8 / 0%)')
  dirt.addColorStop(1, 'rgb(20 14 8 / 60%)')
  context.fillStyle = dirt
  context.fillRect(0, height * 0.6, width, height * 0.4)
}

/** Sets the largest font that fits; the canvas shrinks what still does not. */
export function fitFont(
  context: CanvasRenderingContext2D,
  text: string,
  width: number,
  largest: number,
  smallest: number,
  weight = '800',
) {
  let size = largest
  const set = () => {
    context.font = `${weight} ${size}px system-ui, sans-serif`
  }
  set()
  while (size > smallest && context.measureText(text).width > width) {
    size -= 4
    set()
  }
}

export function drawMarquee(
  context: CanvasRenderingContext2D,
  art: { name: string; color: string; color2: string; number?: number },
  picture?: Source,
) {
  const { width, height } = context.canvas
  if (picture) {
    context.fillStyle = '#000'
    context.fillRect(0, 0, width, height)
    drawCovering(context, picture)
  } else {
    const shine = context.createLinearGradient(0, 0, width, height)
    shine.addColorStop(0, art.color)
    shine.addColorStop(0.5, art.color2)
    shine.addColorStop(1, art.color)
    context.fillStyle = shine
    context.fillRect(0, 0, width, height)
    context.fillStyle = 'rgb(255 255 255 / 10%)'
    for (let x = -height; x < width; x += 46) {
      context.beginPath()
      context.moveTo(x, height)
      context.lineTo(x + height, 0)
      context.lineTo(x + height + 16, 0)
      context.lineTo(x + 16, height)
      context.fill()
    }
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    fitFont(context, art.name, width - 48, 74, 28)
    context.lineWidth = 9
    context.lineJoin = 'round'
    context.strokeStyle = 'rgb(0 0 0 / 65%)'
    context.strokeText(art.name, width / 2, height / 2, width - 40)
    context.fillStyle = '#fff'
    context.fillText(art.name, width / 2, height / 2, width - 40)
  }
  if (art.number) {
    context.textAlign = 'right'
    context.textBaseline = 'alphabetic'
    context.font = '800 26px system-ui, sans-serif'
    context.lineWidth = 6
    context.strokeStyle = '#000'
    context.strokeText(String(art.number), width - 12, height - 12)
    context.fillStyle = '#ffd84a'
    context.fillText(String(art.number), width - 12, height - 12)
  }
}

/** The frame around the screen; the screen itself hangs in front of its middle. */
export function drawBezel(
  context: CanvasRenderingContext2D,
  art: { color: string; color2: string },
  picture?: Source,
) {
  const { width, height } = context.canvas
  context.fillStyle = '#0a0b10'
  context.fillRect(0, 0, width, height)
  if (picture) {
    drawCovering(context, picture)
    return
  }
  context.lineWidth = 5
  for (const [color, inset] of [
    [art.color2, 9],
    [art.color, 18],
  ] as const) {
    context.strokeStyle = color
    context.beginPath()
    context.roundRect(inset, inset, width - inset * 2, height - inset * 2, 20)
    context.stroke()
  }
}

/** The screen of a cabinet nobody plays: a picture, and what to do. */
export function drawIdle(
  context: CanvasRenderingContext2D,
  lines: { title: string; prompt: string; note?: string },
  hue: number,
  picture?: Source,
) {
  const { width, height } = context.canvas
  context.fillStyle = `hsl(${hue} 55% 8%)`
  context.fillRect(0, 0, width, height)
  context.textAlign = 'center'
  context.textBaseline = 'alphabetic'
  if (picture && picture.width && picture.height) {
    const fit = Math.min((width - 24) / picture.width, (height - 62) / picture.height)
    const w = picture.width * fit
    const h = picture.height * fit
    context.drawImage(picture, (width - w) / 2, 10 + (height - 62 - h) / 2, w, h)
  } else {
    context.fillStyle = `hsl(${hue} 90% 70%)`
    wrap(context, lines.title, width - 40, 34, 4).forEach((line, i, all) =>
      context.fillText(line, width / 2, height / 2 - 10 + (i - (all.length - 1) / 2) * 38),
    )
  }
  context.font = '700 24px ui-monospace, monospace'
  context.fillStyle = '#ffd84a'
  context.fillText(lines.prompt, width / 2, height - 18)
  if (lines.note) {
    context.font = '600 17px system-ui, sans-serif'
    context.textAlign = 'right'
    context.fillText(lines.note, width - 10, 22)
  }
}

export function wrap(
  context: CanvasRenderingContext2D,
  text: string,
  width: number,
  size: number,
  most: number,
) {
  context.font = `700 ${size}px system-ui, sans-serif`
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const longer = line ? line + ' ' + word : word
    if (line && context.measureText(longer).width > width) {
      lines.push(line)
      line = word
    } else line = longer
  }
  if (line) lines.push(line)
  return lines.length > most ? [...lines.slice(0, most - 1), lines[most - 1] + '…'] : lines
}
