/** Draws the props, the tram and what Onei fishes with, in world coordinates. */
import { CREST, shape, SHELL } from './crab'
import { drawCrablet, drawGull, wickHand } from './folk'
import { clamp, lerp } from './motion'
import { css, mix, type Palette } from './palette'
import { halo } from './scenery'
import { GROUND, type Item, type Side, type Stage } from './stage'

type Ctx = CanvasRenderingContext2D

function dot(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

/** The rod and its line, or the spark, in Onei's claws. */
export function drawHeld(ctx: Ctx, s: Stage, p: Palette): void {
  for (const side of ['l', 'r'] as Side[]) {
    if (s.onei.hands[side].held !== 'spark') continue
    const [x, y] = s.clawTip(side)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    halo(ctx, p.warm, x, y - 4, 26, 0.8)
    ctx.restore()
    ctx.fillStyle = css(mix(p.warm, p.pale, 0.5))
    dot(ctx, x, y - 4 + Math.sin(s.time * 4), 2.8)
  }
  const { rod } = s.onei
  const out = clamp(rod.out.value, 0, 1.1)
  if (out < 0.03) return
  const [gx, gy] = s.clawTip('r')
  const [tx, ty] = s.rodTip()
  const along = Math.atan2(ty - gy, tx - gx)
  const [cos, sin] = [Math.cos(along), Math.sin(along)]
  // The middle lags behind the tip, which bends the rod.
  const bow = rod.bend.value * 13
  const mid = [lerp(gx, tx, 0.55) + sin * bow, lerp(gy, ty, 0.55) - cos * bow]
  const wood = mix(p.warm, p.night, 0.4)
  ctx.lineCap = 'round'
  ctx.strokeStyle = css(mix(wood, p.night, 0.35))
  ctx.lineWidth = 2.8
  ctx.beginPath()
  ctx.moveTo(gx - cos * 13 * out, gy - sin * 13 * out)
  ctx.lineTo(gx + cos * 5 * out, gy + sin * 5 * out)
  ctx.stroke()
  ctx.strokeStyle = css(wood)
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(gx, gy)
  ctx.quadraticCurveTo(mid[0], mid[1], tx, ty)
  ctx.stroke()
  if (out < 0.6) return
  const [ex, ey] = s.lineEnd()
  const slack = rod.line === 'water' ? 9 * (1 - clamp(rod.bend.value, 0, 1)) : 0
  ctx.strokeStyle = css(p.pale, 0.6)
  ctx.lineWidth = 0.45
  ctx.beginPath()
  ctx.moveTo(tx, ty)
  ctx.quadraticCurveTo(lerp(tx, ex, 0.5) - slack * 0.4, lerp(ty, ey, 0.5) + slack, ex, ey)
  ctx.stroke()
  ctx.fillStyle = css(p.danger)
  dot(ctx, ex, ey, 2.1)
  ctx.fillStyle = css(p.pale)
  ctx.beginPath()
  ctx.arc(ex, ey, 2.1, Math.PI, 0)
  ctx.fill()
}

function drawKeeper(ctx: Ctx, p: Palette): void {
  ctx.fillStyle = css(mix(p.info, p.night, 0.55))
  ctx.beginPath()
  ctx.roundRect(-4.4, -22.6, 8.8, 14, 3)
  ctx.fill()
  ctx.fillStyle = css(mix(mix(p.pale, p.warm, 0.4), p.night, 0.1))
  dot(ctx, 0, -25.6, 3.1)
  // A white mustache under a peaked cap.
  ctx.fillStyle = css(p.pale)
  ctx.beginPath()
  ctx.ellipse(0, -23.9, 2.2, 0.8, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = css(p.night)
  dot(ctx, -1.2, -25.8, 0.4)
  dot(ctx, 1.2, -25.8, 0.4)
  ctx.fillStyle = css(mix(p.info, p.night, 0.62))
  ctx.beginPath()
  ctx.roundRect(-3.5, -29.8, 7, 3, [2, 2, 0.4, 0.4])
  ctx.rect(-4.2, -27.4, 8.4, 0.9)
  ctx.fill()
  ctx.fillStyle = css(p.warm)
  dot(ctx, 0, -28.4, 0.6)
}

export function drawTram(ctx: Ctx, s: Stage, p: Palette): void {
  const { tram } = s
  if (!tram.shown) return
  const y = GROUND + 28
  const { sin } = Math
  const paint = mix(p.danger, p.night, 0.36)
  const iron = mix(p.night, p.pale, 0.12)
  ctx.save()
  ctx.translate(tram.x, y)
  // Wheels first: they stay on the rail while the body rocks on its springs.
  for (const x of [-27, -15, 15, 27]) {
    ctx.save()
    ctx.translate(x, -2.4)
    ctx.fillStyle = css(mix(p.night, [0, 0, 0], 0.4))
    dot(ctx, 0, 0, 4)
    ctx.rotate(tram.rolled / 4)
    ctx.strokeStyle = css(mix(iron, p.pale, 0.25))
    ctx.lineWidth = 0.8
    ctx.beginPath()
    ctx.arc(0, 0, 2.8, 0, Math.PI * 2)
    for (const a of [0, Math.PI / 2]) {
      ctx.moveTo(-Math.cos(a) * 2.8, -sin(a) * 2.8)
      ctx.lineTo(Math.cos(a) * 2.8, sin(a) * 2.8)
    }
    ctx.stroke()
    ctx.restore()
  }
  ctx.translate(0, sin(tram.rolled / 7) * 0.45)
  ctx.rotate(sin(tram.rolled / 19) * 0.006)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  const beam = ctx.createLinearGradient(46, 0, 128, 0)
  beam.addColorStop(0, css(p.warm, 0.42))
  beam.addColorStop(1, css(p.warm, 0))
  ctx.fillStyle = beam
  ctx.beginPath()
  ctx.moveTo(46, -10)
  ctx.lineTo(130, -22)
  ctx.lineTo(130, 3)
  ctx.lineTo(46, -7)
  ctx.fill()
  halo(ctx, p.warm, 0, -20, 66, 0.28)
  ctx.restore()
  // Pole to the wire, with a spark now and then.
  ctx.strokeStyle = css(mix(p.night, p.pale, 0.3))
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(-6, -40)
  ctx.lineTo(-24, -62)
  ctx.moveTo(-28, -62)
  ctx.lineTo(-20, -62)
  ctx.stroke()
  if (!s.calm && Math.abs(tram.speed) > 0.1 && sin(tram.rolled * 0.31) > 0.96) {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    halo(ctx, p.info, -24, -62, 9, 0.9)
    ctx.restore()
  }
  // The Tram Keeper comes up through the roof hatch with a cup.
  if (tram.offer > 0.02) {
    ctx.save()
    ctx.translate(22, -28 - clamp(tram.offer, 0, 1) * 9)
    ctx.strokeStyle = css(mix(p.info, p.night, 0.5))
    ctx.lineWidth = 2.6
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(-1, -19)
    ctx.quadraticCurveTo(-5, -14, -9.4, -17.4)
    ctx.stroke()
    drawKeeper(ctx, p)
    ctx.fillStyle = css(mix(mix(p.pale, p.warm, 0.4), p.night, 0.12))
    dot(ctx, -10, -18, 1.3)
    ctx.restore()
  }
  // Roof, body, skirt and the lit windows.
  ctx.fillStyle = css(iron)
  ctx.beginPath()
  ctx.roundRect(-43, -42.5, 86, 5, 2.5)
  ctx.roundRect(-26, -45.5, 52, 4, 2)
  ctx.fill()
  const side = ctx.createLinearGradient(0, -38, 0, -2)
  side.addColorStop(0, css(mix(paint, p.pale, 0.16)))
  side.addColorStop(0.6, css(paint))
  side.addColorStop(1, css(mix(paint, p.night, 0.45)))
  ctx.fillStyle = side
  ctx.beginPath()
  ctx.roundRect(-46, -38, 92, 34, [7, 9, 4, 4])
  ctx.fill()
  ctx.fillStyle = css(mix(p.pale, p.warm, 0.35), 0.85)
  ctx.fillRect(-46, -17.4, 92, 1.4)
  ctx.fillRect(-46, -15.2, 92, 0.6)
  ctx.fillStyle = css(mix(p.night, paint, 0.4))
  ctx.beginPath()
  ctx.roundRect(-34, -6, 68, 3.4, 1)
  ctx.fill()
  const lit = mix(p.warm, p.pale, 0.3)
  for (let i = 0; i < 6; i += 1) {
    const x = -41 + i * 13.8
    const cab = i === 5
    ctx.fillStyle = css(mix(paint, p.night, 0.5))
    ctx.beginPath()
    ctx.roundRect(x - 0.8, -33.6, 12.8, 14, 2.2)
    ctx.fill()
    const glass = ctx.createLinearGradient(0, -33, 0, -20)
    glass.addColorStop(0, css(mix(lit, p.pale, 0.2)))
    glass.addColorStop(1, css(mix(lit, paint, cab ? 0.35 : 0.2)))
    ctx.fillStyle = glass
    ctx.beginPath()
    ctx.roundRect(x, -32.8, 11.2, 12.4, 1.6)
    ctx.fill()
  }
  // Riders nod along with the rails; the Tram Keeper wears a peaked cap.
  const dark = mix(p.night, p.accent2, 0.15)
  ctx.save()
  ctx.beginPath()
  ctx.rect(-41, -32.8, 81, 12.4)
  ctx.clip()
  ctx.fillStyle = css(dark)
  for (const [i, x] of [-21.6, 5.8].entries()) {
    const nod = sin(tram.rolled / 7 + i * 2) * 0.6
    dot(ctx, x + nod * 0.5, -25 + nod, 2.9)
    ctx.beginPath()
    ctx.ellipse(x, -19.6, 4.2, 3.2, 0, Math.PI, 0)
    ctx.fill()
  }
  ctx.restore()
  // In the cab window, until there is tea to hand out.
  ctx.save()
  ctx.beginPath()
  ctx.rect(27.6, -32.8, 12, 12.4)
  ctx.clip()
  ctx.translate(34, clamp(tram.offer * 2, 0, 1) * 14)
  drawKeeper(ctx, p)
  ctx.restore()
  // Headlamp, number board and bumper.
  ctx.fillStyle = css(mix(p.warm, p.pale, 0.6))
  dot(ctx, 45, -9, 2.3)
  ctx.fillStyle = css(mix(p.night, [0, 0, 0], 0.3))
  ctx.beginPath()
  ctx.roundRect(-9, -42, 18, 5.4, 1.2)
  ctx.fill()
  ctx.fillStyle = css(p.warm)
  ctx.font = '700 4.4px ui-monospace, monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('NIGHT', 0, -39.2)
  ctx.restore()
}

type Draw = (ctx: Ctx, p: Palette, item: Item, time: number) => void

const paper = (p: Palette) => css(mix(p.pale, p.warm, 0.2))

const ITEMS: Record<Item['kind'], Draw> = {
  fish: (ctx, p, _item, time) => {
    const wag = Math.sin(time * 16) * 0.32
    const back = ctx.createLinearGradient(0, -4, 0, 4)
    back.addColorStop(0, css(mix(p.info, p.night, 0.1)))
    back.addColorStop(1, css(mix(p.info, p.pale, 0.65)))
    ctx.rotate(-wag * 0.4)
    ctx.save()
    ctx.translate(-5.4, 0)
    ctx.rotate(wag * 1.8)
    ctx.fillStyle = css(mix(p.info, p.accent2, 0.3))
    ctx.beginPath()
    ctx.moveTo(1, 0)
    ctx.quadraticCurveTo(-3, -1.4, -6, -5)
    ctx.quadraticCurveTo(-4.6, 0, -6, 5)
    ctx.quadraticCurveTo(-3, 1.4, 1, 0)
    ctx.fill()
    ctx.restore()
    ctx.fillStyle = css(mix(p.info, p.accent2, 0.3))
    ctx.beginPath()
    ctx.moveTo(2.4, -3)
    ctx.quadraticCurveTo(-1, -6.4, -3.4, -5)
    ctx.lineTo(-2.4, -2)
    ctx.fill()
    ctx.fillStyle = back
    ctx.beginPath()
    ctx.moveTo(8, 0.2)
    ctx.quadraticCurveTo(3, -5.6, -5.6, 0)
    ctx.quadraticCurveTo(3, 5.6, 8, 0.2)
    ctx.fill()
    ctx.fillStyle = css(p.pale)
    dot(ctx, 4.6, -0.8, 1.25)
    ctx.fillStyle = css(p.night)
    dot(ctx, 4.8, -0.8, 0.7)
  },
  bigfish: (ctx, p, item, time) => {
    // The body bends along the jump; the tail follows a beat later.
    const flex = Math.sin(time * 5) * 0.1
    const top = mix(p.info, p.night, 0.42)
    const back = ctx.createLinearGradient(0, -24, 0, 24)
    back.addColorStop(0, css(mix(top, p.pale, 0.12)))
    back.addColorStop(0.55, css(top))
    back.addColorStop(0.68, css(mix(p.pale, p.info, 0.45)))
    back.addColorStop(1, css(mix(p.pale, p.info, 0.25)))
    ctx.save()
    ctx.translate(-40, 0)
    ctx.rotate(flex * 2.4 + item.phase * 0.35)
    ctx.fillStyle = css(top)
    ctx.beginPath()
    ctx.moveTo(8, -7)
    ctx.quadraticCurveTo(-8, -4, -15, -4)
    ctx.quadraticCurveTo(-24, -10, -27, -19)
    ctx.quadraticCurveTo(-13, -15, -11, -2)
    ctx.quadraticCurveTo(-14, 11, -28, 14)
    ctx.quadraticCurveTo(-22, 4, -14, 2.4)
    ctx.quadraticCurveTo(-4, 5, 8, 8)
    ctx.fill()
    ctx.restore()
    ctx.fillStyle = css(mix(top, p.night, 0.2))
    ctx.beginPath()
    ctx.moveTo(4, -18)
    ctx.quadraticCurveTo(-6, -31, -19, -31)
    ctx.quadraticCurveTo(-15, -22, -16, -13)
    ctx.fill()
    ctx.fillStyle = back
    ctx.beginPath()
    ctx.moveTo(48, 1)
    ctx.bezierCurveTo(42, -20, 12, -25, -12, -17)
    ctx.quadraticCurveTo(-28, -12, -40, -5)
    ctx.quadraticCurveTo(-42, 2, -38, 6)
    ctx.bezierCurveTo(-14, 19, 40, 28, 48, 1)
    ctx.fill()
    // Throat pleats, a smile, gills and a flipper.
    ctx.strokeStyle = css(mix(p.info, p.night, 0.3), 0.55)
    ctx.lineWidth = 0.9
    ctx.beginPath()
    for (let i = 0; i < 4; i += 1) {
      ctx.moveTo(41 - i * 3, 9 + i * 1.7)
      ctx.quadraticCurveTo(22, 14 + i * 2, 4, 9 + i * 2.4)
    }
    ctx.stroke()
    ctx.strokeStyle = css(p.night, 0.75)
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(47, 2.6)
    ctx.quadraticCurveTo(38, 8, 29, 3.4)
    ctx.stroke()
    ctx.fillStyle = css(mix(top, p.night, 0.15))
    ctx.save()
    ctx.translate(12, 9)
    ctx.rotate(flex * 3)
    ctx.beginPath()
    ctx.moveTo(-4, -3)
    ctx.quadraticCurveTo(-7, 14, -20, 19)
    ctx.quadraticCurveTo(-20, 6, 5, -2)
    ctx.fill()
    ctx.restore()
    ctx.fillStyle = css(p.pale)
    dot(ctx, 28, -3.4, 3.2)
    ctx.fillStyle = css(p.night)
    dot(ctx, 28.6, -3.2, 2.3)
    ctx.fillStyle = css(p.pale)
    dot(ctx, 29.4, -4.2, 0.8)
    ctx.fillStyle = css(p.pale, 0.35)
    for (const [x, y, r] of [
      [12, -13, 1.6],
      [2, -11, 1.1],
      [20, -14, 1],
      [-10, -10, 1.3],
    ]) {
      dot(ctx, x, y, r)
    }
  },
  boot: (ctx, p) => {
    const leather = mix(mix(p.warm, p.danger, 0.4), p.night, 0.42)
    ctx.scale(1.35, 1.35)
    ctx.fillStyle = css(leather)
    ctx.beginPath()
    ctx.moveTo(-4.4, -8)
    ctx.lineTo(1.8, -8.4)
    ctx.quadraticCurveTo(1.4, -3.6, 3.4, -2.2)
    ctx.quadraticCurveTo(8.6, -1.8, 8.6, 2.6)
    ctx.lineTo(-4.6, 2.8)
    ctx.quadraticCurveTo(-3.4, -2.6, -4.4, -8)
    ctx.fill()
    ctx.fillStyle = css(mix(leather, p.pale, 0.2), 0.8)
    ctx.beginPath()
    ctx.ellipse(5.4, -0.2, 2, 0.8, 0.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = css(mix(leather, p.night, 0.55))
    ctx.beginPath()
    ctx.roundRect(-5, 2.4, 14, 1.8, 0.8)
    ctx.fill()
    ctx.fillStyle = css(mix(leather, p.pale, 0.12))
    ctx.beginPath()
    ctx.roundRect(-5, -9.4, 7.4, 2.2, 1)
    ctx.fill()
    ctx.strokeStyle = css(p.pale, 0.7)
    ctx.lineWidth = 0.6
    ctx.beginPath()
    for (const y of [-6, -4.2, -2.6]) {
      ctx.moveTo(-0.6, y)
      ctx.lineTo(2, y + 0.5)
    }
    ctx.stroke()
  },
  bottle: (ctx, p, item) => {
    ctx.scale(1.3, 1.3)
    ctx.fillStyle = paper(p)
    if (item.phase < 0.5) ctx.fillRect(-1.5, -3, 3, 8)
    const glass = mix(p.leaf, p.pale, 0.4)
    ctx.fillStyle = css(glass, 0.55)
    ctx.strokeStyle = css(mix(glass, p.pale, 0.4), 0.9)
    ctx.lineWidth = 0.6
    ctx.beginPath()
    ctx.moveTo(-1.2, -9)
    ctx.lineTo(-1.2, -6.4)
    ctx.quadraticCurveTo(-3.3, -5, -3.3, -2.4)
    ctx.lineTo(-3.3, 5.4)
    ctx.quadraticCurveTo(-3.2, 7, -1.6, 7)
    ctx.lineTo(1.6, 7)
    ctx.quadraticCurveTo(3.2, 7, 3.3, 5.4)
    ctx.lineTo(3.3, -2.4)
    ctx.quadraticCurveTo(3.3, -5, 1.2, -6.4)
    ctx.lineTo(1.2, -9)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = css(p.pale, 0.7)
    ctx.fillRect(-2.4, -2, 0.8, 5.6)
    if (item.phase < 0.5) {
      ctx.fillStyle = css(mix(p.warm, p.night, 0.4))
      ctx.fillRect(-1.3, -10.8, 2.6, 2.6)
    }
  },
  cup: (ctx, p, _item, time) => {
    ctx.scale(1.35, 1.35)
    const china = mix(p.pale, p.info, 0.08)
    ctx.strokeStyle = css(china)
    ctx.lineWidth = 1.1
    ctx.beginPath()
    ctx.arc(4, -0.4, 1.9, -1.3, 1.3)
    ctx.stroke()
    ctx.fillStyle = css(china)
    ctx.beginPath()
    ctx.moveTo(-4, -3)
    ctx.lineTo(4, -3)
    ctx.quadraticCurveTo(3.8, 2.8, 1.6, 3.2)
    ctx.lineTo(-1.6, 3.2)
    ctx.quadraticCurveTo(-3.8, 2.8, -4, -3)
    ctx.fill()
    ctx.fillStyle = css(p.accent2)
    ctx.fillRect(-3.8, -1.2, 7.6, 0.8)
    ctx.fillStyle = css(mix(p.warm, p.night, 0.4))
    ctx.beginPath()
    ctx.ellipse(0, -3, 3.8, 0.8, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = css(p.pale, 0.35)
    ctx.lineWidth = 0.7
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (const x of [-1.4, 1.2]) {
      ctx.moveTo(x, -4.4)
      ctx.quadraticCurveTo(x + Math.sin(time * 3 + x) * 1.6, -7, x + Math.sin(time * 2.3 + x), -9.6)
    }
    ctx.stroke()
  },
  book: (ctx, p, item) => {
    // `phase` counts pages: the fraction is the page in the air.
    ctx.fillStyle = css(mix(p.accent2, p.night, 0.3))
    ctx.beginPath()
    ctx.roundRect(-13, -8, 26, 16.4, 1.4)
    ctx.fill()
    ctx.fillStyle = css(mix(p.accent2, p.night, 0.55))
    ctx.fillRect(-1, -8, 2, 16.4)
    const leaf = (tip: number, shade: number) => {
      ctx.fillStyle = css(mix(mix(p.pale, p.warm, 0.2), p.night, shade))
      ctx.beginPath()
      ctx.moveTo(0, -5.8)
      ctx.quadraticCurveTo(tip * 0.5, -5.8 - 3.4 - (12 - Math.abs(tip)) * 0.5, tip, -6.6)
      ctx.lineTo(tip, 6)
      ctx.quadraticCurveTo(tip * 0.5, 3.4 - (12 - Math.abs(tip)) * 0.5, 0, 6.8)
      ctx.fill()
    }
    leaf(-11.8, 0)
    leaf(11.8, 0.04)
    ctx.fillStyle = css(p.night, 0.42)
    for (let i = 0; i < 4; i += 1) {
      ctx.fillRect(-9.6, -4.6 + i * 2.3, i === 3 ? 4 : 7.4, 0.7)
      if (i > 1) ctx.fillRect(2.4, -4.6 + i * 2.3, 7.4, 0.7)
    }
    ctx.fillStyle = css(p.accent, 0.65)
    ctx.beginPath()
    ctx.ellipse(6, -2.8, 2.6, 1.5, 0, 0, Math.PI * 2)
    ctx.fill()
    const turning = item.phase % 1
    if (turning > 0.02) leaf(Math.cos(turning * Math.PI) * 11.8, 0.1)
  },
  note: (ctx, p) => {
    ctx.scale(1.25, 1.25)
    ctx.rotate(0.06)
    ctx.fillStyle = paper(p)
    ctx.beginPath()
    ctx.moveTo(-4.4, -5.6)
    ctx.lineTo(4.4, -5.2)
    ctx.quadraticCurveTo(5.2, 0, 4.2, 5.4)
    ctx.lineTo(-4.4, 5)
    ctx.quadraticCurveTo(-3.6, 0, -4.4, -5.6)
    ctx.fill()
    ctx.fillStyle = css(p.night, 0.5)
    for (let i = 0; i < 3; i += 1) ctx.fillRect(-2.8, -3.6 + i * 2, 5.4, 0.6)
    ctx.fillStyle = css(p.danger, 0.9)
    dot(ctx, 1.8, 3, 0.9)
  },
  kite: (ctx, p, item, time) => {
    ctx.scale(1.25, 1.25)
    // `phase` 1 catches the wind.
    const wind = clamp(item.phase, 0, 1)
    ctx.lineCap = 'round'
    ctx.strokeStyle = css(p.accent2)
    ctx.lineWidth = 0.9
    const tail = Array.from({ length: 8 }, (_, i) => [
      -(i + 1) * lerp(0.6, 2.7, wind) + Math.sin(time * 5 - i * 0.8) * i * 0.35,
      11 + (i + 1) * lerp(3, 2.2, wind) + Math.sin(time * 6 - i) * 1.4 * wind,
    ])
    ctx.beginPath()
    ctx.moveTo(0, 11)
    for (const [x, y] of tail) ctx.lineTo(x, y)
    ctx.stroke()
    for (const [i, [x, y]] of tail.entries()) {
      if (i % 2 === 0) continue
      ctx.fillStyle = css(i % 4 === 1 ? p.warm : p.danger)
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x - 2.2, y - 1.4)
      ctx.lineTo(x - 2.2, y + 1.4)
      ctx.moveTo(x, y)
      ctx.lineTo(x + 2.2, y - 1.4)
      ctx.lineTo(x + 2.2, y + 1.4)
      ctx.fill()
    }
    for (const [i, [x1, y1, x2, y2]] of [
      [0, -11, 7.4, -1.6],
      [7.4, -1.6, 0, 11],
      [0, 11, -7.4, -1.6],
      [-7.4, -1.6, 0, -11],
    ].entries()) {
      const tone = i % 2 ? p.warm : p.danger
      ctx.fillStyle = css(mix(tone, i > 1 ? p.night : p.pale, 0.1))
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.lineTo(0, -1.6)
      ctx.fill()
    }
    ctx.strokeStyle = css(p.night, 0.4)
    ctx.lineWidth = 0.6
    ctx.beginPath()
    ctx.moveTo(0, -11)
    ctx.lineTo(0, 11)
    ctx.moveTo(-7.4, -1.6)
    ctx.quadraticCurveTo(0, -2.8, 7.4, -1.6)
    ctx.stroke()
  },
  boat: (ctx, p, _item, time) => {
    ctx.rotate(Math.sin(time * 1.1) * 0.03)
    const hull = mix(p.danger, p.night, 0.5)
    ctx.strokeStyle = css(mix(p.night, p.pale, 0.35))
    ctx.lineWidth = 0.5
    ctx.beginPath()
    ctx.moveTo(-20, -7)
    ctx.lineTo(0.7, -41)
    ctx.lineTo(25, -8)
    ctx.stroke()
    ctx.fillStyle = css(mix(p.night, p.pale, 0.32))
    ctx.fillRect(0, -42, 1.6, 38)
    const puff = Math.sin(time * 0.9) * 1.4
    const cloth = ctx.createLinearGradient(-12, 0, 24, 0)
    cloth.addColorStop(0, css(mix(p.pale, p.night, 0.24)))
    cloth.addColorStop(1, css(mix(p.pale, p.warm, 0.22)))
    ctx.fillStyle = cloth
    ctx.beginPath()
    ctx.moveTo(3, -39)
    ctx.quadraticCurveTo(24 + puff, -20, 21, -9)
    ctx.quadraticCurveTo(12, -11, 3, -8)
    ctx.moveTo(-2, -33)
    ctx.quadraticCurveTo(-13 + puff * 0.5, -18, -13, -9)
    ctx.quadraticCurveTo(-7, -10.5, -2, -8)
    ctx.fill()
    ctx.fillStyle = css(p.warm)
    ctx.beginPath()
    ctx.moveTo(0.8, -42)
    ctx.quadraticCurveTo(-5, -43 + puff, -9, -40)
    ctx.quadraticCurveTo(-4, -39, 0.8, -38.6)
    ctx.fill()
    const side = ctx.createLinearGradient(0, -7, 0, 4)
    side.addColorStop(0, css(mix(hull, p.pale, 0.2)))
    side.addColorStop(1, css(mix(hull, p.night, 0.4)))
    ctx.fillStyle = side
    ctx.beginPath()
    ctx.moveTo(-24, -7.4)
    ctx.quadraticCurveTo(0, -2, 29, -8.4)
    ctx.quadraticCurveTo(22, 4, 10, 4.4)
    ctx.lineTo(-12, 4.4)
    ctx.quadraticCurveTo(-21, 3, -24, -7.4)
    ctx.fill()
    ctx.strokeStyle = css(mix(p.pale, p.warm, 0.3), 0.8)
    ctx.lineWidth = 0.9
    ctx.beginPath()
    ctx.moveTo(-23.4, -5.4)
    ctx.quadraticCurveTo(0, 0, 27.6, -6.2)
    ctx.stroke()
    halo(ctx, p.warm, -16, -11, 13, 0.75)
    ctx.fillStyle = css(mix(p.warm, p.pale, 0.5))
    dot(ctx, -16, -11, 1.4)
  },
  paperboat: (ctx, p, _item, time) => {
    ctx.rotate(Math.sin(time * 2.2) * 0.07)
    ctx.scale(1.15, 1.15)
    ctx.fillStyle = css(mix(p.pale, p.night, 0.28))
    ctx.beginPath()
    ctx.moveTo(-6.4, -3)
    ctx.lineTo(0, -14.4)
    ctx.lineTo(6.4, -3)
    ctx.fill()
    ctx.fillStyle = css(mix(p.pale, p.night, 0.12))
    ctx.beginPath()
    ctx.moveTo(0, -14.4)
    ctx.lineTo(6.4, -3)
    ctx.lineTo(0, -3)
    ctx.fill()
    ctx.fillStyle = paper(p)
    ctx.beginPath()
    ctx.moveTo(-13, -5.4)
    ctx.quadraticCurveTo(0, -2.4, 13, -5.4)
    ctx.lineTo(7.4, 3)
    ctx.lineTo(-7.4, 3)
    ctx.fill()
    ctx.strokeStyle = css(p.night, 0.22)
    ctx.lineWidth = 0.5
    ctx.beginPath()
    ctx.moveTo(-7.4, 3)
    ctx.lineTo(0, -3.8)
    ctx.lineTo(7.4, 3)
    ctx.stroke()
  },
  gull: drawGull,
  crablet: drawCrablet,
  fruit: (ctx, p) => {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    halo(ctx, p.warm, 0, 0, 18, 0.5)
    ctx.restore()
    const skin = mix(p.warm, p.danger, 0.24)
    const peel = ctx.createRadialGradient(-1.8, -2, 0.4, 0, 0, 5.6)
    peel.addColorStop(0, css(mix(skin, p.pale, 0.6)))
    peel.addColorStop(0.5, css(skin))
    peel.addColorStop(1, css(mix(skin, p.danger, 0.4)))
    ctx.fillStyle = peel
    dot(ctx, 0, 0, 5.4)
    ctx.strokeStyle = css(mix(p.leaf, p.night, 0.3))
    ctx.lineWidth = 0.9
    ctx.beginPath()
    ctx.moveTo(0, -4.8)
    ctx.lineTo(0.6, -7)
    ctx.stroke()
    ctx.fillStyle = css(mix(p.leaf, p.pale, 0.25))
    ctx.beginPath()
    ctx.ellipse(3, -6.8, 2.9, 1.3, -0.4, 0, Math.PI * 2)
    ctx.fill()
  },
  snowcrab: (ctx, p, item, time) => {
    // A small Onei in snow, built up: the shell, then the claws, then the crest and face.
    const [body, claws, face] = [0, 1, 2].map((step) => clamp(item.phase - step, 0, 1))
    const pack = (y0: number, y1: number) => {
      const snow = ctx.createLinearGradient(0, y0, 0, y1)
      snow.addColorStop(0, css(p.pale))
      snow.addColorStop(1, css(mix(p.pale, p.info, 0.42)))
      return snow
    }
    const twig = css(mix(p.warm, p.night, 0.62))
    ctx.fillStyle = css(mix(p.night, p.info, 0.2), 0.25)
    ctx.beginPath()
    ctx.ellipse(0, 1, 27 * body, 3, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.lineCap = 'round'
    for (const side of [-1, 1]) {
      if (claws <= 0) continue
      ctx.strokeStyle = twig
      ctx.lineWidth = 1.7
      ctx.beginPath()
      ctx.moveTo(side * 17, -11)
      ctx.quadraticCurveTo(side * 26, -12, side * 27.5, -17.6 * claws)
      ctx.stroke()
      ctx.save()
      ctx.translate(side * 27.6, -21 * claws)
      ctx.scale(side * claws, claws)
      ctx.fillStyle = pack(-9, 6)
      ctx.beginPath()
      ctx.ellipse(0, 0, 5, 5.4, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(-4.6, -0.6)
      ctx.quadraticCurveTo(-6.6, -9, -0.4, -11.6)
      ctx.quadraticCurveTo(-1.8, -7, 0.4, -3)
      ctx.moveTo(4.6, 0)
      ctx.quadraticCurveTo(8, -7, 3.6, -12)
      ctx.quadraticCurveTo(3.8, -7, 0.4, -3)
      ctx.fill()
      ctx.restore()
    }
    ctx.save()
    ctx.scale(0.72 * body, 0.6 * body)
    ctx.translate(-32, -58)
    if (face > 0) {
      ctx.save()
      ctx.translate(0, (1 - face) * 14)
      ctx.fillStyle = pack(4, 24)
      ctx.strokeStyle = ctx.fillStyle
      ctx.lineWidth = 3
      ctx.lineJoin = 'round'
      ctx.stroke(shape(CREST))
      ctx.fill(shape(CREST))
      ctx.restore()
    }
    ctx.fillStyle = pack(16, 60)
    ctx.fill(shape(SHELL))
    ctx.strokeStyle = css(mix(p.pale, p.info, 0.5), 0.6)
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(9, 31)
    ctx.quadraticCurveTo(32, 16, 55, 31)
    ctx.stroke()
    if (face > 0.4) {
      ctx.fillStyle = css(p.night)
      for (const x of [23, 41]) {
        ctx.beginPath()
        ctx.ellipse(x, 37, 3, 3.6, 0, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.strokeStyle = twig
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(24, 45)
      ctx.quadraticCurveTo(32, 51, 40, 45)
      ctx.stroke()
      ctx.fillStyle = css(p.pale, 0.5 + 0.4 * Math.sin(time * 2))
      dot(ctx, 17, 25, 1)
      dot(ctx, 47, 29, 0.9)
    }
    ctx.restore()
  },
  leviathan: (ctx, p, item, time) => {
    // `phase` 1 answers: the head comes up and the lantern brightens.
    const greet = clamp(item.phase, 0, 1)
    const far = mix(mix(p.night, p.info, 0.36), p.accent2, 0.12)
    const rim = mix(far, p.pale, 0.5)
    const swell = Math.sin(time * 0.8) * 1.6
    const hx = 74 + Math.sin(time * 0.6) * 3 - greet * 5
    const hy = -34 + Math.sin(time * 0.6 + 1) * 2 - greet * 13
    ctx.translate(0, swell)
    const hide = ctx.createLinearGradient(0, -50, 0, 44)
    hide.addColorStop(0, css(mix(far, p.pale, 0.14)))
    hide.addColorStop(1, css(mix(far, p.night, 0.35)))
    // Tail fluke rising and falling behind.
    ctx.save()
    ctx.translate(-86, 24 + Math.sin(time * 0.9 - 1.5) * 6)
    ctx.rotate(Math.sin(time * 0.9 - 1) * 0.16)
    ctx.fillStyle = hide
    ctx.beginPath()
    ctx.moveTo(10, 24)
    ctx.quadraticCurveTo(4, 2, -4, -6)
    ctx.quadraticCurveTo(-18, -16, -28, -10)
    ctx.quadraticCurveTo(-14, -4, -6, 6)
    ctx.quadraticCurveTo(-4, -8, 6, -20)
    ctx.quadraticCurveTo(8, -6, 6, 4)
    ctx.quadraticCurveTo(14, 12, 22, 26)
    ctx.fill()
    ctx.restore()
    ctx.fillStyle = css(mix(far, p.night, 0.25))
    for (const [i, [x, y]] of [
      [-50, 9],
      [-34, -4],
      [-14, -11],
      [6, -10],
      [22, -3],
    ].entries()) {
      const wave = Math.sin(time * 0.8 - i * 0.5) * 1.2
      ctx.beginPath()
      ctx.moveTo(x - 8, y + 10)
      ctx.quadraticCurveTo(x - 3, y - 2 + wave, x - 1, y - 13 + wave)
      ctx.quadraticCurveTo(x + 5, y - 4 + wave, x + 8, y + 9)
      ctx.fill()
    }
    ctx.fillStyle = hide
    ctx.beginPath()
    ctx.moveTo(-76, 44)
    ctx.bezierCurveTo(-58, -8, -10, -20, 22, 2)
    ctx.bezierCurveTo(36, 8, 44, -30, hx - 14, hy)
    ctx.bezierCurveTo(hx - 8, hy - 11, hx + 6, hy - 9, hx + 13, hy + 1)
    ctx.quadraticCurveTo(hx + 17, hy + 6, hx + 9, hy + 9)
    ctx.quadraticCurveTo(hx - 2, hy + 12, hx - 6, hy + 13)
    ctx.bezierCurveTo(62, 6, 60, 26, 64, 44)
    ctx.fill()
    ctx.strokeStyle = css(rim, 0.8)
    ctx.lineWidth = 1.3
    ctx.beginPath()
    ctx.moveTo(-58, 12)
    ctx.bezierCurveTo(-44, -10, -8, -17, 22, 2)
    ctx.moveTo(hx - 13, hy - 1)
    ctx.bezierCurveTo(hx - 8, hy - 10.4, hx + 5, hy - 9, hx + 12, hy)
    ctx.stroke()
    // Lights along the flank, running toward the head.
    for (let i = 0; i < 7; i += 1) {
      const x = -48 + i * 13
      const y = 16 - Math.sin((i / 6) * Math.PI) * 14
      const beat = 0.35 + 0.65 * Math.max(0, Math.sin(time * 1.6 - i * 0.7))
      halo(ctx, p.info, x, y, 6, 0.5 * beat * (0.6 + greet * 0.4))
      ctx.fillStyle = css(mix(p.info, p.pale, 0.5), 0.35 + beat * 0.5)
      dot(ctx, x, y, 1.1)
    }
    halo(ctx, p.warm, hx + 2, hy - 1, lerp(8, 17, greet), lerp(0.6, 1, greet))
    ctx.fillStyle = css(mix(p.warm, p.pale, 0.45))
    dot(ctx, hx + 2, hy - 1, 1.9)
  },
  shootingstar: (ctx, p) => {
    const tail = ctx.createLinearGradient(-92, 0, 0, 0)
    tail.addColorStop(0, css(p.accent2, 0))
    tail.addColorStop(0.6, css(mix(p.accent2, p.pale, 0.6), 0.35))
    tail.addColorStop(1, css(p.pale, 0.95))
    ctx.fillStyle = tail
    ctx.beginPath()
    ctx.moveTo(-92, 0)
    ctx.lineTo(0, -1.7)
    ctx.lineTo(0, 1.7)
    ctx.fill()
    halo(ctx, p.pale, 0, 0, 13, 0.95)
    ctx.fillStyle = css(p.pale)
    dot(ctx, 0, 0, 1.7)
  },
  rocket: (ctx, p) => {
    halo(ctx, p.warm, 0, 0, 9, 0.9)
    ctx.fillStyle = css(mix(p.warm, p.pale, 0.7))
    dot(ctx, 0, 0, 1.2)
  },
  text: (ctx, p, item) => {
    ctx.font = '700 9px ui-monospace, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const w = ctx.measureText(item.text).width + 12
    const tone = item.text === 'YOU WIN' ? p.warm : p.danger
    halo(ctx, tone, 0, 0, w * 0.75, 0.22)
    ctx.fillStyle = css(mix(p.night, [0, 0, 0], 0.4), 0.94)
    ctx.strokeStyle = css(tone, 0.8)
    ctx.lineWidth = 0.9
    ctx.beginPath()
    ctx.roundRect(-w / 2, -8.5, w, 16, 3)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = css(mix(tone, p.pale, 0.2))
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

/** The string from Wick's hand to the kite, sagging less the harder it pulls. */
export function drawKiteString(ctx: Ctx, s: Stage, p: Palette): void {
  const item = s.items.find((other) => other.kind === 'kite')
  if (!item || !s.wick.shown || item.text === 'loose') return
  const [x, y] = wickHand(s)
  const sag = item.phase > 0.5 ? 7 : 2
  ctx.strokeStyle = css(p.pale, 0.55)
  ctx.lineWidth = 0.45
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.quadraticCurveTo((x + item.x) / 2, (y + item.y) / 2 + sag, item.x, item.y)
  ctx.stroke()
}
