/** Draws Onei: legs, shell, face and claws, posed by rig.ts. */
import { clamp, lerp } from './motion'
import { css, mix, type Palette, type Rgb } from './palette'
import { armPose, bend, bodyFrame, type ArmPose, type Point } from './rig'
import { halo } from './scenery'
import { GROUND, type Onei, type Side, type Stage } from './stage'

type Ctx = CanvasRenderingContext2D

/** The head and crest of the Oneirodex mark, on its 64-unit grid. */
export const SHELL =
  'M3 42C5 36 8 29 13 25Q20 17 32 17Q44 17 51 25C56 29 59 36 61 42L55 50 46 55Q32 62 18 55L9 50Z'
const SPIKES: Array<[path: string, tipX: number, tipY: number, reach: number]> = [
  ['M20.4 23.5Q22 15 22.5 9Q26 13.5 29.4 20.5Z', 22.5, 9, 0.8],
  ['M34.6 20.5Q38 13.5 41.5 9Q42 15 43.6 23.5Z', 41.5, 9, 0.8],
  ['M27.6 20Q31.4 12 33 5.5Q35 12 38.4 20Z', 33, 5.5, 1],
]
export const CREST = 'M21 22L22.5 9L29 18.5ZM28.5 18L33 5.5L37.5 18ZM35 18.5L41.5 9L43 22Z'
const FACE = 'M11 35Q18 27 32 27Q46 27 53 35L48 47Q32 56 16 47Z'
const paths = new Map<string, Path2D>()
export function shape(d: string): Path2D {
  const known = paths.get(d)
  if (known) return known
  const made = new Path2D(d)
  paths.set(d, made)
  return made
}

function limb(ctx: Ctx, a: Point, b: Point, wide: number, thin: number): void {
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
  ctx.beginPath()
  ctx.arc(a[0], a[1], wide, angle + Math.PI / 2, angle - Math.PI / 2)
  ctx.arc(b[0], b[1], thin, angle - Math.PI / 2, angle + Math.PI / 2)
  ctx.closePath()
}

function dot(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

interface Skin {
  shell: Rgb
  dark: Rgb
  deep: Rgb
  light: Rgb
  face: Rgb
  ink: Rgb
}

function skin(p: Palette): Skin {
  return {
    shell: mix(p.accent, p.night, 0.3),
    dark: mix(p.accent, p.night, 0.6),
    deep: mix(p.accent, p.night, 0.78),
    light: mix(p.accent, p.pale, 0.35),
    face: mix(p.accent, p.pale, 0.08),
    ink: mix(p.night, [0, 0, 0], 0.4),
  }
}

/** Lamplight and moonlight falling on Onei from either side. */
interface Light {
  l: { color: Rgb; amount: number }
  r: { color: Rgb; amount: number }
}

function lightOn(s: Stage, p: Palette, hue: (i: number) => Rgb): Light {
  const light: Light = {
    l: { color: mix(p.info, p.pale, 0.6), amount: 0.28 },
    r: { color: mix(p.info, p.pale, 0.6), amount: 0.12 },
  }
  s.lamps.forEach((lamp, i) => {
    const away = lamp.x - s.onei.x
    const amount = clamp(lamp.level, 0, 1) * clamp(1.25 - Math.abs(away) / 110, 0, 1)
    const side = away < 0 ? 'l' : 'r'
    if (amount > light[side].amount) light[side] = { color: hue(i), amount }
  })
  return light
}

/**
 * One leg. The foot stays planted while the body passes over it, then swings
 * ahead: a crab's sidestep, worked out from the distance walked.
 */
function leg(ctx: Ctx, o: Onei, side: number, i: number, look: Skin, light: Light): void {
  const frame = bodyFrame(o)
  const stride = 17
  const cycle = o.stride / stride + (i % 2 ? 0.5 : 0) + (side > 0 ? 0.25 : 0)
  const phase = cycle - Math.floor(cycle)
  const swing = phase > 0.62
  const k = swing ? (phase - 0.62) / 0.38 : phase / 0.62
  const reach = stride * 0.62
  const offset = swing ? lerp(-reach / 2, reach / 2, k) : lerp(reach / 2, -reach / 2, k)
  const lift = swing ? Math.sin(k * Math.PI) * 8 * o.pace : 0
  const hip: Point = [
    side * (14 + i * 6) - Math.sin(frame.tilt) * 8,
    frame.y + 11 - i * 2 + side * (14 + i * 6) * Math.sin(frame.tilt),
  ]
  const foot: Point = [
    side * (23 + i * 13.5) + offset * Math.max(0.25, o.pace),
    -lift + (2 - i) * 0.5,
  ]
  const knee = bend(hip, foot, 17 + i * 3.6, 24 + i * 4.2, side > 0 ? -1 : 1)
  // The far pair sits in the body's shadow.
  const tone = mix(look.deep, look.shell, 0.12 + i * 0.2)
  const lamp = side < 0 ? light.l : light.r
  const upper = ctx.createLinearGradient(knee[0], knee[1] - 5, knee[0], knee[1] + 9)
  upper.addColorStop(0, css(mix(tone, look.light, 0.28)))
  upper.addColorStop(1, css(tone))
  ctx.fillStyle = upper
  limb(ctx, hip, knee, 4.6, 3.8)
  ctx.fill()
  const lower = ctx.createLinearGradient(0, knee[1], 0, foot[1])
  lower.addColorStop(0, css(mix(tone, look.shell, 0.3)))
  lower.addColorStop(0.7, css(mix(tone, look.ink, 0.12)))
  lower.addColorStop(1, css(mix(look.light, look.shell, 0.45)))
  ctx.fillStyle = lower
  // The shin swells below the knee and ends in a point.
  const mid: Point = [lerp(knee[0], foot[0], 0.32) + side * 1, lerp(knee[1], foot[1], 0.32)]
  limb(ctx, knee, mid, 3.2, 3)
  ctx.fill()
  limb(ctx, mid, foot, 3, 0.7)
  ctx.fill()
  ctx.strokeStyle = css(lamp.color, lamp.amount * (0.25 + i * 0.2))
  ctx.lineWidth = 0.9
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(knee[0] + side * 3, knee[1] + 0.6)
  ctx.lineTo(mid[0] + side * 2.5, mid[1])
  ctx.lineTo(foot[0] + side * 0.6, foot[1] - 2)
  ctx.stroke()
  ctx.fillStyle = css(look.light, 0.3 + i * 0.08)
  dot(ctx, knee[0] - side * 0.4, knee[1] - 1.4, 1.5)
}

/** One finger of a claw, with small teeth along its inner edge. */
function finger(ctx: Ctx, fill: CanvasGradient | string, tooth: string, upper: boolean): void {
  ctx.fillStyle = fill
  ctx.beginPath()
  if (upper) {
    ctx.moveTo(-6, 1)
    ctx.bezierCurveTo(-4.5, -13.5, 13, -14.5, 21.5, -0.6)
    ctx.bezierCurveTo(15, -4.4, 9, -2.4, 4, 3)
  } else {
    ctx.moveTo(-4, 5)
    ctx.bezierCurveTo(3, 14, 17.5, 13, 24, 1.4)
    ctx.bezierCurveTo(18, 5.2, 13, 3.8, 7, -1)
  }
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = tooth
  const teeth: Point[] = upper
    ? [
        [9.4, -1.5],
        [13, -2.6],
        [16.6, -2.7],
      ]
    : [
        [11.6, 2],
        [15.2, 3.4],
        [18.8, 3.6],
      ]
  for (const [i, [x, y]] of teeth.entries()) dot(ctx, x, y, 1.15 - i * 0.2)
}

function arm(ctx: Ctx, o: Onei, side: Side, look: Skin, light: Light, pose: ArmPose): void {
  const way = side === 'l' ? -1 : 1
  const { shoulder, elbow, hand, angle } = pose
  const lamp = light[side]
  // A thin dark edge keeps the arm readable in front of the shell.
  ctx.strokeStyle = css(look.deep, 0.65)
  ctx.lineWidth = 1.3
  ctx.lineJoin = 'round'
  const upper = ctx.createLinearGradient(0, elbow[1] - 6, 0, elbow[1] + 6)
  upper.addColorStop(0, css(mix(look.dark, look.shell, 0.75)))
  upper.addColorStop(1, css(mix(look.dark, look.shell, 0.25)))
  ctx.fillStyle = upper
  limb(ctx, shoulder, elbow, 5.6, 4.6)
  ctx.stroke()
  ctx.fill()
  ctx.fillStyle = css(look.shell)
  limb(ctx, elbow, hand, 4.8, 3.9)
  ctx.stroke()
  ctx.fill()
  ctx.fillStyle = css(look.light, 0.4)
  dot(ctx, elbow[0], elbow[1] - 1.8, 1.9)

  ctx.save()
  ctx.translate(hand[0], hand[1])
  ctx.rotate(angle)
  // The thumb is always on the inner side, whichever way the claw turns.
  ctx.scale(1, way)
  const fill = ctx.createLinearGradient(0, -13, 0, 13)
  fill.addColorStop(0, css(look.light))
  fill.addColorStop(0.45, css(mix(look.shell, look.face, 0.5)))
  fill.addColorStop(1, css(look.dark))
  const open = clamp(o.hands[side].open.value, -0.05, 1.15)
  const tooth = css(mix(look.light, [255, 255, 255], 0.25), 0.9)
  finger(ctx, fill, tooth, false)
  ctx.save()
  ctx.translate(3, -2)
  ctx.rotate(-open * 0.75)
  finger(ctx, fill, tooth, true)
  ctx.restore()
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.ellipse(1, 0, 7.8, 8.2, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = css(lamp.color, 0.25 + lamp.amount * 0.6)
  ctx.lineWidth = 1.1
  ctx.lineCap = 'round'
  ctx.beginPath()
  // The outer edge of the fixed finger catches the light.
  ctx.moveTo(-1.5, 7.2)
  ctx.bezierCurveTo(5, 12.2, 15, 11.4, 21, 4.4)
  ctx.stroke()
  ctx.fillStyle = css(look.light, 0.55)
  dot(ctx, -1.5, -2.6, 1.6)
  ctx.restore()
}

function eyes(ctx: Ctx, o: Onei, look: Skin, p: Palette): void {
  const { face } = o
  const gx = clamp(o.lookX.value, -1, 1)
  const gy = clamp(o.lookY.value, -1, 1)
  const open = clamp(face.open.value, 0, 1.1) * Math.max(0.04, 1 - o.blink)
  const size = 4.3 * clamp(face.size.value, 0.8, 1.4)
  ctx.lineCap = 'round'
  for (const side of [-1, 1]) {
    const cx = 32 + side * 9.2 + gx * 1.9
    const cy = 36.5 + gy * 1.3
    if (open < 0.16) {
      const arc = o.blink > 0.4 && Math.abs(face.arc.value) < 0.4 ? 0.35 : face.arc.value
      ctx.strokeStyle = css(look.ink)
      ctx.lineWidth = 2.2
      ctx.beginPath()
      ctx.moveTo(cx - 4.2, cy - arc * 1)
      ctx.quadraticCurveTo(cx, cy + arc * 4.4, cx + 4.2, cy - arc * 1)
      ctx.stroke()
    } else {
      ctx.fillStyle = css(look.ink)
      ctx.beginPath()
      ctx.ellipse(cx, cy, size * 0.9, size * Math.min(1, open), 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.save()
      ctx.clip()
      // A little color low in the eye, and two lights in it.
      ctx.fillStyle = css(mix(p.accent2, look.ink, 0.35), 0.7)
      ctx.beginPath()
      ctx.ellipse(cx + gx, cy + size * 0.62 + gy, size * 0.72, size * 0.5, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = css(p.pale)
      dot(ctx, cx + gx * 1.5 - 1.1, cy + gy * 1.4 - 1.5, size * 0.33)
      ctx.fillStyle = css(p.pale, 0.75)
      dot(ctx, cx + gx * 1.4 + 1.4, cy + gy * 1.2 + 1.5, size * 0.16)
      ctx.restore()
    }
    const raise = clamp(face.brow.value, -0.2, 1.2)
    const worry = face.worry.value
    const show = clamp(Math.abs(raise) + Math.abs(worry), 0, 1)
    if (show < 0.05) continue
    const by = cy - 7 - raise * 1.7 + (1 - clamp(face.open.value, 0, 1)) * 1.6
    ctx.strokeStyle = css(mix(look.dark, look.ink, 0.35), show * 0.85)
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(cx - side * 2.8, by - worry * 1.5)
    ctx.quadraticCurveTo(cx, by - 1.2, cx + side * 3.2, by + worry * 1.1 + 0.3)
    ctx.stroke()
  }
}

function mouth(ctx: Ctx, o: Onei, look: Skin, p: Palette): void {
  const [w, curl, drop, rise, fangs, down] = o.face.mouth.map((spring) => spring.value)
  const x = 32 + clamp(o.lookX.value, -1, 1) * 1.5
  const y = 46 + clamp(o.lookY.value, -1, 1) * 0.8 + down
  const chew = o.mouth === 'chew' ? Math.sin(o.time * 12) : 0
  const half = Math.max(1.5, w + chew * 0.6)
  const corner = y - curl
  const base = y + curl
  const deep = Math.max(0, drop - chew * 0.7)
  const high = Math.max(rise, -deep)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = css(look.ink)
  ctx.lineWidth = 1.7
  const lips = () => {
    ctx.beginPath()
    ctx.moveTo(x - half, corner)
    ctx.bezierCurveTo(
      x - half * 0.6,
      base - high * 1.33,
      x + half * 0.6,
      base - high * 1.33,
      x + half,
      corner,
    )
    ctx.bezierCurveTo(
      x + half * 0.7,
      base + deep * 1.33,
      x - half * 0.7,
      base + deep * 1.33,
      x - half,
      corner,
    )
  }
  lips()
  if (deep < 0.5) {
    ctx.stroke()
    return
  }
  ctx.fillStyle = css(look.ink)
  ctx.fill()
  if (half < 7) ctx.stroke()
  ctx.save()
  ctx.clip()
  ctx.fillStyle = css(mix(p.danger, look.ink, 0.35), clamp(deep / 5, 0, 1))
  ctx.beginPath()
  ctx.ellipse(x, base + deep + 1.4, half * 0.62, deep * 0.62, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  if (fangs < 0.1) return
  ctx.fillStyle = css(p.pale, clamp(fangs, 0, 1))
  for (const side of [-1, 1]) {
    const fx = x + side * half * 0.56
    const fy = corner + curl * 1.45
    ctx.beginPath()
    ctx.moveTo(fx - 1.6, fy - 0.4)
    ctx.quadraticCurveTo(fx - 0.6, fy + 2.4, fx, fy + 3.6 * fangs)
    ctx.quadraticCurveTo(fx + 0.6, fy + 2.4, fx + 1.6, fy - 0.4)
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

function crest(ctx: Ctx, o: Onei, p: Palette): void {
  const lit = clamp(o.glow.value, 0, 1.4)
  if (lit > 0.55) {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    halo(ctx, p.accent2, 32, 13, 22, (lit - 0.55) * 0.55)
    ctx.restore()
  }
  for (const [i, [d, tipX, tipY, reach]] of SPIKES.entries()) {
    // Each spike leans back from its root, the tall one most.
    const lean = clamp(o.crest.value + Math.sin(o.time * 1.3 + i) * 0.012, -0.5, 0.5) * reach
    ctx.save()
    ctx.transform(1, 0, -lean, 1, lean * 22, 0)
    const fill = ctx.createLinearGradient(tipX, tipY, tipX, 22)
    fill.addColorStop(0, css(mix(p.accent2, p.pale, 0.35 + lit * 0.4)))
    fill.addColorStop(0.45, css(mix(p.accent2, p.pale, 0.05 + lit * 0.15)))
    fill.addColorStop(1, css(mix(p.accent2, p.night, 0.45)))
    ctx.fillStyle = fill
    ctx.strokeStyle = fill
    ctx.lineWidth = 1.6
    ctx.lineJoin = 'round'
    ctx.stroke(shape(d))
    ctx.fill(shape(d))
    // A ridge down the middle.
    ctx.strokeStyle = css(p.pale, 0.28 + lit * 0.2)
    ctx.lineWidth = 0.7
    ctx.beginPath()
    ctx.moveTo(tipX, tipY + 2)
    ctx.quadraticCurveTo(tipX, 15, lerp(tipX, 32, 0.12), 19)
    ctx.stroke()
    ctx.restore()
  }
}

function body(ctx: Ctx, o: Onei, look: Skin, p: Palette, light: Light, festive: boolean): void {
  const frame = bodyFrame(o)
  ctx.save()
  ctx.translate(0, frame.y)
  ctx.rotate(frame.tilt)
  ctx.scale(frame.sx, frame.sy)
  ctx.translate(-32, -40)
  crest(ctx, o, p)

  const dome = ctx.createRadialGradient(25, 21, 2, 32, 38, 34)
  dome.addColorStop(0, css(mix(look.light, p.pale, 0.12)))
  dome.addColorStop(0.32, css(mix(look.shell, look.face, 0.4)))
  dome.addColorStop(0.75, css(mix(look.shell, look.dark, 0.45)))
  dome.addColorStop(1, css(look.dark))
  ctx.fillStyle = dome
  ctx.fill(shape(SHELL))
  ctx.save()
  ctx.clip(shape(SHELL))
  // The shadow the face throws under itself, and the belly plates.
  ctx.fillStyle = css(look.deep, 0.55)
  ctx.beginPath()
  ctx.moveTo(2, 44)
  ctx.quadraticCurveTo(32, 62, 62, 44)
  ctx.lineTo(62, 66)
  ctx.lineTo(2, 66)
  ctx.fill()
  ctx.strokeStyle = css(look.shell, 0.55)
  ctx.lineWidth = 0.9
  for (const y of [54.6, 57.4]) {
    ctx.beginPath()
    ctx.moveTo(17, y - 2)
    ctx.quadraticCurveTo(32, y + 3.6, 47, y - 2)
    ctx.stroke()
  }
  // Two seams over the dome, each with a lit lip.
  for (const [seam, tone, alpha] of [
    [0, look.dark, 0.75],
    [1, look.light, 0.3],
  ] as const) {
    ctx.strokeStyle = css(tone, alpha)
    ctx.lineWidth = 0.9
    ctx.beginPath()
    ctx.moveTo(8, 31 + seam)
    ctx.quadraticCurveTo(32, 14.5 + seam, 56, 31 + seam)
    ctx.moveTo(4, 41 + seam)
    ctx.lineTo(12.6, 46 + seam)
    ctx.moveTo(60, 41 + seam)
    ctx.lineTo(51.4, 46 + seam)
    ctx.stroke()
  }
  // Freckles, and scallops where the shell meets the arms.
  ctx.fillStyle = css(mix(look.light, p.pale, 0.2), 0.42)
  for (const [x, y, r] of [
    [16.5, 24, 1.5],
    [21.5, 20.8, 1],
    [13.4, 28.4, 0.8],
    [46.5, 23.2, 1.6],
    [41.6, 20.5, 0.9],
    [50.6, 27.4, 1],
    [44, 26, 0.7],
  ]) {
    dot(ctx, x, y, r)
  }
  ctx.fillStyle = css(look.dark, 0.45)
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i += 1) {
      dot(ctx, 32 + side * (27.6 - i * 1.4), 39.6 - i * 4.2, 1.5 - i * 0.25)
    }
  }
  ctx.restore()
  // Moonlight along the top, lamplight on whichever side it comes from.
  ctx.strokeStyle = css(mix(look.light, p.pale, 0.45), 0.6)
  ctx.lineWidth = 1
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(9, 31.6)
  ctx.bezierCurveTo(13, 23.4, 20, 17.9, 32, 17.8)
  ctx.stroke()
  for (const side of [-1, 1]) {
    const lamp = side < 0 ? light.l : light.r
    ctx.strokeStyle = css(mix(lamp.color, p.pale, 0.2), clamp(lamp.amount, 0, 1) * 0.75)
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(32 + side * 20.6, 27.2)
    ctx.bezierCurveTo(32 + side * 24, 30.4, 32 + side * 27, 36, 32 + side * 28.2, 41.6)
    ctx.stroke()
  }

  const face = ctx.createLinearGradient(0, 27, 0, 53)
  face.addColorStop(0, css(mix(look.face, p.pale, 0.24)))
  face.addColorStop(1, css(mix(look.face, p.night, 0.2)))
  ctx.fillStyle = face
  ctx.fill(shape(FACE))
  ctx.strokeStyle = css(look.dark, 0.4)
  ctx.lineWidth = 0.7
  ctx.stroke(shape(FACE))
  const warm = 0.42 + clamp(-o.face.arc.value, 0, 1) * 0.25
  ctx.fillStyle = css(mix(p.danger, look.face, 0.3), warm)
  for (const side of [-1, 1]) {
    ctx.beginPath()
    ctx.ellipse(32 + side * 15.4 + o.lookX.value * 0.6, 41.6, 3, 1.9, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  eyes(ctx, o, look, p)
  mouth(ctx, o, look, p)
  if (festive) santaHat(ctx, p, o.crest.value * -4 + Math.sin(o.time * 1.3) * 0.3)
  ctx.restore()
}

/** Everything behind the claws' grip; `between` draws what is held, under the fingers. */
export function drawOnei(
  ctx: Ctx,
  s: Stage,
  p: Palette,
  festive: boolean,
  hue: (i: number) => Rgb,
): void {
  const o = s.onei
  const look = skin(p)
  const light = lightOn(s, p, hue)
  ctx.save()
  if (!s.setting.water && o.sink.value > 6) {
    // Ducking down behind the curb.
    ctx.beginPath()
    ctx.rect(-200, -400, 900, GROUND + 405)
    ctx.clip()
  }
  ctx.translate(o.x, GROUND + o.sink.value)
  if (!s.setting.water) {
    const shade = mix(p.night, [0, 0, 0], 0.6)
    const wide = 56 + o.crouch.value * 0.3
    for (const [k, alpha] of [
      [1, 0.22],
      [0.8, 0.26],
    ]) {
      ctx.fillStyle = css(shade, alpha)
      ctx.beginPath()
      ctx.ellipse(0, 2, wide * k, 5 * k, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  for (const i of [2, 1, 0]) for (const side of [-1, 1]) leg(ctx, o, side, i, look, light)
  body(ctx, o, look, p, light, festive)
  ctx.restore()
}

/** The claws are drawn after whatever sits on the shell, and before what they hold. */
export function drawArms(ctx: Ctx, s: Stage, p: Palette, hue: (i: number) => Rgb): void {
  const o = s.onei
  const look = skin(p)
  const light = lightOn(s, p, hue)
  ctx.save()
  if (!s.setting.water && o.sink.value > 6) {
    ctx.beginPath()
    ctx.rect(-200, -400, 900, GROUND + 405)
    ctx.clip()
  }
  ctx.translate(o.x, GROUND + o.sink.value)
  for (const side of ['l', 'r'] as const) arm(ctx, o, side, look, light, armPose(o, side))
  ctx.restore()
}
