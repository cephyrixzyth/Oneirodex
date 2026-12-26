/** Draws Onei and the residents of the city, in world coordinates. */
import { clamp, lerp } from './motion'
import { css, mix, type Palette, type Rgb } from './palette'
import { halo } from './scenery'
import { GROUND, STREET, WATER_LINE, type Item, type Onei, type Side, type Stage } from './stage'

type Ctx = CanvasRenderingContext2D
type Point = [number, number]

/** The head and crest of the Oneirodex mark, on its 64-unit grid. */
const SHELL =
  'M3 42C5 36 8 29 13 25Q20 17 32 17Q44 17 51 25C56 29 59 36 61 42L55 50 46 55Q32 62 18 55L9 50Z'
const CREST = 'M21 22L22.5 9L29 18.5ZM28.5 18L33 5.5L37.5 18ZM35 18.5L41.5 9L43 22Z'
const FACE = 'M11 35Q18 27 32 27Q46 27 53 35L48 47Q32 56 16 47Z'
const paths = new Map<string, Path2D>()
function shape(d: string): Path2D {
  const known = paths.get(d)
  if (known) return known
  const made = new Path2D(d)
  paths.set(d, made)
  return made
}

/** Where the joint goes in a two-part limb. */
function bend(from: Point, to: Point, a: number, b: number, way: number): Point {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const d = clamp(Math.hypot(dx, dy), Math.abs(a - b) + 0.1, a + b - 0.1)
  const along = (a * a - b * b + d * d) / (2 * d)
  const off = Math.sqrt(Math.max(0, a * a - along * along)) * way
  const angle = Math.atan2(dy, dx)
  return [
    from[0] + Math.cos(angle) * along - Math.sin(angle) * off,
    from[1] + Math.sin(angle) * along + Math.cos(angle) * off,
  ]
}

function limb(ctx: Ctx, a: Point, b: Point, wide: number, thin: number, color: string): void {
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(a[0], a[1], wide, angle + Math.PI / 2, angle - Math.PI / 2)
  ctx.arc(b[0], b[1], thin, angle - Math.PI / 2, angle + Math.PI / 2)
  ctx.closePath()
  ctx.fill()
}

interface Skin {
  shell: Rgb
  dark: Rgb
  light: Rgb
  face: Rgb
  ink: Rgb
}

function skin(p: Palette): Skin {
  return {
    shell: mix(p.accent, p.night, 0.3),
    dark: mix(p.accent, p.night, 0.62),
    light: mix(p.accent, p.pale, 0.35),
    face: mix(p.accent, p.pale, 0.08),
    ink: mix(p.night, [0, 0, 0], 0.4),
  }
}

/**
 * One leg. The foot stays planted while the body passes over it, then swings
 * ahead: a crab's sidestep, worked out from the distance walked.
 */
function leg(ctx: Ctx, o: Onei, bodyY: number, side: number, i: number, look: Skin): void {
  const stride = 17
  const cycle = o.stride / stride + (i % 2 ? 0.5 : 0) + (side > 0 ? 0.25 : 0)
  const phase = cycle - Math.floor(cycle)
  const swing = phase > 0.62
  const k = swing ? (phase - 0.62) / 0.38 : phase / 0.62
  const reach = stride * 0.62
  const offset = swing ? lerp(-reach / 2, reach / 2, k) : lerp(reach / 2, -reach / 2, k)
  const lift = swing ? Math.sin(k * Math.PI) * 7 * o.pace : 0
  const hip: Point = [side * (13 + i * 6), bodyY + 11 - i * 2]
  const foot: Point = [side * (24 + i * 13) + offset * Math.max(0.25, o.pace), -lift + i * 0.4]
  const knee = bend(hip, foot, 16 + i * 3.5, 24 + i * 4, side > 0 ? -1 : 1)
  const tone = mix(look.dark, look.shell, 0.15 + i * 0.12)
  limb(ctx, hip, knee, 4.2, 3.4, css(tone))
  limb(ctx, knee, foot, 3.2, 1.1, css(mix(tone, look.ink, 0.18)))
  ctx.fillStyle = css(look.light, 0.35)
  ctx.beginPath()
  ctx.arc(knee[0] - side * 0.4, knee[1] - 1.2, 1.5, 0, Math.PI * 2)
  ctx.fill()
}

function arm(ctx: Ctx, o: Onei, bodyY: number, side: Side, look: Skin): Point {
  const way = side === 'l' ? -1 : 1
  const hand = o.hands[side]
  const shoulder: Point = [way * 25, bodyY + 3]
  let to: Point = [hand.x.value, hand.y.value + o.crouch.value * 0.3]
  const far = Math.hypot(to[0] - shoulder[0], to[1] - shoulder[1])
  const most = 47
  if (far > most) {
    to = [
      shoulder[0] + ((to[0] - shoulder[0]) * most) / far,
      shoulder[1] + ((to[1] - shoulder[1]) * most) / far,
    ]
  }
  // The arm folds outward, and only as far as the reach leaves slack.
  const span = Math.max(Math.abs(to[0]) < 24 ? 46 : 27, Math.min(far, most) * 1.1)
  const high = to[1] < shoulder[1] - 8
  const elbow = bend(shoulder, to, span * 0.48, span * 0.52, high ? way : -way)
  limb(ctx, shoulder, elbow, 5.2, 4.4, css(mix(look.dark, look.shell, 0.5)))
  limb(ctx, elbow, to, 4.6, 3.6, css(look.shell))
  ctx.fillStyle = css(look.light, 0.4)
  ctx.beginPath()
  ctx.arc(elbow[0], elbow[1] - 1.6, 1.8, 0, Math.PI * 2)
  ctx.fill()

  const along = Math.atan2(to[1] - elbow[1], to[0] - elbow[0])
  ctx.save()
  ctx.translate(to[0], to[1])
  ctx.rotate(along)
  ctx.scale(1, Math.cos(along) < 0 ? -1 : 1)
  const fill = ctx.createLinearGradient(0, -12, 0, 12)
  fill.addColorStop(0, css(look.light))
  fill.addColorStop(0.45, css(mix(look.shell, look.face, 0.5)))
  fill.addColorStop(1, css(look.dark))
  ctx.fillStyle = fill
  const open = clamp(hand.open.value, 0, 1.1)
  // The fixed finger.
  ctx.beginPath()
  ctx.moveTo(-3, 5)
  ctx.bezierCurveTo(4, 13, 17, 12, 23, 1.5)
  ctx.bezierCurveTo(18, 5, 13, 3.6, 7, -1)
  ctx.closePath()
  ctx.fill()
  // The moving one.
  ctx.save()
  ctx.translate(3, -2)
  ctx.rotate(-open * 0.75)
  ctx.beginPath()
  ctx.moveTo(-5, 1)
  ctx.bezierCurveTo(-3, -12, 13, -13, 20, -0.5)
  ctx.bezierCurveTo(14, -4, 9, -2, 4, 3)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
  ctx.beginPath()
  ctx.ellipse(1, 0, 7.5, 7.8, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = css(look.light, 0.55)
  ctx.lineWidth = 1
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.arc(1, 0, 5.4, Math.PI * 1.12, Math.PI * 1.6)
  ctx.stroke()
  ctx.restore()
  return to
}

function eyes(ctx: Ctx, o: Onei, look: Skin, p: Palette): void {
  const gx = clamp(o.lookX.value, -1, 1)
  const gy = clamp(o.lookY.value, -1, 1)
  for (const x of [23, 41]) {
    const cx = x + gx * 1.6
    const cy = 36.5 + gy * 1
    ctx.strokeStyle = css(look.ink)
    ctx.lineCap = 'round'
    ctx.lineWidth = 2.2
    if (o.eyes === 'closed') {
      ctx.beginPath()
      ctx.moveTo(cx - 4, cy)
      ctx.quadraticCurveTo(cx, cy + 3.8, cx + 4, cy)
      ctx.stroke()
      continue
    }
    if (o.eyes === 'happy') {
      ctx.beginPath()
      ctx.moveTo(cx - 4, cy + 1.6)
      ctx.quadraticCurveTo(cx, cy - 3.8, cx + 4, cy + 1.6)
      ctx.stroke()
      continue
    }
    const size = o.eyes === 'wide' ? 5 : 4.1
    const tall = size * Math.max(0.12, 1 - o.blink)
    ctx.fillStyle = css(look.ink)
    ctx.beginPath()
    ctx.ellipse(cx, cy, size * 0.88, tall, 0, 0, Math.PI * 2)
    ctx.fill()
    if (o.blink < 0.5) {
      ctx.fillStyle = css(p.pale)
      ctx.beginPath()
      ctx.arc(cx + gx * 1.7 - 1, cy + gy * 1.5 - 1.3, size * 0.33, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = css(mix(p.accent2, p.pale, 0.3), 0.8)
      ctx.beginPath()
      ctx.arc(cx + gx * 1.4 + 1, cy + gy * 1.2 + 1.4, size * 0.2, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

function mouth(ctx: Ctx, o: Onei, look: Skin, p: Palette, time: number): void {
  const x = 32 + clamp(o.lookX.value, -1, 1) * 1.2
  const y = 44 + clamp(o.lookY.value, -1, 1) * 0.5
  ctx.fillStyle = css(look.ink)
  ctx.strokeStyle = css(look.ink)
  ctx.lineWidth = 1.7
  ctx.lineCap = 'round'
  ctx.beginPath()
  if (o.mouth === 'grin') {
    ctx.moveTo(x - 9, y - 2)
    ctx.quadraticCurveTo(x, y + 1, x + 9, y - 2)
    ctx.quadraticCurveTo(x + 5, y + 6, x, y + 6)
    ctx.quadraticCurveTo(x - 5, y + 6, x - 9, y - 2)
    ctx.fill()
    ctx.fillStyle = css(p.pale)
    for (const fang of [-5, 5]) {
      ctx.beginPath()
      ctx.moveTo(x + fang - 1.5, y - 1)
      ctx.lineTo(x + fang, y + 2.6)
      ctx.lineTo(x + fang + 1.5, y - 1)
      ctx.fill()
    }
  } else if (o.mouth === 'smile') {
    ctx.moveTo(x - 5, y)
    ctx.quadraticCurveTo(x, y + 4.4, x + 5, y)
    ctx.stroke()
  } else if (o.mouth === 'frown') {
    ctx.moveTo(x - 5, y + 3)
    ctx.quadraticCurveTo(x, y - 1, x + 5, y + 3)
    ctx.stroke()
  } else if (o.mouth === 'flat') {
    ctx.moveTo(x - 4, y + 1.4)
    ctx.lineTo(x + 4, y + 1.4)
    ctx.stroke()
  } else {
    const wide = o.mouth === 'chew' ? 3 + Math.sin(time * 12) : 3
    ctx.ellipse(x, y + 2, wide, o.mouth === 'chew' ? 1.6 : 3.6, 0, 0, Math.PI * 2)
    ctx.fill()
  }
}

function santaHat(ctx: Ctx, p: Palette, sway: number): void {
  ctx.fillStyle = css(mix(p.danger, p.night, 0.15))
  ctx.beginPath()
  ctx.moveTo(20, 19)
  ctx.quadraticCurveTo(30, -4, 46 + sway * 4, 3)
  ctx.quadraticCurveTo(40, 8, 44, 19)
  ctx.fill()
  ctx.fillStyle = css(p.pale)
  ctx.beginPath()
  ctx.roundRect(17, 16.5, 30, 5.4, 2.7)
  ctx.arc(47 + sway * 4, 4.5, 3.4, 0, Math.PI * 2)
  ctx.fill()
}

function body(ctx: Ctx, s: Stage, bodyY: number, look: Skin, p: Palette, festive: boolean): void {
  const o = s.onei
  const stretch = clamp(1 + o.squash.value * 0.06, 0.8, 1.2)
  const breath = 1 + Math.sin(s.time * 1.7) * 0.008
  ctx.save()
  ctx.translate(0, bodyY)
  ctx.rotate(o.tilt.value + Math.sin(o.stride / 8.5) * 0.02 * o.pace)
  ctx.scale(1.12 * (2 - stretch) * breath, 1.12 * stretch * breath)
  ctx.translate(-32, -40)

  const lit = clamp(o.glow.value, 0, 1.4)
  const crest = ctx.createLinearGradient(0, 5, 0, 22)
  crest.addColorStop(0, css(mix(p.accent2, p.pale, 0.2 + lit * 0.4)))
  crest.addColorStop(1, css(mix(p.accent2, p.night, 0.35)))
  ctx.fillStyle = crest
  ctx.strokeStyle = crest
  ctx.lineWidth = 1.8
  ctx.lineJoin = 'round'
  ctx.stroke(shape(CREST))
  ctx.fill(shape(CREST))

  const dome = ctx.createRadialGradient(24, 22, 3, 32, 38, 34)
  dome.addColorStop(0, css(look.light))
  dome.addColorStop(0.35, css(mix(look.shell, look.face, 0.35)))
  dome.addColorStop(1, css(look.dark))
  ctx.fillStyle = dome
  ctx.fill(shape(SHELL))
  // Plates and freckles on the shell.
  ctx.save()
  ctx.clip(shape(SHELL))
  ctx.strokeStyle = css(look.dark, 0.7)
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(9, 30)
  ctx.quadraticCurveTo(32, 14, 55, 30)
  ctx.moveTo(4, 41)
  ctx.lineTo(13, 46)
  ctx.moveTo(60, 41)
  ctx.lineTo(51, 46)
  ctx.stroke()
  ctx.fillStyle = css(look.light, 0.45)
  for (const [x, y, r] of [
    [17, 23.5, 1.4],
    [22, 20.6, 0.9],
    [46, 23, 1.5],
    [41, 20.4, 0.9],
    [50, 27, 0.9],
  ]) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
  ctx.strokeStyle = css(mix(look.light, p.pale, 0.2), 0.55)
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(8, 33)
  ctx.bezierCurveTo(12, 24, 20, 17.6, 32, 17.6)
  ctx.stroke()

  const face = ctx.createLinearGradient(0, 27, 0, 53)
  face.addColorStop(0, css(mix(look.face, p.pale, 0.18)))
  face.addColorStop(1, css(mix(look.face, p.night, 0.2)))
  ctx.fillStyle = face
  ctx.fill(shape(FACE))
  ctx.fillStyle = css(mix(p.danger, look.face, 0.35), 0.45)
  for (const x of [16.5, 47.5]) {
    ctx.beginPath()
    ctx.ellipse(x, 41, 2.8, 1.7, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  eyes(ctx, o, look, p)
  mouth(ctx, o, look, p, s.time)
  if (festive) santaHat(ctx, p, Math.sin(s.time * 1.3) * 0.3 - o.tilt.value * 4)
  if (o.perch === 'cat') drawCat(ctx, p, 40, 18, 0.9, true, s.time)
  ctx.restore()
}

export function drawOnei(ctx: Ctx, s: Stage, p: Palette, festive: boolean): void {
  const o = s.onei
  const look = skin(p)
  const bob = Math.abs(Math.sin((o.stride / 17) * Math.PI * 2)) * 1.6 * o.pace
  const bodyY = -36 + o.crouch.value - bob
  ctx.save()
  if (!s.setting.water && o.sink.value > 6) {
    // Ducking down behind the curb.
    ctx.beginPath()
    ctx.rect(-200, -400, 900, GROUND + 405)
    ctx.clip()
  }
  ctx.translate(o.x, GROUND + o.sink.value)
  if (!s.setting.water) {
    ctx.fillStyle = css(mix(p.night, [0, 0, 0], 0.6), 0.4)
    ctx.beginPath()
    ctx.ellipse(0, 2, 54, 4.5, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  for (const i of [2, 1, 0]) for (const side of [-1, 1]) leg(ctx, o, bodyY, side, i, look)
  body(ctx, s, bodyY, look, p, festive)
  for (const side of ['l', 'r'] as const) {
    const at = arm(ctx, o, bodyY, side, look)
    drawHeld(ctx, s, p, side, at)
  }
  ctx.restore()
}

function drawHeld(ctx: Ctx, s: Stage, p: Palette, side: Side, [x, y]: Point): void {
  const held = s.onei.hands[side].held
  if (!held) return
  if (held === 'rod') {
    const tip: Point = [x + 34, y - 26]
    ctx.strokeStyle = css(mix(p.warm, p.night, 0.45))
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(x - 8, y + 6)
    ctx.quadraticCurveTo(x + 14, y - 12, ...tip)
    ctx.stroke()
    const float: Point = [84, WATER_LINE - GROUND - s.onei.sink.value + 1]
    ctx.strokeStyle = css(p.pale, 0.5)
    ctx.lineWidth = 0.4
    ctx.beginPath()
    ctx.moveTo(...tip)
    ctx.quadraticCurveTo(tip[0] + 10, (tip[1] + float[1]) / 2, ...float)
    ctx.stroke()
    ctx.fillStyle = css(p.danger)
    ctx.beginPath()
    ctx.arc(float[0], float[1] + Math.sin(s.time * 3) * 0.6, 1.8, 0, Math.PI * 2)
    ctx.fill()
  } else if (held === 'spark') {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    halo(ctx, p.warm, x, y - 12, 26, 0.8)
    ctx.restore()
    ctx.fillStyle = css(mix(p.warm, p.pale, 0.5))
    ctx.beginPath()
    ctx.arc(x, y - 12 + Math.sin(s.time * 4), 2.8, 0, Math.PI * 2)
    ctx.fill()
  } else {
    const kind = held
    drawItem(ctx, s, p, {
      kind,
      x: x - 2,
      y: y - 9,
      rot: 0,
      scale: 1,
      alpha: 1,
      phase: 0,
      flip: false,
      text: '',
      behind: false,
    })
  }
}

export function drawWick(ctx: Ctx, s: Stage, p: Palette): void {
  const w = s.wick
  if (!w.shown) return
  const coat = mix(p.danger, p.night, 0.12)
  const swing = Math.sin(w.stride * 0.42) * w.pace
  const hop = Math.abs(swing) * 1.4
  ctx.save()
  ctx.translate(w.x, w.y - hop + (w.sitting ? 3 : 0))
  ctx.scale(w.facing * 1.15, 1.15)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  halo(ctx, p.warm, 5, -7, 15, 0.4)
  ctx.restore()
  ctx.strokeStyle = css(mix(p.night, p.pale, 0.12))
  ctx.lineWidth = 1.7
  ctx.lineCap = 'round'
  ctx.beginPath()
  if (w.sitting) {
    ctx.moveTo(-1, -4)
    ctx.lineTo(4, -3)
  } else {
    ctx.moveTo(-1, -5)
    ctx.lineTo(-1 + swing * 2.6, 0)
    ctx.moveTo(1, -5)
    ctx.lineTo(1 - swing * 2.6, 0)
  }
  ctx.stroke()
  // Raincoat.
  ctx.fillStyle = css(coat)
  ctx.beginPath()
  ctx.moveTo(-2, -13)
  ctx.quadraticCurveTo(-5, -7, -4.4, -3.6)
  ctx.lineTo(4.4, -3.6)
  ctx.quadraticCurveTo(5, -7, 2, -13)
  ctx.fill()
  // Hood and face.
  ctx.beginPath()
  ctx.arc(0, -15, 4.3, 0, Math.PI * 2)
  ctx.moveTo(-4, -16)
  ctx.quadraticCurveTo(-7, -20, -4, -21)
  ctx.quadraticCurveTo(-2, -20, 0, -18)
  ctx.fill()
  ctx.fillStyle = css(mix(p.pale, p.warm, 0.35))
  ctx.beginPath()
  ctx.ellipse(1.2, -14.8, 2.7, 2.9, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = css(p.night)
  ctx.beginPath()
  ctx.arc(1.2, -15, 0.5, 0, Math.PI * 2)
  ctx.arc(3, -15, 0.5, 0, Math.PI * 2)
  ctx.fill()
  // Scarf, arm and lantern.
  ctx.strokeStyle = css(p.accent2)
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.moveTo(-3, -11.4)
  ctx.lineTo(3, -11.4)
  ctx.moveTo(-3, -11.4)
  ctx.quadraticCurveTo(-6, -10.5, -8 - w.pace * 2, -11 + Math.sin(s.time * 5) * 1.2)
  ctx.stroke()
  ctx.strokeStyle = css(mix(coat, p.night, 0.2))
  ctx.lineWidth = 1.8
  ctx.beginPath()
  ctx.moveTo(-2, -10)
  if (w.arm === 'wave') ctx.lineTo(-5 + Math.sin(s.time * 11) * 1.6, -17)
  else if (w.arm === 'up') ctx.lineTo(-3, -18)
  else ctx.lineTo(-4, -6)
  ctx.moveTo(2, -10)
  ctx.lineTo(5, -8.4)
  ctx.stroke()
  ctx.fillStyle = css(mix(p.warm, p.pale, 0.35))
  ctx.beginPath()
  ctx.roundRect(4, -8, 2.6, 3.6, 0.8)
  ctx.fill()
  ctx.restore()
}

export function drawTram(ctx: Ctx, s: Stage, p: Palette): void {
  if (!s.tram.shown) return
  const y = GROUND + 28
  ctx.save()
  ctx.translate(s.tram.x, y + Math.sin(s.time * 9) * 0.25)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  const beam = ctx.createLinearGradient(44, 0, 120, 0)
  beam.addColorStop(0, css(p.warm, 0.4))
  beam.addColorStop(1, css(p.warm, 0))
  ctx.fillStyle = beam
  ctx.beginPath()
  ctx.moveTo(44, -9)
  ctx.lineTo(124, -20)
  ctx.lineTo(124, 3)
  ctx.lineTo(44, -6)
  ctx.fill()
  halo(ctx, p.warm, 0, -20, 62, 0.28)
  ctx.restore()
  const paint = mix(p.danger, p.night, 0.42)
  // Pole to the wire.
  ctx.strokeStyle = css(mix(p.night, p.pale, 0.3))
  ctx.lineWidth = 0.9
  ctx.beginPath()
  ctx.moveTo(-6, -36)
  ctx.lineTo(-22, -58)
  ctx.stroke()
  ctx.fillStyle = css(mix(p.night, p.pale, 0.1))
  ctx.beginPath()
  ctx.roundRect(-40, -39, 80, 5, 2.5)
  ctx.fill()
  const side = ctx.createLinearGradient(0, -36, 0, 0)
  side.addColorStop(0, css(mix(paint, p.pale, 0.12)))
  side.addColorStop(1, css(mix(paint, p.night, 0.4)))
  ctx.fillStyle = side
  ctx.beginPath()
  ctx.roundRect(-44, -35, 88, 32, 5)
  ctx.fill()
  ctx.fillStyle = css(mix(p.warm, paint, 0.25))
  ctx.fillRect(-44, -15, 88, 1.6)
  for (let i = 0; i < 6; i += 1) {
    ctx.fillStyle = css(mix(p.warm, p.pale, 0.25 + (i % 2) * 0.1))
    ctx.beginPath()
    ctx.roundRect(-39 + i * 13.4, -30, 10.6, 12, 1.6)
    ctx.fill()
  }
  // Riders, and the Tram Keeper in a peaked cap at the front.
  ctx.fillStyle = css(mix(p.night, p.accent2, 0.15))
  for (const x of [-20, 6]) {
    ctx.beginPath()
    ctx.arc(x, -22, 2.6, 0, Math.PI * 2)
    ctx.ellipse(x, -17.6, 3.8, 2.6, 0, Math.PI, 0)
    ctx.fill()
  }
  ctx.beginPath()
  ctx.arc(33, -23, 2.8, 0, Math.PI * 2)
  ctx.ellipse(33, -17.8, 4.2, 3, 0, Math.PI, 0)
  ctx.roundRect(29.6, -27.4, 6.8, 2.6, 1)
  ctx.rect(35, -25.4, 3.4, 1)
  ctx.fill()
  ctx.fillStyle = css(mix(p.warm, p.pale, 0.6))
  ctx.beginPath()
  ctx.arc(43, -8, 2, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = css(mix(p.night, [0, 0, 0], 0.4))
  for (const x of [-26, -14, 14, 26]) {
    ctx.beginPath()
    ctx.arc(x, -2, 3.6, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function drawCat(
  ctx: Ctx,
  p: Palette,
  x: number,
  y: number,
  scale: number,
  asleep: boolean,
  time: number,
): void {
  const fur = mix(p.night, p.warm, 0.62)
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(scale, scale)
  ctx.strokeStyle = css(fur)
  ctx.lineWidth = 1.7
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-6, -1)
  if (asleep) ctx.quadraticCurveTo(-9, 3, 0, 1)
  else ctx.quadraticCurveTo(-11, -4, -9 + Math.sin(time * 3), -10)
  ctx.stroke()
  ctx.fillStyle = css(fur)
  ctx.beginPath()
  ctx.ellipse(-1, -2.6, 6, asleep ? 3.4 : 4, 0, 0, Math.PI * 2)
  ctx.fill()
  const hy = asleep ? -3.6 : -7.4
  ctx.beginPath()
  ctx.arc(5, hy, 3, 0, Math.PI * 2)
  ctx.moveTo(2.4, hy - 1.4)
  ctx.lineTo(2.8, hy - 5)
  ctx.lineTo(5, hy - 2.6)
  ctx.lineTo(7.2, hy - 5)
  ctx.lineTo(7.6, hy - 1.4)
  ctx.fill()
  ctx.fillStyle = css(p.night)
  if (!asleep) {
    ctx.beginPath()
    ctx.arc(4, hy, 0.6, 0, Math.PI * 2)
    ctx.arc(6.4, hy, 0.6, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

type Draw = (ctx: Ctx, p: Palette, item: Item, time: number) => void

const paper = (p: Palette) => css(mix(p.pale, p.warm, 0.2))

const ITEMS: Record<Item['kind'], Draw> = {
  cat: (ctx, p, _item, time) => drawCat(ctx, p, 0, 0, 1, false, time),
  fish: (ctx, p) => {
    ctx.fillStyle = css(mix(p.info, p.pale, 0.3))
    ctx.beginPath()
    ctx.ellipse(0, 0, 5.4, 2.7, 0, 0, Math.PI * 2)
    ctx.moveTo(-4.4, 0)
    ctx.lineTo(-8.4, -3)
    ctx.lineTo(-8.4, 3)
    ctx.fill()
    ctx.fillStyle = css(p.night)
    ctx.beginPath()
    ctx.arc(3, -0.6, 0.7, 0, Math.PI * 2)
    ctx.fill()
  },
  bigfish: (ctx, p) => {
    const back = ctx.createLinearGradient(0, -22, 0, 22)
    back.addColorStop(0, css(mix(p.info, p.night, 0.35)))
    back.addColorStop(0.6, css(mix(p.info, p.night, 0.55)))
    back.addColorStop(1, css(mix(p.pale, p.info, 0.4)))
    ctx.fillStyle = back
    ctx.beginPath()
    ctx.moveTo(46, 2)
    ctx.bezierCurveTo(34, -26, -14, -22, -44, -2)
    ctx.lineTo(-62, -16)
    ctx.quadraticCurveTo(-56, 0, -62, 14)
    ctx.lineTo(-44, 3)
    ctx.bezierCurveTo(-14, 22, 34, 24, 46, 2)
    ctx.fill()
    ctx.fillStyle = css(mix(p.info, p.night, 0.5))
    ctx.beginPath()
    ctx.moveTo(4, -17)
    ctx.quadraticCurveTo(-8, -32, -20, -30)
    ctx.lineTo(-16, -13)
    ctx.moveTo(8, 8)
    ctx.quadraticCurveTo(0, 24, -12, 24)
    ctx.lineTo(-4, 8)
    ctx.fill()
    ctx.fillStyle = css(p.night)
    ctx.beginPath()
    ctx.arc(31, -3, 2.6, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = css(p.pale)
    ctx.beginPath()
    ctx.arc(31.8, -3.8, 0.9, 0, Math.PI * 2)
    ctx.fill()
  },
  boot: (ctx, p) => {
    ctx.fillStyle = css(mix(p.warm, p.night, 0.5))
    ctx.beginPath()
    ctx.roundRect(-4, -8, 6, 11, 1)
    ctx.roundRect(-4, -1, 12, 5.4, 2.4)
    ctx.fill()
    ctx.fillStyle = css(mix(p.warm, p.night, 0.75))
    ctx.fillRect(-4.4, 3.6, 12.6, 1.4)
    ctx.fillRect(-4.6, -8.4, 7.2, 1.8)
  },
  bottle: (ctx, p) => {
    ctx.fillStyle = css(mix(p.leaf, p.pale, 0.35), 0.75)
    ctx.beginPath()
    ctx.roundRect(-3, -5, 6, 12, 2)
    ctx.rect(-1.2, -9, 2.4, 5)
    ctx.fill()
    ctx.fillStyle = paper(p)
    ctx.fillRect(-1.6, -3, 3.2, 8)
    ctx.fillStyle = css(mix(p.warm, p.night, 0.4))
    ctx.fillRect(-1.4, -10.6, 2.8, 2.2)
  },
  cup: (ctx, p) => {
    ctx.fillStyle = css(p.pale)
    ctx.beginPath()
    ctx.roundRect(-3, -2, 6, 5, [0, 0, 2.4, 2.4])
    ctx.fill()
    ctx.strokeStyle = css(p.pale)
    ctx.lineWidth = 0.9
    ctx.beginPath()
    ctx.arc(3.4, 0, 1.6, -1.2, 1.2)
    ctx.stroke()
  },
  book: (ctx, p) => {
    ctx.fillStyle = css(mix(p.accent2, p.night, 0.3))
    ctx.fillRect(-9, -6, 18, 12.6)
    ctx.fillStyle = paper(p)
    ctx.beginPath()
    ctx.moveTo(0, -4.4)
    ctx.quadraticCurveTo(-4, -7, -8, -5)
    ctx.lineTo(-8, 4.6)
    ctx.quadraticCurveTo(-4, 3, 0, 5.4)
    ctx.quadraticCurveTo(4, 3, 8, 4.6)
    ctx.lineTo(8, -5)
    ctx.quadraticCurveTo(4, -7, 0, -4.4)
    ctx.fill()
    ctx.fillStyle = css(p.night, 0.45)
    for (let i = 0; i < 3; i += 1) {
      ctx.fillRect(-6.6, -3 + i * 2.2, 5, 0.6)
      ctx.fillRect(1.6, -3 + i * 2.2, 5, 0.6)
    }
  },
  note: (ctx, p) => {
    ctx.fillStyle = paper(p)
    ctx.fillRect(-3.6, -4.6, 7.2, 9)
    ctx.fillStyle = css(p.night, 0.5)
    for (let i = 0; i < 3; i += 1) ctx.fillRect(-2.4, -2.8 + i * 2.2, 4.8, 0.6)
  },
  kite: (ctx, p, item, time) => {
    for (const [i, points] of (
      [
        [0, -11, 7, 0, 0, 0],
        [7, 0, 0, 11, 0, 0],
        [0, 11, -7, 0, 0, 0],
        [-7, 0, 0, -11, 0, 0],
      ] as const
    ).entries()) {
      ctx.fillStyle = css(i % 2 ? p.warm : p.danger)
      ctx.beginPath()
      ctx.moveTo(points[0], points[1])
      ctx.lineTo(points[2], points[3])
      ctx.lineTo(points[4], points[5])
      ctx.fill()
    }
    ctx.strokeStyle = css(p.accent2)
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(0, 11)
    for (let i = 1; i <= 6; i += 1) {
      ctx.lineTo(-i * 2.6 * (item.phase ? 1 : 0.4), 11 + i * 2.4 + Math.sin(time * 5 + i) * 2)
    }
    ctx.stroke()
  },
  boat: (ctx, p, _item, time) => {
    ctx.rotate(Math.sin(time * 1.1) * 0.03)
    ctx.fillStyle = css(mix(p.night, p.pale, 0.32))
    ctx.fillRect(0, -40, 1.4, 36)
    ctx.fillStyle = css(mix(p.pale, p.warm, 0.25), 0.85)
    ctx.beginPath()
    ctx.moveTo(3, -38)
    ctx.quadraticCurveTo(22, -20, 20, -9)
    ctx.lineTo(3, -8)
    ctx.moveTo(-2, -32)
    ctx.quadraticCurveTo(-12, -18, -12, -9)
    ctx.lineTo(-2, -8)
    ctx.fill()
    ctx.fillStyle = css(mix(p.danger, p.night, 0.5))
    ctx.beginPath()
    ctx.moveTo(-22, -6)
    ctx.quadraticCurveTo(0, 12, 27, -7)
    ctx.quadraticCurveTo(0, -1, -22, -6)
    ctx.fill()
    halo(ctx, p.warm, -14, -10, 12, 0.7)
  },
  paperboat: (ctx, p, _item, time) => {
    ctx.rotate(Math.sin(time * 2.2) * 0.07)
    ctx.fillStyle = paper(p)
    ctx.beginPath()
    ctx.moveTo(-12, -4)
    ctx.lineTo(12, -4)
    ctx.lineTo(7, 3)
    ctx.lineTo(-7, 3)
    ctx.fill()
    ctx.fillStyle = css(mix(p.pale, p.night, 0.25))
    ctx.beginPath()
    ctx.moveTo(-6, -4)
    ctx.lineTo(0, -14)
    ctx.lineTo(6, -4)
    ctx.fill()
  },
  gull: (ctx, p, item, time) => {
    const beat = item.phase ? Math.sin(time * 13) : 0
    ctx.fillStyle = css(p.pale)
    ctx.beginPath()
    ctx.ellipse(0, -4, 7, 3.4, -0.12, 0, Math.PI * 2)
    ctx.arc(7, -7.4, 2.7, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = css(mix(p.pale, p.night, 0.35))
    ctx.beginPath()
    if (item.phase) {
      ctx.moveTo(3, -5)
      ctx.quadraticCurveTo(-3, -10 - beat * 9, -11, -7 - beat * 13)
      ctx.quadraticCurveTo(-6, -4, -3, -3)
    } else {
      ctx.moveTo(3, -5.6)
      ctx.quadraticCurveTo(-6, -7, -12, -2)
      ctx.quadraticCurveTo(-4, -1.6, 2, -3)
    }
    ctx.fill()
    ctx.fillStyle = css(p.warm)
    ctx.beginPath()
    ctx.moveTo(9.2, -8)
    ctx.lineTo(13.4, -6.6)
    ctx.lineTo(9.2, -6)
    ctx.fill()
    if (!item.phase) {
      ctx.fillRect(-1, -1, 0.8, 2.6)
      ctx.fillRect(1.4, -1, 0.8, 2.6)
    }
    ctx.fillStyle = css(p.night)
    ctx.beginPath()
    ctx.arc(7.8, -8, 0.6, 0, Math.PI * 2)
    ctx.fill()
  },
  crablet: (ctx, p, item, time) => {
    const shell = mix(p.danger, p.warm, 0.3)
    const step = item.phase === 1 ? Math.sin(time * 18) : 0
    const hop = item.phase === 4 ? Math.abs(Math.sin(time * 9)) * 4 : 0
    ctx.translate(0, -hop)
    ctx.strokeStyle = css(mix(shell, p.night, 0.35))
    ctx.lineWidth = 1
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i += 1) {
        ctx.moveTo(side * (2 + i), -4)
        ctx.lineTo(side * (5 + i * 1.7), -4.6)
        ctx.lineTo(side * (5.4 + i * 2) + step * (i % 2 ? 1 : -1), 0)
      }
    }
    ctx.stroke()
    ctx.fillStyle = css(shell)
    ctx.beginPath()
    ctx.ellipse(0, -5.4, 5.8, 4, 0, 0, Math.PI * 2)
    ctx.fill()
    for (const side of [-1, 1]) {
      const up =
        item.phase === 4 || (item.phase === 2 && side > 0) || (item.phase === 3 && side < 0)
      const [cx, cy] = [side * (up ? 7.4 : 8.6), up ? -13.4 : -5]
      ctx.beginPath()
      ctx.moveTo(side * 4, -6)
      ctx.lineTo(cx, cy)
      ctx.lineWidth = 1.5
      ctx.strokeStyle = css(shell)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.arc(
        cx,
        cy,
        2.7,
        up ? -1.1 : -0.7 + (side < 0 ? 3.9 : 0),
        up ? 4.2 : 4.6 + (side < 0 ? 3.9 : 0),
      )
      ctx.fill()
      ctx.fillStyle = css(p.night)
      ctx.beginPath()
      ctx.arc(side * 2, -6.4, 0.8, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = css(shell)
    }
  },
  fruit: (ctx, p) => {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    halo(ctx, p.warm, 0, 0, 17, 0.55)
    ctx.restore()
    ctx.fillStyle = css(mix(p.warm, p.danger, 0.22))
    ctx.beginPath()
    ctx.arc(0, 0, 4.6, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = css(mix(p.warm, p.pale, 0.6))
    ctx.beginPath()
    ctx.arc(-1.4, -1.5, 1.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = css(p.leaf)
    ctx.beginPath()
    ctx.ellipse(2.4, -5.2, 2.7, 1.2, -0.5, 0, Math.PI * 2)
    ctx.fill()
  },
  snowball: (ctx, p) => {
    ctx.fillStyle = css(p.pale)
    ctx.beginPath()
    ctx.arc(0, 0, 4, 0, Math.PI * 2)
    ctx.fill()
  },
  snowcrab: (ctx, p, item) => {
    const snow = ctx.createLinearGradient(0, -30, 0, 4)
    snow.addColorStop(0, css(p.pale))
    snow.addColorStop(1, css(mix(p.pale, p.info, 0.4)))
    ctx.fillStyle = snow
    ctx.beginPath()
    ctx.ellipse(0, -8, 20, 12, 0, 0, Math.PI * 2)
    ctx.fill()
    if (item.phase >= 2) {
      ctx.beginPath()
      ctx.arc(-23, -16, 6, 0.4, 5.4)
      ctx.lineTo(-23, -16)
      ctx.arc(23, -16, 6, 3.6, 8.6)
      ctx.lineTo(23, -16)
      ctx.fill()
    }
    if (item.phase >= 3) {
      ctx.beginPath()
      for (const x of [-7, 0, 7]) {
        ctx.moveTo(x - 3, -18)
        ctx.lineTo(x, x ? -26 : -30)
        ctx.lineTo(x + 3, -18)
      }
      ctx.fill()
      ctx.fillStyle = css(p.night)
      ctx.beginPath()
      ctx.arc(-6, -10, 1.7, 0, Math.PI * 2)
      ctx.arc(6, -10, 1.7, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = css(p.night)
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.arc(0, -8, 5, 0.5, Math.PI - 0.5)
      ctx.stroke()
    }
  },
  leviathan: (ctx, p, item, time) => {
    const far = mix(p.night, p.info, 0.1)
    ctx.translate(0, Math.sin(time * 0.8) * 1.5)
    ctx.fillStyle = css(far)
    ctx.beginPath()
    ctx.moveTo(-70, 44)
    ctx.bezierCurveTo(-52, -8, -6, -18, 22, 2)
    ctx.bezierCurveTo(36, -34, 60, -40, 72, -28)
    ctx.quadraticCurveTo(86, -24, 88, -17)
    ctx.quadraticCurveTo(74, -12, 66, -14)
    ctx.bezierCurveTo(56, 4, 56, 24, 60, 44)
    ctx.fill()
    ctx.fillStyle = css(mix(far, p.night, 0.3))
    for (const [x, y] of [
      [-44, 8],
      [-26, -5],
      [-6, -11],
      [12, -7],
    ]) {
      ctx.beginPath()
      ctx.moveTo(x - 7, y + 8)
      ctx.lineTo(x, y - 9)
      ctx.lineTo(x + 7, y + 6)
      ctx.fill()
    }
    halo(ctx, p.warm, 71, -25, item.phase ? 11 : 6, item.phase ? 1 : 0.6)
    ctx.fillStyle = css(mix(p.warm, p.pale, 0.4))
    ctx.beginPath()
    ctx.arc(71, -25, 1.6, 0, Math.PI * 2)
    ctx.fill()
  },
  shootingstar: (ctx, p) => {
    const tail = ctx.createLinearGradient(-64, 0, 0, 0)
    tail.addColorStop(0, css(p.pale, 0))
    tail.addColorStop(1, css(p.pale, 0.95))
    ctx.fillStyle = tail
    ctx.beginPath()
    ctx.moveTo(-64, 0)
    ctx.lineTo(0, -1.3)
    ctx.lineTo(0, 1.3)
    ctx.fill()
    halo(ctx, p.pale, 0, 0, 9, 0.9)
  },
  text: (ctx, p, item) => {
    ctx.font = '700 9px ui-monospace, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const w = ctx.measureText(item.text).width + 10
    ctx.fillStyle = css(mix(p.night, [0, 0, 0], 0.4), 0.88)
    ctx.beginPath()
    ctx.roundRect(-w / 2, -8, w, 15, 3)
    ctx.fill()
    ctx.fillStyle = css(item.text === 'YOU WIN' ? p.warm : p.danger)
    ctx.fillText(item.text, 0, 0)
  },
}

export function drawItem(ctx: Ctx, s: Stage, p: Palette, item: Item): void {
  if (item.alpha <= 0 || item.scale <= 0) return
  ctx.save()
  ctx.globalAlpha = clamp(item.alpha, 0, 1)
  const sail = item.kind === 'boat' || item.kind === 'paperboat'
  ctx.translate(item.x, item.y + (sail ? Math.sin(s.time * 1.6 + item.x * 0.1) * 0.9 : 0))
  ctx.rotate(item.rot)
  ctx.scale(item.scale * (item.flip ? -1 : 1), item.scale)
  ITEMS[item.kind](ctx, p, item, s.time)
  ctx.restore()
}

/** The string from Wick's hand to the kite. */
export function drawKiteString(ctx: Ctx, s: Stage, p: Palette): void {
  const item = s.items.find((other) => other.kind === 'kite')
  if (!item || !s.wick.shown) return
  ctx.strokeStyle = css(p.pale, 0.45)
  ctx.lineWidth = 0.4
  ctx.beginPath()
  ctx.moveTo(s.wick.x - 3 * s.wick.facing, STREET - 20)
  ctx.quadraticCurveTo((s.wick.x + item.x) / 2, (item.y + STREET) / 2 + 8, item.x, item.y)
  ctx.stroke()
}
