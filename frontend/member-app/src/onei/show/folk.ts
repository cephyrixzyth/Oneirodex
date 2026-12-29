/** Draws the small residents: Wick, the cat, the gull and the little crab. */
import type { CatShape } from './cat'
import { clamp, lerp } from './motion'
import { css, mix, type Palette, type Rgb } from './palette'
import { halo } from './scenery'
import type { Item, Stage } from './stage'

type Ctx = CanvasRenderingContext2D

/** Sizes against Onei: Wick comes up to its knees. */
const WICK = 1.42
const CAT = 1.12

function dot(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

/** Wick's rowing boat, for the places where the street is water. */
function dinghy(ctx: Ctx, p: Palette, front: boolean): void {
  const wood = mix(mix(p.warm, p.danger, 0.35), p.night, 0.55)
  if (!front) {
    ctx.fillStyle = css(mix(wood, p.night, 0.45))
    ctx.beginPath()
    ctx.ellipse(0, -2.6, 15.4, 2.6, 0, 0, Math.PI * 2)
    ctx.fill()
    return
  }
  const hull = ctx.createLinearGradient(0, -3, 0, 6)
  hull.addColorStop(0, css(mix(wood, p.pale, 0.14)))
  hull.addColorStop(1, css(mix(wood, p.night, 0.5)))
  ctx.fillStyle = hull
  ctx.beginPath()
  ctx.moveTo(-16.4, -3.4)
  ctx.quadraticCurveTo(0, 1.2, 17.6, -4.4)
  ctx.quadraticCurveTo(12, 5.4, 4, 5.4)
  ctx.lineTo(-7, 5.4)
  ctx.quadraticCurveTo(-14, 5, -16.4, -3.4)
  ctx.fill()
  ctx.strokeStyle = css(mix(wood, p.pale, 0.35))
  ctx.lineWidth = 0.9
  ctx.beginPath()
  ctx.moveTo(-16.4, -3.4)
  ctx.quadraticCurveTo(0, 1.2, 17.6, -4.4)
  ctx.stroke()
}

export function drawWick(ctx: Ctx, s: Stage, p: Palette): void {
  const w = s.wick
  if (!w.shown) return
  const { sin, cos, PI } = Math
  const afloat = s.setting.water
  const coat = mix(p.danger, p.night, 0.1)
  const trim = mix(coat, p.pale, 0.32)
  const dark = mix(p.night, coat, 0.16)
  const sit = clamp(w.sit.value, 0, 1)
  const turn = Math.abs(w.turn) < 0.12 ? 0.12 * (Math.sign(w.turn) || 1) : w.turn
  const step = w.stride * 0.42
  const bob = afloat ? 0 : Math.abs(sin(step)) * 1.1 * w.pace
  const trail = w.trail.value
  ctx.save()
  ctx.translate(w.x, w.y - w.hop - (afloat ? 0 : bob * 0.6))
  if (afloat) {
    ctx.translate(0, sin(s.time * 1.5) * 0.7)
    ctx.rotate(sin(s.time * 1.1) * 0.035)
  }
  if (!afloat) {
    ctx.fillStyle = css(mix(p.night, [0, 0, 0], 0.6), 0.35)
    ctx.beginPath()
    ctx.ellipse(0, w.hop + 0.4, 8 - w.hop * 0.15, 1.5, 0, 0, PI * 2)
    ctx.fill()
  }
  ctx.scale(turn * WICK, WICK)
  if (afloat) dinghy(ctx, p, false)
  const drop = sit * (afloat ? 0 : 3.2)
  const lean = w.pace * 0.09
  // Legs and boots.
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (!afloat) {
    for (const side of [-1, 1]) {
      const k = step + (side > 0 ? 0 : PI)
      const footX = lerp(side * 1.5 + sin(k) * 3 * w.pace, 5 + side * 0.9, sit)
      const footY = lerp(-Math.max(0, cos(k)) * 1.7 * w.pace, -0.6, sit)
      ctx.strokeStyle = css(dark)
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(side * 1.2, -5.4 + drop)
      ctx.quadraticCurveTo(lerp(side * 1.4 + 0.8, 3.6, sit), -2.8 + drop * 0.2, footX, footY - 0.9)
      ctx.stroke()
      ctx.fillStyle = css(mix(dark, p.warm, 0.22))
      ctx.beginPath()
      ctx.ellipse(footX + 0.7, footY - 0.7, 1.9, 1, 0, 0, PI * 2)
      ctx.fill()
    }
  }
  ctx.translate(0, drop)
  ctx.rotate(lean)

  // Scarf ends, blowing behind.
  const flap = sin(s.time * 5.4) * 1.1
  ctx.strokeStyle = css(mix(p.accent2, p.night, 0.12))
  ctx.lineWidth = 1.7
  ctx.beginPath()
  ctx.moveTo(-2.4, -12)
  ctx.bezierCurveTo(-5, -12.4, -6.4, -11 + flap * 0.4, -8.6 - w.pace * 2.2, -11.4 + flap)
  ctx.moveTo(-2.4, -11.6)
  ctx.bezierCurveTo(-4.4, -10.4, -5, -9 + flap * 0.3, -7 - w.pace * 2.6, -8.8 + flap * 1.2)
  ctx.stroke()

  // The free arm: behind the coat while it hangs, in front once it is raised.
  const angle = w.swing.value
  const drawArm = () => {
    const [ax, ay] = [-1.6, -10.4]
    const covers = w.arm === 'cover' || w.arm === 'poke' ? 1 : -1
    const hx = ax + sin(angle) * 6.2 * covers
    const hy = ay + cos(angle) * 6.2
    ctx.strokeStyle = css(mix(coat, p.night, 0.22))
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.moveTo(ax, ay)
    ctx.quadraticCurveTo(lerp(ax, hx, 0.5) - 0.7, lerp(ay, hy, 0.5) + 0.5, hx, hy)
    ctx.stroke()
    ctx.fillStyle = css(mix(p.pale, p.warm, 0.35))
    dot(ctx, hx, hy, 1.25)
  }
  const raised = angle > 1
  if (!raised) drawArm()

  // Raincoat, flared at the hem.
  const sway = sin(step) * 0.7 * w.pace - trail * 1.4
  const cloth = ctx.createLinearGradient(-5, 0, 5, 0)
  cloth.addColorStop(0, css(mix(coat, p.night, 0.38)))
  cloth.addColorStop(0.55, css(coat))
  cloth.addColorStop(1, css(mix(coat, p.pale, 0.12)))
  ctx.fillStyle = cloth
  ctx.beginPath()
  ctx.moveTo(-2.4, -13)
  ctx.bezierCurveTo(-4.6, -10, -5.2, -7, -5.6 + sway, -3.4)
  ctx.quadraticCurveTo(sway * 0.5, -2.2, 5.4 + sway, -3.4)
  ctx.bezierCurveTo(4.8, -7, 4.2, -10, 2.4, -13)
  ctx.fill()
  ctx.strokeStyle = css(trim, 0.8)
  ctx.lineWidth = 0.8
  ctx.beginPath()
  ctx.moveTo(-5.4 + sway, -3.7)
  ctx.quadraticCurveTo(sway * 0.5, -2.5, 5.2 + sway, -3.7)
  ctx.stroke()
  ctx.fillStyle = css(mix(p.warm, p.pale, 0.3))
  for (const y of [-9.4, -6.8]) dot(ctx, 1.9 + sway * 0.2, y, 0.55)

  // Hood with a tip that trails, then the face in its shadow.
  const gaze = clamp(w.gaze.value, -0.5, 1)
  ctx.save()
  ctx.translate(0, -16.4)
  ctx.rotate(-gaze * 0.3)
  const tip = trail * 5 - 5.8
  ctx.fillStyle = css(mix(coat, p.night, 0.16))
  ctx.beginPath()
  ctx.moveTo(-3.6, -3.2)
  ctx.bezierCurveTo(-4.4, -7, tip, -8.4 + trail, tip - 1.6, -6.4 - trail * 2)
  ctx.bezierCurveTo(tip + 1.6, -5, -5, -1, -5, 1.2)
  ctx.fill()
  ctx.fillStyle = cloth
  ctx.beginPath()
  ctx.ellipse(0, 0, 5.3, 5.2, 0, 0, PI * 2)
  ctx.fill()
  ctx.fillStyle = css(mix(coat, p.night, 0.55))
  ctx.beginPath()
  ctx.ellipse(1.4, 0.4, 3.9, 3.9, 0, 0, PI * 2)
  ctx.fill()
  ctx.fillStyle = css(mix(p.pale, p.warm, 0.3))
  ctx.beginPath()
  ctx.ellipse(1.8, 0.7, 3.4, 3.3, 0, 0, PI * 2)
  ctx.fill()
  ctx.fillStyle = css(p.danger, 0.4)
  dot(ctx, -0.2, 1.9, 0.8)
  dot(ctx, 4.2, 1.9, 0.7)
  const shut = w.arm === 'cover' || (s.time * 0.31) % 1 > 0.965
  ctx.fillStyle = css(p.night)
  ctx.strokeStyle = css(p.night)
  ctx.lineWidth = 0.55
  for (const x of [0.9, 3.6]) {
    ctx.beginPath()
    if (shut) {
      ctx.moveTo(x - 0.7, 0.5)
      ctx.lineTo(x + 0.7, 0.5)
      ctx.stroke()
    } else {
      ctx.ellipse(x, 0.4 - gaze * 0.5, 0.62, 0.85, 0, 0, PI * 2)
      ctx.fill()
    }
  }
  ctx.beginPath()
  if (w.hop > 1 || w.arm === 'wave') {
    ctx.ellipse(2.3, 2.2, 0.8, 0.7, 0, 0, PI * 2)
    ctx.fill()
  } else {
    ctx.arc(2.3, 1.6, 0.8, 0.3, PI - 0.3)
    ctx.stroke()
  }
  ctx.restore()
  // The scarf round the neck.
  ctx.strokeStyle = css(p.accent2)
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(-3, -11.9)
  ctx.quadraticCurveTo(0.4, -10.6, 3.2, -11.9)
  ctx.stroke()

  // The lantern hangs from a stick and swings with the walk.
  ctx.strokeStyle = css(mix(coat, p.night, 0.12))
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.moveTo(1.8, -10)
  ctx.quadraticCurveTo(3.6, -8.2, 5.6, -9)
  ctx.stroke()
  ctx.strokeStyle = css(mix(p.night, p.warm, 0.4))
  ctx.lineWidth = 0.8
  ctx.beginPath()
  ctx.moveTo(4.6, -8)
  ctx.lineTo(9.6, -13)
  ctx.stroke()
  ctx.fillStyle = css(mix(p.pale, p.warm, 0.35))
  dot(ctx, 5.7, -9, 1.2)
  ctx.save()
  ctx.translate(9.6, -13)
  ctx.rotate(sin(step * 1.0) * 0.28 * w.pace - trail * 0.5 + sin(s.time * 1.7) * 0.05)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  halo(ctx, p.warm, 0, 5, 17, 0.5)
  ctx.restore()
  ctx.strokeStyle = css(mix(p.night, p.pale, 0.35))
  ctx.lineWidth = 0.5
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(0, 2.6)
  ctx.stroke()
  ctx.fillStyle = css(mix(p.warm, p.pale, 0.4))
  ctx.beginPath()
  ctx.roundRect(-1.7, 3, 3.4, 4.2, 0.9)
  ctx.fill()
  ctx.fillStyle = css(mix(p.night, p.surface, 0.5))
  ctx.beginPath()
  ctx.roundRect(-2.1, 2.3, 4.2, 1.1, 0.5)
  ctx.roundRect(-2.1, 6.9, 4.2, 1.1, 0.5)
  ctx.fill()
  ctx.restore()
  if (raised) drawArm()
  if (afloat) {
    ctx.rotate(-lean)
    dinghy(ctx, p, true)
  }
  ctx.restore()
}

/** Where the kite string or a small thing leaves Wick's free hand, in the world. */
export function wickHand(s: Stage): [number, number] {
  const w = s.wick
  const angle = w.swing.value
  return [
    w.x + (-1.6 - Math.sin(angle) * 6.2) * WICK * w.turn,
    w.y - w.hop + (-10.4 + Math.cos(angle) * 6.2) * WICK,
  ]
}

function paw(
  ctx: Ctx,
  from: [number, number],
  to: [number, number],
  thick: number,
  sock: Rgb | null,
): void {
  ctx.lineWidth = thick
  ctx.beginPath()
  ctx.moveTo(...from)
  // Cats' legs bend a little; a straight line reads as a stick.
  const mid = [(from[0] + to[0]) / 2 - 0.7, (from[1] + to[1]) / 2 + 0.3]
  ctx.quadraticCurveTo(mid[0], mid[1], to[0], to[1] - thick * 0.4)
  ctx.stroke()
  if (!sock) return
  ctx.fillStyle = css(sock)
  ctx.beginPath()
  ctx.ellipse(to[0] + 0.5, to[1] - 0.8, thick * 0.62, thick * 0.42, 0, 0, Math.PI * 2)
  ctx.fill()
}

/** The outline round hips and chest, with the back and belly drawn as curves. */
function torso(ctx: Ctx, c: CatShape): void {
  const angle = Math.atan2(c.chestY - c.hipY, c.chestX - c.hipX)
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
  const middle = [(c.hipX + c.chestX) / 2, (c.hipY + c.chestY) / 2]
  const waist = Math.min(c.hipR, c.chestR) * 0.94
  ctx.beginPath()
  ctx.arc(c.hipX, c.hipY, c.hipR, angle + Math.PI / 2, angle - Math.PI / 2)
  ctx.quadraticCurveTo(
    middle[0] + sin * waist * 1.12,
    middle[1] - cos * waist * 1.12,
    c.chestX + sin * c.chestR,
    c.chestY - cos * c.chestR,
  )
  ctx.arc(c.chestX, c.chestY, c.chestR, angle - Math.PI / 2, angle + Math.PI / 2)
  ctx.quadraticCurveTo(
    middle[0] - sin * waist * 0.8,
    middle[1] + cos * waist * 0.8,
    c.hipX - sin * c.hipR,
    c.hipY + cos * c.hipR,
  )
  ctx.closePath()
}

export function drawCat(ctx: Ctx, s: Stage, p: Palette): void {
  const { cat } = s
  if (!cat.shown) return
  const c = cat.shape
  const [x, y] = s.catAt()
  const ginger = mix(mix(p.warm, p.danger, 0.32), p.night, 0.12)
  const shade = mix(ginger, p.night, 0.36)
  const cream = mix(p.pale, p.warm, 0.22)
  const turn = Math.abs(cat.turn) < 0.15 ? 0.15 * (Math.sign(cat.turn) || 1) : cat.turn
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(cat.aboard ? s.onei.tilt.value : 0)
  // Turns about the middle of the body, not the feet.
  ctx.translate(0, -6)
  ctx.scale(turn * CAT * (1 + cat.squash * 0.5), CAT * (1 - cat.squash))
  ctx.rotate(cat.rot)
  ctx.translate(0, 6)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const curled = clamp((c.t3x + 4) / 9, 0, 1)

  const tail = () => {
    const root: [number, number] = [c.hipX - c.hipR * 0.7, c.hipY - c.hipR * 0.1]
    for (const [wide, tone] of [
      [3.1, shade],
      [2.3, ginger],
    ] as const) {
      ctx.strokeStyle = css(tone)
      ctx.lineWidth = wide
      ctx.beginPath()
      ctx.moveTo(...root)
      ctx.bezierCurveTo(c.t1x, c.t1y, c.t2x, c.t2y, c.t3x, c.t3y)
      ctx.stroke()
    }
    ctx.fillStyle = css(cream)
    dot(ctx, c.t3x, c.t3y, 1.3)
  }
  if (curled < 0.5) tail()
  // The far legs, in shade.
  ctx.strokeStyle = css(shade)
  paw(ctx, [c.chestX - 0.6, c.chestY + 1], [c.f2x, c.f2y], 2, null)
  paw(ctx, [c.hipX - 0.4, c.hipY + 1], [c.b2x, c.b2y], 2.3, null)

  torso(ctx, c)
  const top = Math.min(c.hipY - c.hipR, c.chestY - c.chestR)
  const coat = ctx.createLinearGradient(0, top, 0, Math.max(c.hipY, c.chestY) + 4)
  coat.addColorStop(0, css(mix(ginger, p.pale, 0.14)))
  coat.addColorStop(0.5, css(ginger))
  coat.addColorStop(1, css(shade))
  ctx.fillStyle = coat
  ctx.fill()
  ctx.save()
  ctx.clip()
  ctx.strokeStyle = css(shade, 0.8)
  ctx.lineWidth = 0.95
  for (let i = 0; i < 5; i += 1) {
    const k = i / 4.6
    const sx = lerp(c.hipX - 1.8, c.chestX, k)
    const sy = lerp(c.hipY - c.hipR, c.chestY - c.chestR, k)
    ctx.beginPath()
    ctx.moveTo(sx, sy - 0.6)
    ctx.quadraticCurveTo(sx - 0.9, sy + 1.6, sx - 0.2, sy + 3)
    ctx.stroke()
  }
  ctx.fillStyle = css(cream, 0.95)
  ctx.beginPath()
  ctx.ellipse(c.chestX + 1.6, c.chestY + 1.4, 2, 2.7, 0.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  ctx.strokeStyle = css(ginger)
  paw(ctx, [c.hipX + 0.4, c.hipY + 1], [c.b1x, c.b1y], 2.7, cream)
  paw(ctx, [c.chestX + 0.6, c.chestY + 0.8], [c.f1x, c.f1y], 2.2, cream)

  // Head: ears that fold back, stripes, muzzle and whiskers.
  ctx.save()
  ctx.translate(c.headX, c.headY)
  ctx.rotate(c.headTilt + (cat.pose === 'sit' ? cat.gaze * 0.25 : 0))
  for (const side of [-1, 1]) {
    const back = (1 - clamp(c.ears, 0, 1)) * 1.9
    const ex = side * 2.1
    ctx.fillStyle = css(side < 0 ? shade : ginger)
    ctx.beginPath()
    ctx.moveTo(ex - 1.5, -1.6)
    ctx.quadraticCurveTo(
      ex + side * 0.4 - back,
      -4.6 + back * 0.7,
      ex + side * 0.9 - back,
      -6 + back,
    )
    ctx.quadraticCurveTo(ex + 1.4 - back * 0.4, -4, ex + 1.6, -1.4)
    ctx.fill()
    ctx.fillStyle = css(mix(p.danger, cream, 0.45), 0.75)
    ctx.beginPath()
    ctx.moveTo(ex - 0.5, -2.4)
    ctx.lineTo(ex + side * 0.7 - back * 0.8, -4.7 + back)
    ctx.lineTo(ex + 0.8, -2.2)
    ctx.fill()
  }
  const fur = ctx.createLinearGradient(0, -4, 0, 4)
  fur.addColorStop(0, css(mix(ginger, p.pale, 0.1)))
  fur.addColorStop(1, css(mix(ginger, p.night, 0.08)))
  ctx.fillStyle = fur
  ctx.beginPath()
  ctx.ellipse(0, 0, 4.2, 3.6, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = css(shade)
  ctx.lineWidth = 0.7
  ctx.beginPath()
  for (const x of [-1, 0.2, 1.4]) {
    ctx.moveTo(x, -3.3)
    ctx.lineTo(x * 0.8 + 0.1, -1.9)
  }
  ctx.stroke()
  ctx.fillStyle = css(cream)
  ctx.beginPath()
  ctx.ellipse(1.6, 1.5, 2.2, 1.6, 0, 0, Math.PI * 2)
  ctx.fill()
  const open = clamp(c.eyes, 0, 1.2) * ((s.time * 0.23) % 1 > 0.97 ? 0.1 : 1)
  for (const x of [-0.7, 2.7]) {
    if (open < 0.25) {
      ctx.strokeStyle = css(p.night)
      ctx.lineWidth = 0.6
      ctx.beginPath()
      ctx.arc(x, -0.5, 0.95, 0.35, Math.PI - 0.35)
      ctx.stroke()
      continue
    }
    ctx.fillStyle = css(mix(p.leaf, p.pale, 0.55))
    ctx.beginPath()
    ctx.ellipse(x, -0.2, 0.95, 1.05 * Math.min(1, open), 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = css(p.night)
    ctx.beginPath()
    ctx.ellipse(
      x + 0.15,
      -0.2,
      open > 1.05 ? 0.7 : 0.45,
      0.95 * Math.min(1, open),
      0,
      0,
      Math.PI * 2,
    )
    ctx.fill()
  }
  ctx.fillStyle = css(mix(p.danger, p.night, 0.2))
  dot(ctx, 1.7, 0.9, 0.5)
  ctx.strokeStyle = css(p.pale, 0.55)
  ctx.lineWidth = 0.28
  ctx.beginPath()
  for (const side of [-1, 1]) {
    for (const dy of [0, 0.9]) {
      ctx.moveTo(1.6 + side * 1.6, 1.4 + dy * 0.5)
      ctx.lineTo(1.6 + side * 5, 0.9 + dy * 1.4)
    }
  }
  ctx.stroke()
  ctx.restore()
  if (curled >= 0.5) tail()
  ctx.restore()
}

/** `phase` 1 flies, 0 stands with its wings folded, and anything between is landing. */
export function drawGull(ctx: Ctx, p: Palette, item: Item, time: number): void {
  const fly = clamp(item.phase, 0, 1)
  const white = mix(p.pale, p.info, 0.06)
  const grey = mix(p.pale, p.night, 0.36)
  // A strong downstroke and a quicker recovery, not an even flap.
  const t = (time * 2.1) % 1
  const beat = t < 0.6 ? Math.cos((t / 0.6) * Math.PI) : -Math.cos(((t - 0.6) / 0.4) * Math.PI)
  const wing = (far: boolean) => {
    const lift = (far ? 0.85 : 1) * beat
    // Shoulder, wrist and tip, folding down along the back when it stands.
    const wristX = lerp(-6.5, -2.6 - lift * 1.2, fly)
    const wristY = lerp(-6.4, -7.4 - lift * 9, fly)
    const tipX = lerp(-13, -10.6 - Math.abs(lift) * 1.5, fly)
    const tipY = lerp(-2.4, -6.4 - Math.sin(time * 13.2 - 0.9) * 3 - lift * 13, fly)
    ctx.fillStyle = css(far ? mix(grey, p.night, 0.3) : grey)
    ctx.beginPath()
    ctx.moveTo(3.4, -5.8)
    ctx.quadraticCurveTo(lerp(-1, 1.6, fly), wristY - 1.6, wristX, wristY)
    ctx.quadraticCurveTo(lerp(wristX, tipX, 0.5), wristY - 1.4 * fly - 0.4, tipX, tipY)
    ctx.quadraticCurveTo(lerp(-6, -5, fly), lerp(-1.8, wristY + 4.4, fly), -3, -2.8)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = css(mix(p.night, grey, 0.25))
    ctx.beginPath()
    ctx.moveTo(tipX, tipY)
    ctx.lineTo(lerp(tipX, wristX, 0.36), lerp(tipY, wristY, 0.36) - 0.9)
    ctx.lineTo(lerp(tipX, -3, 0.3), lerp(tipY, -2.8, 0.3))
    ctx.fill()
  }
  ctx.translate(0, fly * -Math.max(0, beat) * 1.2)
  if (fly > 0.4) wing(true)
  if (fly < 0.7) {
    ctx.strokeStyle = css(mix(p.warm, p.danger, 0.25))
    ctx.lineWidth = 0.8
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (const x of [-0.6, 1.8]) {
      ctx.moveTo(x, -1.8)
      ctx.lineTo(x + 0.2, 0.2)
      ctx.lineTo(x + 1.5, 0.3)
    }
    ctx.stroke()
  }
  ctx.fillStyle = css(white)
  // Tail, body and head.
  ctx.beginPath()
  ctx.moveTo(-6, -4.6)
  ctx.lineTo(-11.4, -4.4)
  ctx.lineTo(-10.6, -2.6)
  ctx.lineTo(-5, -2.4)
  ctx.fill()
  const fluff = ctx.createLinearGradient(0, -8, 0, -0.5)
  fluff.addColorStop(0, css(white))
  fluff.addColorStop(1, css(mix(white, p.night, 0.24)))
  ctx.fillStyle = fluff
  ctx.beginPath()
  ctx.ellipse(-0.6, -4.3, 7, 3.4, -0.14, 0, Math.PI * 2)
  ctx.fill()
  const nod = fly > 0.5 ? 0 : (time * 0.7) % 1 > 0.8 ? Math.sin(time * 16) * 0.7 : 0
  ctx.fillStyle = css(white)
  ctx.beginPath()
  ctx.ellipse(5.2, -6.4, 2.6, 3, 0.5, 0, Math.PI * 2)
  ctx.arc(7.2 + nod, -8.6, 2.8, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = css(mix(p.warm, p.danger, 0.2))
  ctx.beginPath()
  ctx.moveTo(9.4 + nod, -9.4)
  ctx.quadraticCurveTo(13, -9.2, 14 + nod, -7.4)
  ctx.lineTo(9.4 + nod, -7.4)
  ctx.fill()
  ctx.fillStyle = css(p.night)
  dot(ctx, 8 + nod, -9.2, 0.65)
  if (fly > 0.02) wing(false)
  else {
    // Folded: one smooth wing with its dark tips over the tail.
    wing(false)
  }
}

/** `phase` 1 walks; `left` and `right` raise the claws; `rot` is left to the routine. */
export function drawCrablet(ctx: Ctx, p: Palette, item: Item, time: number): void {
  const shell = mix(mix(p.danger, p.warm, 0.35), p.night, 0.06)
  const dark = mix(shell, p.night, 0.42)
  const walk = item.phase
  const both = Math.min(item.left, item.right)
  const hop = Math.abs(Math.sin(time * 9)) * 4.5 * clamp(both * 2 - 1, 0, 1)
  ctx.fillStyle = css(mix(p.night, [0, 0, 0], 0.6), 0.32)
  ctx.beginPath()
  ctx.ellipse(0, 0.4, 9 - hop * 0.3, 1.4, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.scale(1.42, 1.42)
  ctx.translate(0, -hop + Math.sin(time * 2.6) * 0.2)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const side of [-1, 1]) {
    for (let i = 2; i >= 0; i -= 1) {
      const k = time * 20 + i * 2.1 + (side > 0 ? 1.4 : 0)
      const footX = side * (6 + i * 1.9) + Math.cos(k) * 1.3 * walk
      const footY = -Math.max(0, Math.sin(k)) * 1.6 * walk + hop * 0.4
      ctx.strokeStyle = css(mix(dark, shell, i * 0.25))
      ctx.lineWidth = 1.3
      ctx.beginPath()
      ctx.moveTo(side * 3, -4)
      ctx.quadraticCurveTo(side * (6 + i * 1.6), -6.4, footX, footY)
      ctx.stroke()
    }
  }
  // Eyes on stalks.
  for (const side of [-1, 1]) {
    ctx.strokeStyle = css(shell)
    ctx.lineWidth = 1.1
    ctx.beginPath()
    ctx.moveTo(side * 1.8, -7)
    ctx.lineTo(side * 2.1, -10.4)
    ctx.stroke()
    ctx.fillStyle = css(p.pale)
    dot(ctx, side * 2.1, -11, 1.5)
    ctx.fillStyle = css(p.night)
    dot(ctx, side * 2.1 + 0.5, -11.3, 0.85)
  }
  const back = ctx.createRadialGradient(-2, -8, 0.5, 0, -5, 7)
  back.addColorStop(0, css(mix(shell, p.pale, 0.35)))
  back.addColorStop(0.5, css(shell))
  back.addColorStop(1, css(dark))
  ctx.fillStyle = back
  ctx.beginPath()
  ctx.ellipse(0, -5.2, 6, 3.9, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = css(p.night)
  ctx.lineWidth = 0.65
  ctx.beginPath()
  ctx.arc(0, -5, 1.6, 0.35, Math.PI - 0.35)
  ctx.stroke()
  for (const side of [-1, 1]) {
    const up = clamp(side < 0 ? item.left : item.right, 0, 1.1)
    const cx = side * lerp(9.2, 8, up)
    const cy = lerp(-5.4, -13.4, up) + Math.sin(time * 12) * 0.5 * up
    ctx.strokeStyle = css(shell)
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.moveTo(side * 4.6, -5.6)
    ctx.quadraticCurveTo(side * 8.4, lerp(-3.4, -7, up), cx, cy)
    ctx.stroke()
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(-Math.PI / 2 + side * lerp(0.7, 0.15, up))
    ctx.fillStyle = css(mix(shell, p.pale, 0.12))
    const gape = 0.3 + up * 0.35
    ctx.beginPath()
    ctx.moveTo(-0.6, 0)
    ctx.arc(1.4, 0, 2.9, gape, Math.PI * 2 - gape)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }
}
